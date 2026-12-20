// Package api exposes the workflow script runtime over HTTP.
// 包 api 通过 HTTP 暴露工作流脚本运行时。
package api

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"strings"
	"time"

	"github.com/yd-uikit/workflow-script-runtime/internal/audit"
	"github.com/yd-uikit/workflow-script-runtime/internal/eval"
	"github.com/yd-uikit/workflow-script-runtime/internal/policy"
)

const (
	// ServiceVersion is the public service version.
	// ServiceVersion 是公共服务版本。
	ServiceVersion = "1.0.0"
	maxBodyBytes   = 2 << 20
)

// Options configures the HTTP server.
// Options 配置 HTTP 服务。
type Options struct {
	Engine        *eval.Engine
	PolicyVersion string
	Token         string
	MaxConcurrent int
	AllowedOrigin string
	Logger        *slog.Logger
	Version       string
}

// Server holds HTTP handlers and shared limits.
// Server 保存 HTTP 处理器与共享限额。
type Server struct {
	engine        *eval.Engine
	policyVersion string
	token         string
	semaphore     chan struct{}
	allowedOrigin string
	logger        *slog.Logger
	version       string
}

// New creates a server.
// New 创建服务。
func New(options Options) (*Server, error) {
	if options.Engine == nil {
		return nil, fmt.Errorf("engine is required")
	}
	maxConcurrent := options.MaxConcurrent
	if maxConcurrent <= 0 {
		maxConcurrent = 4
	}
	logger := options.Logger
	if logger == nil {
		logger = slog.Default()
	}
	version := options.Version
	if version == "" {
		version = ServiceVersion
	}
	if strings.ContainsAny(options.AllowedOrigin, "\r\n") {
		return nil, fmt.Errorf("allowed origin contains invalid characters")
	}
	return &Server{
		engine:        options.Engine,
		policyVersion: options.PolicyVersion,
		token:         options.Token,
		semaphore:     make(chan struct{}, maxConcurrent),
		allowedOrigin: options.AllowedOrigin,
		logger:        logger,
		version:       version,
	}, nil
}

// Handler returns the fully wrapped HTTP handler.
// Handler 返回完整包装的 HTTP 处理器。
func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/healthz", s.handleHealth)
	mux.HandleFunc("/v1/audit", s.handleAudit)
	mux.HandleFunc("/v1/evaluate", s.handleEvaluate)
	mux.HandleFunc("/", s.handleNotFound)
	return s.withLogging(s.withCORS(s.withAuth(mux)))
}

type healthResponse struct {
	OK            bool   `json:"ok"`
	Engine        string `json:"engine"`
	Version       string `json:"version"`
	PolicyVersion string `json:"policyVersion"`
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		s.writeError(w, r, http.StatusMethodNotAllowed, eval.CodeInvalidRequest, eval.MessageInvalidRequest, nil)
		return
	}
	s.writeJSON(w, r, http.StatusOK, healthResponse{
		OK:            true,
		Engine:        "goja",
		Version:       s.version,
		PolicyVersion: s.policyVersion,
	})
}

type auditRequest struct {
	Source    *string  `json:"source"`
	Mode      string   `json:"mode"`
	Functions []string `json:"functions"`
}

func (s *Server) handleAudit(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		s.writeError(w, r, http.StatusMethodNotAllowed, eval.CodeInvalidRequest, eval.MessageInvalidRequest, nil)
		return
	}
	var request auditRequest
	if err := decodeBody(w, r, &request); err != nil {
		s.writeDecodeError(w, r, err)
		return
	}
	if request.Source == nil || !validMode(request.Mode) {
		s.writeError(w, r, http.StatusBadRequest, eval.CodeInvalidRequest, eval.MessageInvalidRequest, nil)
		return
	}
	if !s.acquire() {
		s.writeError(w, r, http.StatusTooManyRequests, eval.CodeBusy, eval.MessageBusy, nil)
		return
	}
	defer s.release()
	result := s.engine.Audit(*request.Source, audit.Mode(request.Mode), request.Functions)
	if !result.OK {
		setErrorCode(r, eval.CodeAuditFailed)
	}
	s.writeJSON(w, r, http.StatusOK, result)
}

type evaluateLimits struct {
	TimeoutMS *int `json:"timeoutMs"`
	MemoryMiB *int `json:"memoryMiB"`
}

