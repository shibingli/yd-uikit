package eval

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/dop251/goja"

	"github.com/yd-uikit/workflow-script-runtime/internal/audit"
	"github.com/yd-uikit/workflow-script-runtime/internal/policy"
)

func seedFile(t *testing.T, name string) []byte {
	t.Helper()
	data, err := os.ReadFile("../../seed/" + name)
	if err != nil {
		t.Fatalf("read seed %s: %v", name, err)
	}
	return data
}

func testPolicy(t *testing.T, override []byte) *policy.Runtime {
	t.Helper()
	runtimePolicy, warnings, err := policy.Load(
		seedFile(t, "policy.json"),
		seedFile(t, "functions.json"),
		override,
		nil,
		RegisteredFunctions(),
		nil,
	)
	if err != nil {
		t.Fatalf("load test policy: %v", err)
	}
	if len(warnings) != 0 {
		t.Fatalf("unexpected policy warnings: %v", warnings)
	}
	return runtimePolicy
}

func testEngine(t *testing.T, override []byte, timeout time.Duration, memoryMiB int) *Engine {
	t.Helper()
	if timeout <= 0 {
		timeout = 2 * time.Second
	}
	if memoryMiB <= 0 {
		memoryMiB = 64
	}
	engine, err := NewEngine(Config{
		Policy:       testPolicy(t, override),
		MaxTimeout:   timeout,
		MaxMemoryMiB: memoryMiB,
	})
	if err != nil {
		t.Fatalf("new engine: %v", err)
	}
	return engine
}

func makeScope(fields map[string]any) json.RawMessage {
	value := map[string]any{
		"iteration":      1,
		"output":         nil,
		"previousOutput": nil,
		"inputs":         map[string]any{},
		"config":         map[string]any{},
	}
	for key, item := range fields {
		value[key] = item
	}
	encoded, err := json.Marshal(value)
	if err != nil {
		panic(err)
	}
	return encoded
}

func evaluateRaw(t *testing.T, engine *Engine, mode audit.Mode, source string, scope json.RawMessage, functions []string) (json.RawMessage, *Error) {
	t.Helper()
	return engine.Evaluate(context.Background(), Request{
		Source:    source,
		Mode:      mode,
		Scope:     scope,
		Functions: functions,
	})
}

func mustValue(t *testing.T, engine *Engine, mode audit.Mode, source string, scope json.RawMessage, functions []string) any {
	t.Helper()
	raw, flowErr := evaluateRaw(t, engine, mode, source, scope, functions)
	if flowErr != nil {
		t.Fatalf("evaluation failed: %+v", flowErr)
	}
	var value any
	if err := json.Unmarshal(raw, &value); err != nil {
		t.Fatalf("decode result %s: %v", raw, err)
	}
	return value
}

func TestExpressionArrowAndBodyModes(t *testing.T) {
	engine := testEngine(t, nil, 0, 0)
	scope := makeScope(map[string]any{
		"iteration":      2,
		"output":         map[string]any{"score": 0.9},
		"previousOutput": map[string]any{"attempt": 1},
		"inputs":         map[string]any{"amount": 42},
		"config":         map[string]any{"enabled": true},
	})

	tests := []struct {
		name   string
		mode   audit.Mode
		source string
		want   any
	}{
		{
			name:   "expression scope",
			mode:   audit.ModeExpression,
			source: `iteration === 2 && output.score === 0.9 && previousOutput.attempt === 1 && inputs.amount === 42 && config.enabled === true`,
			want:   true,
		},
		{
			name:   "arrow function",
			mode:   audit.ModeExpression,
			source: `(scope) => scope.inputs.amount > 40 && scope.output.score === 0.9`,
			want:   true,
		},
		{
			name:   "body object",
			mode:   audit.ModeBody,
			source: "const next = iteration + 1;\nreturn { next, ok: inputs.amount > 40 };",
			want:   map[string]any{"next": float64(3), "ok": true},
		},
		{
			name:   "body boolean",
			mode:   audit.ModeBody,
			source: `return inputs.amount === 42;`,
			want:   true,
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			got := mustValue(t, engine, test.mode, test.source, scope, nil)
			if fmt.Sprint(got) != fmt.Sprint(test.want) {
				t.Fatalf("got %#v, want %#v", got, test.want)
			}
		})
	}
}

func TestOptionalScopeFieldsAreUndefined(t *testing.T) {
	engine := testEngine(t, nil, 0, 0)
	scope := json.RawMessage(`{"iteration":1,"inputs":{},"config":{}}`)
	value := mustValue(t, engine, audit.ModeExpression, `typeof output === "undefined" && typeof previousOutput === "undefined"`, scope, nil)
	if value != true {
		t.Fatalf("expected optional fields to be undefined, got %#v", value)
	}
}

