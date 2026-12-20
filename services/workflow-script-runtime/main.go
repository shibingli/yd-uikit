package main

import (
	"context"
	"embed"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"github.com/yd-uikit/workflow-script-runtime/internal/api"
	"github.com/yd-uikit/workflow-script-runtime/internal/eval"
	"github.com/yd-uikit/workflow-script-runtime/internal/policy"
	"github.com/yd-uikit/workflow-script-runtime/internal/seeddata"
)

//go:embed seed/policy.json seed/functions.json seed/samples.json seed/workflows/*.json
var embeddedSeed embed.FS

const (
	serviceVersion = "1.0.0"
	defaultAddr    = "127.0.0.1:8787"
)

func main() {
	var (
		addr          = flag.String("addr", defaultAddr, "HTTP listen address")
		token         = flag.String("token", "", "bearer token required for /v1/* requests")
		policyPath    = flag.String("policy", "", "path to a policy JSON override")
		functionsFlag = flag.String("functions", "", "path to a function catalog JSON, or a comma-separated function allowlist")
		samplesPath   = flag.String("samples", "", "path to a samples JSON override")
		maxConcurrent = flag.Int("max-concurrent", 4, "maximum concurrent evaluations")
		timeout       = flag.Duration("timeout", 500*time.Millisecond, "per-evaluation timeout cap")
		memoryMB      = flag.Int("memory-mb", 16, "per-evaluation memory cap in MiB")
		allowedOrigin = flag.String("allowed-origin", "", "optional CORS allowed origin")
		showVersion   = flag.Bool("version", false, "print version and exit")
	)
	flag.Parse()

	// Environment token keeps secrets out of process listings; the flag remains for local use.
	// 环境变量令牌避免密钥出现在进程列表；本地仍可使用 flag。
	if strings.TrimSpace(*token) == "" {
		*token = strings.TrimSpace(os.Getenv("YD_WORKFLOW_SCRIPT_TOKEN"))
	}

	if *showVersion {
		fmt.Println(serviceVersion)
		return
	}

	logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	slog.SetDefault(logger)

	if *maxConcurrent < 1 {
		fatalStartup(logger, "max-concurrent must be at least 1")
	}
	if *timeout < time.Millisecond {
		fatalStartup(logger, "timeout must be positive")
	}
	if *memoryMB < 1 {
		fatalStartup(logger, "memory-mb must be positive")
	}
	if err := api.ValidateBindAddress(*addr, *token); err != nil {
		fatalStartup(logger, err.Error())
	}

	seedPolicy, err := embeddedSeed.ReadFile("seed/policy.json")
	if err != nil {
		fatalStartup(logger, "embedded policy is unavailable")
	}
	seedFunctions, err := embeddedSeed.ReadFile("seed/functions.json")
	if err != nil {
		fatalStartup(logger, "embedded function catalog is unavailable")
	}
	seedSamples, err := embeddedSeed.ReadFile("seed/samples.json")
	if err != nil {
		fatalStartup(logger, "embedded samples are unavailable")
	}

	var policyOverride []byte
	if *policyPath != "" {
		policyOverride, err = os.ReadFile(*policyPath)
		if err != nil {
			fatalStartup(logger, "policy override could not be read")
		}
	}

	functionCatalogOverride, functionAllowlist, err := resolveFunctionsFlag(*functionsFlag)
	if err != nil {
		fatalStartup(logger, err.Error())
	}

	samplesData := seedSamples
	if *samplesPath != "" {
		samplesData, err = os.ReadFile(*samplesPath)
		if err != nil {
			fatalStartup(logger, "samples override could not be read")
		}
	}
	samples, err := seeddata.Parse(samplesData)
	if err != nil {
		fatalStartup(logger, "samples file is invalid")
	}

	runtimePolicy, warnings, err := policy.Load(
		seedPolicy,
		seedFunctions,
		policyOverride,
		functionCatalogOverride,
		eval.RegisteredFunctions(),
		functionAllowlist,
	)
	if err != nil {
		fatalStartup(logger, "policy is invalid")
	}
	for _, warning := range warnings {
		logger.Warn("policy_warning", "detail", warning)
	}

	engine, err := eval.NewEngine(eval.Config{
		Policy:       runtimePolicy,
		MaxTimeout:   *timeout,
		MaxMemoryMiB: *memoryMB,
	})
	if err != nil {
		fatalStartup(logger, "script engine could not be created")
	}

	server, err := api.New(api.Options{
		Engine:        engine,
		PolicyVersion: runtimePolicy.Version,
		Token:         *token,
		MaxConcurrent: *maxConcurrent,
		AllowedOrigin: *allowedOrigin,
		Logger:        logger,
		Version:       serviceVersion,
	})
	if err != nil {
		fatalStartup(logger, err.Error())
	}

	listener, err := net.Listen("tcp", *addr)
	if err != nil {
		fatalStartup(logger, "listen address could not be bound")
	}

	httpServer := &http.Server{
		Handler:           server.Handler(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    1 << 20,
	}

	logger.Info("workflow_script_runtime_started",
		"addr", listener.Addr().String(),
		"policy_version", runtimePolicy.Version,
		"function_count", len(runtimePolicy.AllowedFunctions),
		"sample_count", len(samples.Samples),
	)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	serveErr := make(chan error, 1)
	go func() {
		serveErr <- httpServer.Serve(listener)
	}()

	select {
	case err := <-serveErr:
		if err != nil && !errors.Is(err, http.ErrServerClosed) {
			logger.Error("workflow_script_runtime_stopped", "error_code", eval.CodeInternalError)
			os.Exit(1)
		}
	case <-ctx.Done():
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if err := httpServer.Shutdown(shutdownCtx); err != nil {
			logger.Error("workflow_script_runtime_shutdown_failed", "error_code", eval.CodeInternalError)
			os.Exit(1)
		}
	}
}

func resolveFunctionsFlag(value string) ([]byte, []string, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return nil, nil, nil
	}
	path := ""
	switch {
	case strings.HasPrefix(value, "@"):
		path = strings.TrimPrefix(value, "@")
	case strings.ContainsAny(value, `/\`), strings.HasSuffix(strings.ToLower(value), ".json"):
		path = value
	}
	if path != "" {
		data, err := os.ReadFile(filepath.Clean(path))
		if err != nil {
			return nil, nil, fmt.Errorf("function catalog could not be read")
		}
		return data, nil, nil
	}
	parts := strings.Split(value, ",")
	allowlist := make([]string, 0, len(parts))
	for _, part := range parts {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		allowlist = append(allowlist, part)
	}
	return nil, allowlist, nil
}

func fatalStartup(logger *slog.Logger, message string) {
	logger.Error("workflow_script_runtime_start_failed", "detail", message)
	os.Exit(1)
}