type evaluateRequest struct {
	Source    *string         `json:"source"`
	Mode      string          `json:"mode"`
	Scope     json.RawMessage `json:"scope"`
	Functions []string        `json:"functions"`
	Limits    *evaluateLimits `json:"limits"`
}

func (s *Server) handleEvaluate(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		s.writeError(w, r, http.StatusMethodNotAllowed, eval.CodeInvalidRequest, eval.MessageInvalidRequest, nil)
		return
	}
	var request evaluateRequest
	if err := decodeBody(w, r, &request); err != nil {
		s.writeDecodeError(w, r, err)
		return
	}
	if request.Source == nil || !validMode(request.Mode) || len(request.Scope) == 0 {
		s.writeError(w, r, http.StatusBadRequest, eval.CodeInvalidRequest, eval.MessageInvalidRequest, nil)
		return
	}
	if request.Limits != nil {
		if request.Limits.TimeoutMS != nil && *request.Limits.TimeoutMS <= 0 {
			s.writeError(w, r, http.StatusBadRequest, eval.CodeInvalidRequest, eval.MessageInvalidRequest, nil)
			return
		}
		if request.Limits.MemoryMiB != nil && *request.Limits.MemoryMiB <= 0 {
			s.writeError(w, r, http.StatusBadRequest, eval.CodeInvalidRequest, eval.MessageInvalidRequest, nil)
			return
		}
	}

	if !s.acquire() {
		s.writeError(w, r, http.StatusTooManyRequests, eval.CodeBusy, eval.MessageBusy, nil)
		return
	}
	defer s.release()

	evaluation := eval.Request{
		Source:    *request.Source,
		Mode:      audit.Mode(request.Mode),
		Scope:     request.Scope,
		Functions: request.Functions,
	}
	if request.Limits != nil {
		if request.Limits.TimeoutMS != nil {
			timeoutMS := *request.Limits.TimeoutMS
			if timeoutMS > policy.HardLimits.TimeoutMS {
				timeoutMS = policy.HardLimits.TimeoutMS
			}
			evaluation.Timeout = time.Duration(timeoutMS) * time.Millisecond
		}
		if request.Limits.MemoryMiB != nil {
			memoryMiB := *request.Limits.MemoryMiB
			if memoryMiB > policy.HardLimits.MemoryMiB {
				memoryMiB = policy.HardLimits.MemoryMiB
			}
			evaluation.MemoryMiB = memoryMiB
		}
	}

	value, flowErr := s.engine.Evaluate(r.Context(), evaluation)
	if flowErr != nil {
		status := http.StatusOK
		switch flowErr.Code {
		case eval.CodeInvalidRequest:
			status = http.StatusBadRequest
		case eval.CodeInternalError:
			status = http.StatusInternalServerError
		}
		s.writeError(w, r, status, flowErr.Code, flowErr.Message, flowErr.Issues)
		return
	}
	s.writeJSON(w, r, http.StatusOK, struct {
		OK    bool            `json:"ok"`
		Value json.RawMessage `json:"value"`
	}{
		OK:    true,
		Value: value,
	})
}

func validMode(mode string) bool {
	return mode == string(audit.ModeExpression) || mode == string(audit.ModeBody)
}

func (s *Server) acquire() bool {
	select {
	case s.semaphore <- struct{}{}:
		return true
	default:
		return false
	}
}

func (s *Server) release() {
	<-s.semaphore
}

type errorResponse struct {
	OK    bool        `json:"ok"`
	Error *eval.Error `json:"error"`
}

func (s *Server) handleNotFound(w http.ResponseWriter, r *http.Request) {
	s.writeError(w, r, http.StatusNotFound, eval.CodeInvalidRequest, eval.MessageInvalidRequest, nil)
}

func (s *Server) writeDecodeError(w http.ResponseWriter, r *http.Request, err error) {
	var maxBytes *http.MaxBytesError
	if errors.As(err, &maxBytes) {
		s.writeError(w, r, http.StatusRequestEntityTooLarge, eval.CodeInvalidRequest, "Request body is too large.", nil)
		return
	}
	s.writeError(w, r, http.StatusBadRequest, eval.CodeInvalidRequest, eval.MessageInvalidRequest, nil)
}

func (s *Server) writeError(w http.ResponseWriter, r *http.Request, status int, code, message string, issues []audit.Issue) {
	setErrorCode(r, code)
	s.writeJSON(w, r, status, errorResponse{
		OK: false,
		Error: &eval.Error{
			Code:    code,
			Message: message,
			Issues:  issues,
		},
	})
}

