package api

import (
	"bytes"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/yd-uikit/workflow-script-runtime/internal/eval"
	"github.com/yd-uikit/workflow-script-runtime/internal/policy"
)

type apiFixture struct {
	server *Server
	engine *eval.Engine
	http   *httptest.Server
}

func loadTestEngine(t *testing.T) *eval.Engine {
	t.Helper()
	seedPolicy, err := os.ReadFile("../../seed/policy.json")
	if err != nil {
		t.Fatalf("read policy: %v", err)
	}
	seedFunctions, err := os.ReadFile("../../seed/functions.json")
	if err != nil {
		t.Fatalf("read functions: %v", err)
	}
	runtimePolicy, warnings, err := policy.Load(seedPolicy, seedFunctions, nil, nil, eval.RegisteredFunctions(), nil)
	if err != nil {
		t.Fatalf("load policy: %v", err)
	}
	if len(warnings) != 0 {
		t.Fatalf("unexpected warnings: %v", warnings)
	}
	engine, err := eval.NewEngine(eval.Config{
		Policy:       runtimePolicy,
		MaxTimeout:   500 * time.Millisecond,
		MaxMemoryMiB: 16,
	})
	if err != nil {
		t.Fatalf("new engine: %v", err)
	}
	return engine
}

func newFixture(t *testing.T, token, allowedOrigin string, maxConcurrent int, logger *slog.Logger) *apiFixture {
	t.Helper()
	if logger == nil {
		logger = slog.New(slog.NewTextHandler(io.Discard, nil))
	}
	engine := loadTestEngine(t)
	server, err := New(Options{
		Engine:        engine,
		PolicyVersion: "2026-12-20.1",
		Token:         token,
		MaxConcurrent: maxConcurrent,
		AllowedOrigin: allowedOrigin,
		Logger:        logger,
		Version:       ServiceVersion,
	})
	if err != nil {
		t.Fatalf("new server: %v", err)
	}
	testServer := httptest.NewServer(server.Handler())
	t.Cleanup(testServer.Close)
	return &apiFixture{server: server, engine: engine, http: testServer}
}

func doRequest(t *testing.T, client *http.Client, method, url, authorization string, body []byte) (int, http.Header, []byte) {
	t.Helper()
	request, err := http.NewRequest(method, url, bytes.NewReader(body))
	if err != nil {
		t.Fatalf("new request: %v", err)
	}
	if authorization != "" {
		request.Header.Set("Authorization", authorization)
	}
	if body != nil {
		request.Header.Set("Content-Type", "application/json")
	}
	response, err := client.Do(request)
	if err != nil {
		t.Fatalf("request: %v", err)
	}
	defer response.Body.Close()
	data, err := io.ReadAll(response.Body)
	if err != nil {
		t.Fatalf("read response: %v", err)
	}
	return response.StatusCode, response.Header, data
}

func postJSON(t *testing.T, client *http.Client, url, authorization string, payload any) (int, http.Header, []byte) {
	t.Helper()
	body, err := json.Marshal(payload)
	if err != nil {
		t.Fatalf("marshal request: %v", err)
	}
	return doRequest(t, client, http.MethodPost, url, authorization, body)
}

func decodeMap(t *testing.T, data []byte) map[string]any {
	t.Helper()
	var value map[string]any
	if err := json.Unmarshal(data, &value); err != nil {
		t.Fatalf("decode response %q: %v", data, err)
	}
	return value
}

func TestHealthz(t *testing.T) {
	fixture := newFixture(t, "secret", "", 4, nil)
	status, header, data := doRequest(t, fixture.http.Client(), http.MethodGet, fixture.http.URL+"/healthz", "", nil)
	if status != http.StatusOK {
		t.Fatalf("status %d: %s", status, data)
	}
	if !strings.HasPrefix(header.Get("Content-Type"), "application/json") {
		t.Fatalf("unexpected content type %q", header.Get("Content-Type"))
	}
	body := decodeMap(t, data)
	if body["ok"] != true || body["engine"] != "goja" || body["version"] != "1.0.0" || body["policyVersion"] != "2026-12-20.1" {
		t.Fatalf("unexpected health body: %v", body)
	}
}