func TestHostFunctionsAreSynchronousAndDeterministic(t *testing.T) {
	engine := testEngine(t, nil, 0, 0)
	source := `
		functions.len("你好") === 2 &&
		functions.contains("alpha", "ph") &&
		functions.startsWith("alpha", "al") &&
		functions.endsWith("alpha", "ha") &&
		functions.lower("AbC") === "abc" &&
		functions.upper("AbC") === "ABC" &&
		functions.trim("  x  ") === "x" &&
		functions.number("3.5") === 3.5 &&
		functions.string(true) === "true" &&
		functions.bool(0) === false &&
		functions.jsonGet(inputs, "customer.tiers.0") === "vip"
	`
	scope := makeScope(map[string]any{
		"inputs": map[string]any{
			"customer": map[string]any{"tiers": []any{"vip", "gold"}},
		},
	})
	functions := []string{
		"len", "contains", "startsWith", "endsWith", "lower", "upper",
		"trim", "number", "string", "bool", "jsonGet",
	}
	value := mustValue(t, engine, audit.ModeExpression, source, scope, functions)
	if value != true {
		t.Fatalf("expected host function chain to be true, got %#v", value)
	}
}

func TestHostFunctionWhitelistAtRegistration(t *testing.T) {
	engine := testEngine(t, nil, 0, 0)
	scope := makeScope(nil)

	if _, flowErr := evaluateRaw(t, engine, audit.ModeExpression, `functions.len("x") === 1`, scope, nil); flowErr == nil || flowErr.Code != CodeFunctionNotAllowed {
		t.Fatalf("expected unrequested function rejection, got %+v", flowErr)
	}
	if _, flowErr := evaluateRaw(t, engine, audit.ModeExpression, `functions.fetch("x")`, scope, []string{"fetch"}); flowErr == nil || flowErr.Code != CodeFunctionNotAllowed {
		t.Fatalf("expected denied function rejection, got %+v", flowErr)
	}
	if _, flowErr := evaluateRaw(t, engine, audit.ModeExpression, `functions.now()`, scope, []string{"now"}); flowErr == nil || flowErr.Code != CodeFunctionNotAllowed {
		t.Fatalf("expected disabled function rejection, got %+v", flowErr)
	}

	value := mustValue(t, engine, audit.ModeExpression, `functions["len"]("x") === 1 && Object.keys(functions).length === 1`, scope, []string{"len"})
	if value != true {
		t.Fatalf("expected requested function to work, got %#v", value)
	}
}

func TestDeniedFunctionPolicyOverride(t *testing.T) {
	engine := testEngine(t, []byte(`{"deniedFunctions":["len"]}`), 0, 0)
	_, flowErr := evaluateRaw(t, engine, audit.ModeExpression, `functions.len("x") === 1`, makeScope(nil), []string{"len"})
	if flowErr == nil || flowErr.Code != CodeFunctionNotAllowed {
		t.Fatalf("expected denied function, got %+v", flowErr)
	}
}