func (s *Server) writeJSON(w http.ResponseWriter, r *http.Request, status int, payload any) {
	encoded, err := json.Marshal(payload)
	if err != nil {
		setErrorCode(r, eval.CodeInternalError)
		s.logger.Error("response encoding failed", "error_code", eval.CodeInternalError)
		fallback := []byte(`{"ok":false,"error":{"code":"flow.script_internal_error","message":"Script runtime internal error."}}`)
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(http.StatusInternalServerError)
		_, _ = w.Write(fallback)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_, _ = w.Write(encoded)
}

func decodeBody(w http.ResponseWriter, r *http.Request, target any) error {
	r.Body = http.MaxBytesReader(w, r.Body, maxBodyBytes)
	decoder := json.NewDecoder(r.Body)
	if err := decoder.Decode(target); err != nil {
		return err
	}
	var extra any
	if err := decoder.Decode(&extra); err == nil {
		return fmt.Errorf("unexpected trailing JSON")
	} else if !errors.Is(err, io.EOF) {
		return err
	}
	return nil
}

func (s *Server) withAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.URL.Path, "/v1/") || s.token == "" {
			next.ServeHTTP(w, r)
			return
		}
		provided := []byte(r.Header.Get("Authorization"))
		expected := []byte("Bearer " + s.token)
		if len(provided) != len(expected) || subtle.ConstantTimeCompare(provided, expected) != 1 {
			s.writeError(w, r, http.StatusUnauthorized, eval.CodeUnauthorized, eval.MessageUnauthorized, nil)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) withCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if s.allowedOrigin != "" && origin != "" && (s.allowedOrigin == "*" || origin == s.allowedOrigin) {
			w.Header().Set("Access-Control-Allow-Origin", s.allowedOrigin)
			w.Header().Add("Vary", "Origin")
			w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
			w.Header().Set("Access-Control-Max-Age", "600")
			if r.Method == http.MethodOptions {
				w.WriteHeader(http.StatusNoContent)
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

type requestState struct {
	errorCode string
}

type requestStateKey struct{}

func setErrorCode(r *http.Request, code string) {
	if state, ok := r.Context().Value(requestStateKey{}).(*requestState); ok {
		state.errorCode = code
	}
}

type responseWriter struct {
	http.ResponseWriter
	status int
	wrote  bool
}

func (w *responseWriter) WriteHeader(status int) {
	if w.wrote {
		return
	}
	w.wrote = true
	w.status = status
	w.ResponseWriter.WriteHeader(status)
}

func (w *responseWriter) Write(data []byte) (int, error) {
	if !w.wrote {
		w.WriteHeader(http.StatusOK)
	}
	return w.ResponseWriter.Write(data)
}

func (s *Server) withLogging(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		writer := &responseWriter{ResponseWriter: w, status: http.StatusOK}
		state := &requestState{}
		request := r.WithContext(context.WithValue(r.Context(), requestStateKey{}, state))
		defer func() {
			if recovered := recover(); recovered != nil {
				state.errorCode = eval.CodeInternalError
				if !writer.wrote {
					s.writeError(writer, request, http.StatusInternalServerError, eval.CodeInternalError, eval.MessageInternalError, nil)
				}
			}
			attrs := []any{
				"method", request.Method,
				"path", request.URL.Path,
				"status", writer.status,
				"duration_ms", time.Since(start).Milliseconds(),
			}
			if state.errorCode != "" {
				attrs = append(attrs, "error_code", state.errorCode)
			}
			s.logger.Info("http_request", attrs...)
		}()
		next.ServeHTTP(writer, request)
	})
}

// ValidateBindAddress refuses a non-loopback bind without a token.
// ValidateBindAddress 拒绝无令牌的非回环绑定。
func ValidateBindAddress(addr, token string) error {
	if token != "" {
		return nil
	}
	host, _, err := net.SplitHostPort(addr)
	if err != nil {
		return fmt.Errorf("invalid listen address: %w", err)
	}
	if strings.EqualFold(host, "localhost") {
		return nil
	}
	ip := net.ParseIP(host)
	if ip != nil && ip.IsLoopback() {
		return nil
	}
	return fmt.Errorf("a token is required when listening on a non-loopback address")
}