func TestAuthIsRequiredOnlyForV1(t *testing.T) {
	fixture := newFixture(t, "secret-token", "", 4, nil)
	payload := map[string]any{
		"source": "true",
		"mode":   "expression",
		"scope":  map[string]any{"iteration": 1, "output": nil, "inputs": map[string]any{}, "config": map[string]any{}},
	}
	for _, authorization := range []string{"", "Bearer wrong", "secret-token"} {
		status, _, data := postJSON(t, fixture.http.Client(), fixture.http.URL+"/v1/evaluate", authorization, payload)
		if authorization == "Bearer secret-token" {
			if status != http.StatusOK {
				t.Fatalf("expected authorized status, got %d: %s", status, data)
			}
			continue
		}
		if status != http.StatusUnauthorized {
			t.Fatalf("expected 401, got %d: %s", status, data)
		}
		body := decodeMap(t, data)
		errorBody, _ := body["error"].(map[string]any)
		if errorBody["code"] != eval.CodeUnauthorized {
			t.Fatalf("unexpected error body: %v", body)
		}
	}
	status, _, _ := doRequest(t, fixture.http.Client(), http.MethodGet, fixture.http.URL+"/healthz", "", nil)
	if status != http.StatusOK {
		t.Fatalf("health must remain unauthenticated")
	}
}

func TestAuditEndpoint(t *testing.T) {
	fixture := newFixture(t, "", "", 4, nil)
	status, _, data := postJSON(t, fixture.http.Client(), fixture.http.URL+"/v1/audit", "", map[string]any{
		"source":    `iteration < 3 && inputs.ready === true`,
		"mode":      "expression",
		"functions": []string{},
	})
	if status != http.StatusOK {
		t.Fatalf("status %d: %s", status, data)
	}
	body := decodeMap(t, data)
	if body["ok"] != true {
		t.Fatalf("expected audit success: %v", body)
	}
	if _, ok := body["issues"].([]any); !ok {
		t.Fatalf("issues must be a JSON array, got %#v", body["issues"])
	}
	if count, _ := body["nodes"].(float64); count <= 0 {
		t.Fatalf("expected node count: %v", body)
	}

	status, _, data = postJSON(t, fixture.http.Client(), fixture.http.URL+"/v1/audit", "", map[string]any{
		"source": "fetch('https://example.invalid')",
		"mode":   "expression",
	})
	if status != http.StatusOK {
		t.Fatalf("audit failures should be 200, got %d", status)
	}
	body = decodeMap(t, data)
	if body["ok"] != false {
		t.Fatalf("expected audit failure: %v", body)
	}
	issues, _ := body["issues"].([]any)
	if len(issues) == 0 {
		t.Fatalf("expected issues: %v", body)
	}
	first, _ := issues[0].(map[string]any)
	if first["code"] != "script_forbidden_identifier" {
		t.Fatalf("unexpected issue: %v", first)
	}

	status, _, _ = postJSON(t, fixture.http.Client(), fixture.http.URL+"/v1/audit", "", map[string]any{
		"source": "true",
	})
	if status != http.StatusBadRequest {
		t.Fatalf("expected invalid request for missing mode, got %d", status)
	}
}

func TestEvaluateEndpoint(t *testing.T) {
	fixture := newFixture(t, "", "", 4, nil)
	scope := map[string]any{
		"iteration":      2,
		"output":         map[string]any{"score": 0.9},
		"previousOutput": nil,
		"inputs":         map[string]any{"amount": 42},
		"config":         map[string]any{},
	}
	status, _, data := postJSON(t, fixture.http.Client(), fixture.http.URL+"/v1/evaluate", "", map[string]any{
		"source": "iteration === 2 && inputs.amount === 42",
		"mode":   "expression",
		"scope":  scope,
	})
	if status != http.StatusOK {
		t.Fatalf("status %d: %s", status, data)
	}
	body := decodeMap(t, data)
	if body["ok"] != true || body["value"] != true {
		t.Fatalf("unexpected result: %v", body)
	}

	status, _, data = postJSON(t, fixture.http.Client(), fixture.http.URL+"/v1/evaluate", "", map[string]any{
		"source": "functions.len(inputs.name)",
		"mode":   "expression",
		"scope":  scope,
	})
	if status != http.StatusOK {
		t.Fatalf("evaluation errors should be 200, got %d: %s", status, data)
	}
	body = decodeMap(t, data)
	if body["ok"] != false {
		t.Fatalf("expected failure: %v", body)
	}
	errorBody, _ := body["error"].(map[string]any)
	if errorBody["code"] != eval.CodeFunctionNotAllowed {
		t.Fatalf("unexpected error: %v", body)
	}
	issues, _ := errorBody["issues"].([]any)
	if len(issues) == 0 {
		t.Fatalf("expected audit issues: %v", errorBody)
	}

	status, _, data = postJSON(t, fixture.http.Client(), fixture.http.URL+"/v1/evaluate", "", map[string]any{
		"source": "while (true) {}",
		"mode":   "body",
		"scope":  scope,
		"limits": map[string]any{"timeoutMs": 30},
	})
	if status != http.StatusOK {
		t.Fatalf("timeout should be 200, got %d: %s", status, data)
	}
	body = decodeMap(t, data)
	errorBody, _ = body["error"].(map[string]any)
	if errorBody["code"] != eval.CodeTimeout {
		t.Fatalf("expected timeout: %v", body)
	}

	status, _, _ = postJSON(t, fixture.http.Client(), fixture.http.URL+"/v1/evaluate", "", map[string]any{
		"source": "true",
		"mode":   "not-a-mode",
		"scope":  scope,
	})
	if status != http.StatusBadRequest {
		t.Fatalf("expected invalid mode status, got %d", status)
	}
}