func TestHostFunctionBoundaries(t *testing.T) {
	t.Run("argument size", func(t *testing.T) {
		engine := testEngine(t, []byte(`{"limits":{"hostArgBytes":16}}`), 0, 0)
		_, flowErr := evaluateRaw(t, engine, audit.ModeExpression, `functions.len("this argument is over sixteen bytes")`, makeScope(nil), []string{"len"})
		if flowErr == nil || flowErr.Code != CodeEvaluationFailed {
			t.Fatalf("expected argument boundary failure, got %+v", flowErr)
		}
	})
	t.Run("result size", func(t *testing.T) {
		engine := testEngine(t, []byte(`{"limits":{"hostResultBytes":16}}`), 0, 0)
		scope := makeScope(map[string]any{
			"inputs": map[string]any{"blob": strings.Repeat("x", 64)},
		})
		_, flowErr := evaluateRaw(t, engine, audit.ModeExpression, `functions.jsonGet(inputs, "blob")`, scope, []string{"jsonGet"})
		if flowErr == nil || flowErr.Code != CodeEvaluationFailed {
			t.Fatalf("expected result boundary failure, got %+v", flowErr)
		}
	})
	t.Run("call budget", func(t *testing.T) {
		engine := testEngine(t, []byte(`{"limits":{"hostCalls":2}}`), 0, 0)
		source := `(() => { functions.len("x"); functions.len("x"); functions.len("x"); return true; })()`
		_, flowErr := evaluateRaw(t, engine, audit.ModeExpression, source, makeScope(nil), []string{"len"})
		if flowErr == nil || flowErr.Code != CodeFunctionBudget {
			t.Fatalf("expected call budget failure, got %+v", flowErr)
		}
	})
	t.Run("invalid type", func(t *testing.T) {
		engine := testEngine(t, nil, 0, 0)
		_, flowErr := evaluateRaw(t, engine, audit.ModeExpression, `functions.len(42)`, makeScope(nil), []string{"len"})
		if flowErr == nil || flowErr.Code != CodeEvaluationFailed {
			t.Fatalf("expected host argument type failure, got %+v", flowErr)
		}
	})
	t.Run("prototype path", func(t *testing.T) {
		engine := testEngine(t, nil, 0, 0)
		_, flowErr := evaluateRaw(t, engine, audit.ModeExpression, `functions.jsonGet(inputs, "constructor")`, makeScope(nil), []string{"jsonGet"})
		if flowErr == nil || flowErr.Code != CodeEvaluationFailed {
			t.Fatalf("expected unsafe path failure, got %+v", flowErr)
		}
	})
	t.Run("nested function argument", func(t *testing.T) {
		engine := testEngine(t, nil, 0, 0)
		_, flowErr := evaluateRaw(t, engine, audit.ModeExpression, `functions.len({ fn: () => 1 })`, makeScope(nil), []string{"len"})
		if flowErr == nil || flowErr.Code != CodeEvaluationFailed {
			t.Fatalf("expected nested function rejection, got %+v", flowErr)
		}
	})
}

func TestTimeoutAndCancellation(t *testing.T) {
	engine := testEngine(t, nil, 200*time.Millisecond, 0)
	start := time.Now()
	_, flowErr := engine.Evaluate(context.Background(), Request{
		Source:  "while (true) {}",
		Mode:    audit.ModeBody,
		Scope:   makeScope(nil),
		Timeout: 50 * time.Millisecond,
	})
	if flowErr == nil || flowErr.Code != CodeTimeout {
		t.Fatalf("expected timeout, got %+v", flowErr)
	}
	if elapsed := time.Since(start); elapsed > time.Second {
		t.Fatalf("timeout took too long: %v", elapsed)
	}

	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	_, flowErr = engine.Evaluate(ctx, Request{
		Source: "true",
		Mode:   audit.ModeExpression,
		Scope:  makeScope(nil),
	})
	if flowErr == nil || flowErr.Code != CodeTimeout {
		t.Fatalf("expected cancelled evaluation timeout, got %+v", flowErr)
	}
}

func TestMemoryWatchdog(t *testing.T) {
	engine := testEngine(t, nil, 3*time.Second, 1)
	source := `
		const bucket = [];
		while (true) {
			bucket.push(new Array(200000).fill("0123456789abcdef"));
		}
	`
	_, flowErr := evaluateRaw(t, engine, audit.ModeBody, source, makeScope(nil), nil)
	if flowErr == nil || flowErr.Code != CodeMemoryLimit {
		t.Fatalf("expected memory limit, got %+v", flowErr)
	}
}

func TestStackOverflowMapsToMemoryLimit(t *testing.T) {
	engine := testEngine(t, nil, 2*time.Second, 0)
	source := "function recurse() { return recurse(); }\nrecurse();"
	_, flowErr := evaluateRaw(t, engine, audit.ModeBody, source, makeScope(nil), nil)
	if flowErr == nil || flowErr.Code != CodeMemoryLimit {
		t.Fatalf("expected stack overflow memory limit, got %+v", flowErr)
	}
}

func TestResultBoundaries(t *testing.T) {
	engine := testEngine(t, nil, 0, 0)
	tests := []struct {
		name   string
		source string
		code   string
	}{
		{name: "function", source: `() => () => true`, code: CodeEvaluationFailed},
		{name: "cycle", source: `(() => { const value = {}; value.self = value; return value; })()`, code: CodeEvaluationFailed},
		{name: "bigint", source: `1n`, code: CodeEvaluationFailed},
		{name: "nested bigint", source: `({ value: 1n })`, code: CodeEvaluationFailed},
		{name: "nested function", source: `({ fn: () => true })`, code: CodeEvaluationFailed},
		{name: "symbol", source: `Symbol("x")`, code: CodeEvaluationFailed},
		{name: "promise", source: `Promise.resolve(1)`, code: CodeEvaluationFailed},
		{name: "too large", source: `"x".repeat(2 * 1024 * 1024)`, code: CodeResultTooLarge},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			_, flowErr := evaluateRaw(t, engine, audit.ModeExpression, test.source, makeScope(nil), nil)
			if flowErr == nil || flowErr.Code != test.code {
				t.Fatalf("expected %s, got %+v", test.code, flowErr)
			}
		})
	}
}

