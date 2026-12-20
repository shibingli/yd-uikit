package eval

import (
	"context"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/yd-uikit/workflow-script-runtime/internal/audit"
	"github.com/yd-uikit/workflow-script-runtime/internal/policy"
)

func benchmarkEngine(b *testing.B) *Engine {
	b.Helper()
	engine, err := NewEngine(Config{
		Policy:       testPolicyForBenchmark(b),
		MaxTimeout:   2 * time.Second,
		MaxMemoryMiB: 64,
	})
	if err != nil {
		b.Fatalf("new engine: %v", err)
	}
	return engine
}

func testPolicyForBenchmark(b *testing.B) *policy.Runtime {
	b.Helper()
	seedPolicy, err := os.ReadFile("../../seed/policy.json")
	if err != nil {
		b.Fatalf("read policy: %v", err)
	}
	seedFunctions, err := os.ReadFile("../../seed/functions.json")
	if err != nil {
		b.Fatalf("read functions: %v", err)
	}
	runtimePolicy, _, err := policy.Load(seedPolicy, seedFunctions, nil, nil, RegisteredFunctions(), nil)
	if err != nil {
		b.Fatalf("load policy: %v", err)
	}
	return runtimePolicy
}

func benchmarkEvaluate(b *testing.B, engine *Engine, source string, scope []byte, functions []string) {
	b.Helper()
	_, flowErr := engine.Evaluate(context.Background(), Request{
		Source:    source,
		Mode:      audit.ModeExpression,
		Scope:     scope,
		Functions: functions,
	})
	if flowErr != nil {
		b.Fatalf("evaluation failed: %+v", flowErr)
	}
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if _, flowErr := engine.Evaluate(context.Background(), Request{
			Source:    source,
			Mode:      audit.ModeExpression,
			Scope:     scope,
			Functions: functions,
		}); flowErr != nil {
			b.Fatalf("evaluation failed: %+v", flowErr)
		}
	}
}

func BenchmarkSimpleExpression(b *testing.B) {
	engine := benchmarkEngine(b)
	scope := makeScope(map[string]any{
		"iteration": 2,
		"output":    map[string]any{"score": 0.9},
		"inputs":    map[string]any{"retries": 0},
	})
	benchmarkEvaluate(b, engine, `iteration < 3 && inputs.retries === 0 && output.score >= 0.5`, scope, nil)
}

func BenchmarkArrowFunction(b *testing.B) {
	engine := benchmarkEngine(b)
	scope := makeScope(map[string]any{
		"inputs": map[string]any{"items": []any{map[string]any{"enabled": true}}},
	})
	benchmarkEvaluate(b, engine, `(scope) => scope.inputs.items.some((item) => item.enabled)`, scope, nil)
}

func BenchmarkHostFunction(b *testing.B) {
	engine := benchmarkEngine(b)
	scope := makeScope(map[string]any{"inputs": map[string]any{"name": "workflow"}})
	benchmarkEvaluate(b, engine, `functions.len(inputs.name) > 3 && functions.startsWith(inputs.name, "work")`, scope, []string{"len", "startsWith"})
}

func BenchmarkCompileCacheHit(b *testing.B) {
	engine := benchmarkEngine(b)
	scope := makeScope(nil)
	source := `inputs.amount > 10`
	benchmarkEvaluate(b, engine, source, scope, nil)
}

func BenchmarkCompileCacheMiss(b *testing.B) {
	engine := benchmarkEngine(b)
	scope := makeScope(nil)
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		source := fmt.Sprintf(`inputs.amount > %d`, i)
		if _, flowErr := engine.Evaluate(context.Background(), Request{
			Source: source,
			Mode:   audit.ModeExpression,
			Scope:  scope,
		}); flowErr != nil {
			b.Fatalf("evaluation failed: %+v", flowErr)
		}
	}
}