func TestEvaluateBusySemaphore(t *testing.T) {
	fixture := newFixture(t, "", "", 1, nil)
	fixture.server.semaphore <- struct{}{}
	payload := map[string]any{
		"source": "true",
		"mode":   "expression",
		"scope":  map[string]any{"iteration": 1, "output": nil, "inputs": map[string]any{}, "config": map[string]any{}},
	}
	status, _, data := postJSON(t, fixture.http.Client(), fixture.http.URL+"/v1/evaluate", "", payload)
	if status != http.StatusTooManyRequests {
		t.Fatalf("expected 429, got %d: %s", status, data)
	}
	body := decodeMap(t, data)
	errorBody, _ := body["error"].(map[string]any)
	if errorBody["code"] != eval.CodeBusy {
		t.Fatalf("unexpected busy error: %v", body)
	}
	status, _, _ = postJSON(t, fixture.http.Client(), fixture.http.URL+"/v1/audit", "", map[string]any{
		"source": "true",
		"mode":   "expression",
	})
	if status != http.StatusTooManyRequests {
		t.Fatalf("audit must also respect the concurrency limit, got %d", status)
	}
	<-fixture.server.semaphore

	status, _, _ = postJSON(t, fixture.http.Client(), fixture.http.URL+"/v1/evaluate", "", payload)
	if status != http.StatusOK {
		t.Fatalf("expected released semaphore to accept request, got %d", status)
	}
}

func TestRequestBodyLimit(t *testing.T) {
	fixture := newFixture(t, "", "", 4, nil)
	large := `{"source":"` + strings.Repeat("a", maxBodyBytes+1024) + `","mode":"expression"}`
	status, _, data := doRequest(t, fixture.http.Client(), http.MethodPost, fixture.http.URL+"/v1/audit", "", []byte(large))
	if status != http.StatusRequestEntityTooLarge {
		t.Fatalf("expected 413, got %d: %s", status, data)
	}
	body := decodeMap(t, data)
	if body["ok"] != false {
		t.Fatalf("expected JSON error body: %v", body)
	}
}