func TestMultipleEmptyArraysResult(t *testing.T) {
	engine := testEngine(t, nil, 0, 0)
	value := mustValue(t, engine, audit.ModeExpression, `({ a: [], b: [] })`, makeScope(nil), nil)
	want := map[string]any{"a": []any{}, "b": []any{}}
	if fmt.Sprint(value) != fmt.Sprint(want) {
		t.Fatalf("got %#v, want %#v", value, want)
	}
}

func TestUndefinedResultIsJSONNull(t *testing.T) {
	engine := testEngine(t, nil, 0, 0)
	raw, flowErr := evaluateRaw(t, engine, audit.ModeBody, `const x = 1;`, makeScope(nil), nil)
	if flowErr != nil {
		t.Fatalf("unexpected error: %+v", flowErr)
	}
	if string(raw) != "null" {
		t.Fatalf("expected null, got %s", raw)
	}
}

func TestNoHostGlobalsAreExposed(t *testing.T) {
	vm := goja.New()
	vm.SetMaxCallStackSize(maxCallStackSize)
	hostFunctions := vm.NewObject()
	if err := installGlobals(vm, makeScope(nil), hostFunctions); err != nil {
		t.Fatalf("install globals: %v", err)
	}
	hardenGlobals(vm, nil)
	for _, name := range append(append([]string{}, policy.BaselineDeniedGlobals...), runtimeOnlyDeniedGlobals...) {
		value := vm.Get(name)
		if value != nil && !goja.IsUndefined(value) {
			t.Fatalf("global %q is still exposed", name)
		}
	}
	for _, name := range []string{"scope", "functions", "iteration", "output", "previousOutput", "inputs", "config"} {
		value := vm.Get(name)
		if value == nil || goja.IsUndefined(value) {
			t.Fatalf("global %q should exist", name)
		}
	}
}

func TestProtoScopeIsolation(t *testing.T) {
	engine := testEngine(t, nil, 0, 0)
	scope := json.RawMessage(`{
		"iteration": 1,
		"output": null,
		"inputs": {"__proto__": {"polluted": true}},
		"config": {}
	}`)
	source := `({}).polluted === undefined && inputs.polluted === undefined && Object.keys(inputs).includes("__proto__")`
	value := mustValue(t, engine, audit.ModeExpression, source, scope, nil)
	if value != true {
		t.Fatalf("expected __proto__ to remain own data, got %#v", value)
	}
}

func TestProgramCacheReuse(t *testing.T) {
	engine := testEngine(t, nil, 0, 0)
	scope := makeScope(nil)
	source := `iteration === 1`
	for i := 0; i < 3; i++ {
		if value := mustValue(t, engine, audit.ModeExpression, source, scope, nil); value != true {
			t.Fatalf("unexpected result")
		}
	}
	if engine.CacheSize() != 1 {
		t.Fatalf("expected one cached program, got %d", engine.CacheSize())
	}
	if _, flowErr := evaluateRaw(t, engine, audit.ModeBody, "true", scope, nil); flowErr != nil {
		t.Fatalf("unexpected body evaluation failure: %+v", flowErr)
	}
	if engine.CacheSize() != 2 {
		t.Fatalf("expected mode to be part of cache key, got %d", engine.CacheSize())
	}
}

func TestConcurrentEvaluations(t *testing.T) {
	engine := testEngine(t, nil, 0, 0)
	const workers = 40
	var wait sync.WaitGroup
	errors := make(chan error, workers)
	for i := 0; i < workers; i++ {
		i := i
		wait.Add(1)
		go func() {
			defer wait.Done()
			scope := makeScope(map[string]any{"inputs": map[string]any{"n": i}})
			raw, flowErr := engine.Evaluate(context.Background(), Request{
				Source: `inputs.n * 2`,
				Mode:   audit.ModeExpression,
				Scope:  scope,
			})
			if flowErr != nil {
				errors <- flowErr
				return
			}
			var value float64
			if err := json.Unmarshal(raw, &value); err != nil {
				errors <- err
				return
			}
			if value != float64(i*2) {
				errors <- fmt.Errorf("worker %d got %v", i, value)
			}
		}()
	}
	wait.Wait()
	close(errors)
	for err := range errors {
		t.Error(err)
	}
}