func TestCORS(t *testing.T) {
	fixture := newFixture(t, "secret", "https://client.example", 4, nil)
	request, _ := http.NewRequest(http.MethodOptions, fixture.http.URL+"/v1/evaluate", nil)
	request.Header.Set("Origin", "https://client.example")
	request.Header.Set("Access-Control-Request-Method", "POST")
	response, err := fixture.http.Client().Do(request)
	if err != nil {
		t.Fatalf("preflight: %v", err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusNoContent {
		t.Fatalf("expected 204 preflight without auth, got %d", response.StatusCode)
	}
	if response.Header.Get("Access-Control-Allow-Origin") != "https://client.example" {
		t.Fatalf("missing CORS origin header")
	}
	if !strings.Contains(response.Header.Get("Access-Control-Allow-Headers"), "Authorization") {
		t.Fatalf("missing allowed headers")
	}

	request, _ = http.NewRequest(http.MethodPost, fixture.http.URL+"/v1/evaluate", strings.NewReader(`{}`))
	request.Header.Set("Origin", "https://evil.example")
	request.Header.Set("Authorization", "Bearer secret")
	response, err = fixture.http.Client().Do(request)
	if err != nil {
		t.Fatalf("cross-origin request: %v", err)
	}
	defer response.Body.Close()
	if response.Header.Get("Access-Control-Allow-Origin") != "" {
		t.Fatalf("non-matching origin must not receive CORS permission")
	}
}

func TestCORSDisabledByDefault(t *testing.T) {
	fixture := newFixture(t, "", "", 4, nil)
	request, _ := http.NewRequest(http.MethodOptions, fixture.http.URL+"/v1/evaluate", nil)
	request.Header.Set("Origin", "https://client.example")
	response, err := fixture.http.Client().Do(request)
	if err != nil {
		t.Fatalf("preflight: %v", err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusMethodNotAllowed {
		t.Fatalf("expected no CORS route by default, got %d", response.StatusCode)
	}
	if response.Header.Get("Access-Control-Allow-Origin") != "" {
		t.Fatalf("CORS must be disabled by default")
	}
}

func TestRequestLogsDoNotContainSourceOrScope(t *testing.T) {
	var logs bytes.Buffer
	logger := slog.New(slog.NewJSONHandler(&logs, &slog.HandlerOptions{Level: slog.LevelInfo}))
	fixture := newFixture(t, "secret-token", "", 4, logger)
	sourceMarker := "SECRET_SOURCE_MARKER"
	scopeMarker := "SECRET_SCOPE_MARKER"
	payload := map[string]any{
		"source": "fetch('" + sourceMarker + "')",
		"mode":   "expression",
		"scope": map[string]any{
			"iteration": 1,
			"output":    nil,
			"inputs":    map[string]any{"token": scopeMarker},
			"config":    map[string]any{},
		},
	}
	status, _, _ := postJSON(t, fixture.http.Client(), fixture.http.URL+"/v1/evaluate", "Bearer secret-token", payload)
	if status != http.StatusOK {
		t.Fatalf("expected evaluation failure response, got %d", status)
	}
	output := logs.String()
	for _, forbidden := range []string{sourceMarker, scopeMarker, "secret-token", "source\"", "scope\""} {
		if strings.Contains(output, forbidden) {
			t.Fatalf("request log leaked %q: %s", forbidden, output)
		}
	}
	if !strings.Contains(output, `"method"`) || !strings.Contains(output, `"path"`) || !strings.Contains(output, `"status"`) || !strings.Contains(output, `"duration_ms"`) || !strings.Contains(output, `"error_code"`) {
		t.Fatalf("request log is missing required fields: %s", output)
	}
}

func TestNotFoundMethodAndMalformedJSON(t *testing.T) {
	fixture := newFixture(t, "", "", 4, nil)
	status, _, data := doRequest(t, fixture.http.Client(), http.MethodGet, fixture.http.URL+"/missing", "", nil)
	if status != http.StatusNotFound || decodeMap(t, data)["ok"] != false {
		t.Fatalf("expected JSON 404, got %d %s", status, data)
	}
	status, _, data = doRequest(t, fixture.http.Client(), http.MethodGet, fixture.http.URL+"/v1/audit", "", nil)
	if status != http.StatusMethodNotAllowed || decodeMap(t, data)["ok"] != false {
		t.Fatalf("expected JSON 405, got %d %s", status, data)
	}
	status, _, data = doRequest(t, fixture.http.Client(), http.MethodPost, fixture.http.URL+"/v1/audit", "", []byte(`{`))
	if status != http.StatusBadRequest || decodeMap(t, data)["ok"] != false {
		t.Fatalf("expected JSON 400, got %d %s", status, data)
	}
	status, _, _ = doRequest(t, fixture.http.Client(), http.MethodPost, fixture.http.URL+"/v1/audit", "", []byte(`{"source":"true","mode":"expression"} {}`))
	if status != http.StatusBadRequest {
		t.Fatalf("expected trailing JSON rejection, got %d", status)
	}
}

func TestPanicRecovery(t *testing.T) {
	fixture := newFixture(t, "", "", 4, nil)
	handler := fixture.server.withLogging(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		panic("SECRET_PANIC_VALUE")
	}))
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/panic", nil)
	handler.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusInternalServerError {
		t.Fatalf("expected 500, got %d", recorder.Code)
	}
	body := recorder.Body.String()
	if strings.Contains(body, "SECRET_PANIC_VALUE") {
		t.Fatalf("panic value leaked: %s", body)
	}
	decoded := decodeMap(t, recorder.Body.Bytes())
	errorBody, _ := decoded["error"].(map[string]any)
	if errorBody["code"] != eval.CodeInternalError {
		t.Fatalf("unexpected recovery body: %s", body)
	}
}

func TestValidateBindAddress(t *testing.T) {
	tests := []struct {
		name    string
		addr    string
		token   string
		wantErr bool
	}{
		{name: "default loopback", addr: "127.0.0.1:8787"},
		{name: "localhost", addr: "localhost:8787"},
		{name: "ipv6 loopback", addr: "[::1]:8787"},
		{name: "all interfaces without token", addr: "0.0.0.0:8787", wantErr: true},
		{name: "empty host without token", addr: ":8787", wantErr: true},
		{name: "lan without token", addr: "192.168.1.4:8787", wantErr: true},
		{name: "lan with token", addr: "192.168.1.4:8787", token: "secret"},
		{name: "invalid address", addr: "not-an-address", wantErr: true},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			err := ValidateBindAddress(test.addr, test.token)
			if test.wantErr && err == nil {
				t.Fatalf("expected error")
			}
			if !test.wantErr && err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
		})
	}
}