func TestProgramCacheIsBoundedLRU(t *testing.T) {
	cache := newProgramCache(3)
	programs := make([]*goja.Program, 5)
	for i := range programs {
		program, err := goja.Compile("", fmt.Sprintf("var value = %d", i), false)
		if err != nil {
			t.Fatalf("compile: %v", err)
		}
		programs[i] = program
	}
	for i := 0; i < 3; i++ {
		cache.put(cacheKeyFor("expression", fmt.Sprintf("source-%d", i)), programs[i])
	}
	if cache.len() != 3 {
		t.Fatalf("expected cache size 3, got %d", cache.len())
	}
	if _, ok := cache.get(cacheKeyFor("expression", "source-0")); !ok {
		t.Fatalf("first entry should be present")
	}
	cache.put(cacheKeyFor("expression", "source-3"), programs[3])
	if cache.len() != 3 {
		t.Fatalf("expected bounded cache, got %d", cache.len())
	}
	if _, ok := cache.get(cacheKeyFor("expression", "source-1")); ok {
		t.Fatalf("least-recently-used entry should have been evicted")
	}
	if _, ok := cache.get(cacheKeyFor("expression", "source-0")); !ok {
		t.Fatalf("recently used entry should remain")
	}
}

func TestScopeValidation(t *testing.T) {
	engine := testEngine(t, nil, 0, 0)
	tests := []struct {
		name  string
		scope json.RawMessage
	}{
		{name: "invalid json", scope: json.RawMessage(`{`)},
		{name: "array", scope: json.RawMessage(`[]`)},
		{name: "iteration string", scope: json.RawMessage(`{"iteration":"1","inputs":{},"config":{}}`)},
		{name: "inputs array", scope: json.RawMessage(`{"iteration":1,"inputs":[],"config":{}}`)},
		{name: "config null", scope: json.RawMessage(`{"iteration":1,"inputs":{},"config":null}`)},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			_, flowErr := evaluateRaw(t, engine, audit.ModeExpression, "true", test.scope, nil)
			if flowErr == nil || flowErr.Code != CodeInvalidRequest {
				t.Fatalf("expected invalid request, got %+v", flowErr)
			}
		})
	}
	t.Run("too large", func(t *testing.T) {
		engine := testEngine(t, []byte(`{"limits":{"scopeBytes":32}}`), 0, 0)
		scope := makeScope(map[string]any{"inputs": map[string]any{"large": strings.Repeat("x", 64)}})
		_, flowErr := evaluateRaw(t, engine, audit.ModeExpression, "true", scope, nil)
		if flowErr == nil || flowErr.Code != CodeInvalidRequest {
			t.Fatalf("expected scope size failure, got %+v", flowErr)
		}
	})
}

func TestSanitizedErrors(t *testing.T) {
	engine := testEngine(t, nil, 0, 0)
	source := `throw new Error("SECRET_SOURCE_MARKER")`
	scope := makeScope(map[string]any{"inputs": map[string]any{"token": "SECRET_SCOPE_MARKER"}})
	_, flowErr := evaluateRaw(t, engine, audit.ModeBody, source, scope, nil)
	if flowErr == nil || flowErr.Code != CodeEvaluationFailed {
		t.Fatalf("expected evaluation failure, got %+v", flowErr)
	}
	combined := flowErr.Message
	for _, issue := range flowErr.Issues {
		combined += " " + issue.Message
	}
	if strings.Contains(combined, "SECRET") {
		t.Fatalf("error leaked guest data: %s", combined)
	}
}

func TestScopeCanCrossHostJSONBoundary(t *testing.T) {
	engine := testEngine(t, nil, 0, 0)
	scope := makeScope(map[string]any{
		"inputs": map[string]any{"customer": map[string]any{"tier": "vip"}},
	})
	value := mustValue(t, engine, audit.ModeExpression, `functions.jsonGet(scope, "inputs.customer.tier") === "vip" && Object.keys(scope).includes("functions") === false`, scope, []string{"jsonGet"})
	if value != true {
		t.Fatalf("expected scope to cross the host JSON boundary without functions, got %#v", value)
	}
}

func TestSerializationGetterRespectsDeadline(t *testing.T) {
	engine := testEngine(t, nil, 2*time.Second, 0)
	source := `(() => {
		const value = {};
		Object.defineProperty(value, "x", {
			enumerable: true,
			get() { while (true) {} }
		});
		return value;
	})()`
	_, flowErr := engine.Evaluate(context.Background(), Request{
		Source:  source,
		Mode:    audit.ModeExpression,
		Scope:   makeScope(nil),
		Timeout: 100 * time.Millisecond,
	})
	if flowErr == nil || flowErr.Code != CodeTimeout {
		t.Fatalf("expected serialization getter timeout, got %+v", flowErr)
	}
}
