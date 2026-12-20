package audit

import (
	"strings"
	"testing"

	"github.com/yd-uikit/workflow-script-runtime/internal/policy"
)

func permissiveOptions(requested ...string) Options {
	allowed := map[string]struct{}{}
	for _, name := range []string{
		"len", "contains", "startsWith", "endsWith", "lower", "upper",
		"trim", "number", "string", "bool", "jsonGet",
	} {
		allowed[name] = struct{}{}
	}
	return Options{
		AllowedFunctions:   allowed,
		RequestedFunctions: requested,
	}
}

func issueCodes(result Result) []string {
	codes := make([]string, 0, len(result.Issues))
	for _, issue := range result.Issues {
		codes = append(codes, issue.Code)
	}
	return codes
}

func containsCode(result Result, code string) bool {
	for _, issue := range result.Issues {
		if issue.Code == code {
			return true
		}
	}
	return false
}

func TestAuditAcceptsSupportedForms(t *testing.T) {
	tests := []struct {
		name      string
		source    string
		mode      Mode
		requested []string
	}{
		{
			name:   "expression",
			source: `iteration < 3 && output.score >= 0.8 && inputs.region === "cn"`,
			mode:   ModeExpression,
		},
		{
			name:   "arrow function",
			source: `(scope) => scope.inputs.items.some((item) => item.enabled)`,
			mode:   ModeExpression,
		},
		{
			name:      "host function dot access",
			source:    `functions.len(inputs.name) > 0`,
			mode:      ModeExpression,
			requested: []string{"len"},
		},
		{
			name:      "host function static bracket access",
			source:    `functions["len"](inputs.name) > 0`,
			mode:      ModeExpression,
			requested: []string{"len"},
		},
		{
			name:   "body with return",
			source: "const total = inputs.a + inputs.b;\nreturn total > 0;",
			mode:   ModeBody,
		},
		{
			name:   "safe constructor",
			source: `new Date(0).getUTCFullYear() === 1970`,
			mode:   ModeExpression,
		},
		{
			name:   "object literal expression",
			source: `({ ok: inputs.ready === true, count: 2 })`,
			mode:   ModeExpression,
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			result := Audit(test.source, test.mode, permissiveOptions(test.requested...))
			if !result.OK {
				t.Fatalf("expected audit success, got %+v", result.Issues)
			}
			if result.Nodes <= 0 {
				t.Fatalf("expected positive node count")
			}
			if len(result.Issues) != 0 {
				t.Fatalf("expected no issues, got %+v", result.Issues)
			}
		})
	}
}

func TestAuditRejectsForbiddenSyntax(t *testing.T) {
	tests := []struct {
		name   string
		source string
		mode   Mode
		code   string
	}{
		{name: "with", source: `with (inputs) { value }`, mode: ModeBody, code: CodeForbiddenSyntax},
		{name: "debugger", source: `debugger; return true;`, mode: ModeBody, code: CodeForbiddenSyntax},
		{name: "this", source: `this.value`, mode: ModeExpression, code: CodeForbiddenSyntax},
		{name: "new target", source: `function f(){ return new.target; } f()`, mode: ModeBody, code: CodeForbiddenSyntax},
		{name: "await", source: `(async () => { await 1; return true; })()`, mode: ModeExpression, code: CodeForbiddenSyntax},
		{name: "yield", source: `(function*(){ yield 1; })()`, mode: ModeExpression, code: CodeForbiddenSyntax},
		{name: "super", source: `class A extends Date { constructor(){ super(0); } } new A()`, mode: ModeBody, code: CodeForbiddenSyntax},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			result := Audit(test.source, test.mode, permissiveOptions())
			if result.OK {
				t.Fatalf("expected audit failure")
			}
			if !containsCode(result, test.code) {
				t.Fatalf("expected %s, got %v", test.code, issueCodes(result))
			}
		})
	}
}

func TestAuditRejectsForbiddenIdentifiers(t *testing.T) {
	identifiers := []string{
		"eval", "Function", "globalThis", "window", "document", "self", "top",
		"parent", "frames", "location", "navigator", "fetch", "XMLHttpRequest",
		"WebSocket", "Worker", "SharedWorker", "ServiceWorker", "importScripts",
		"postMessage", "process", "require", "module", "exports", "Deno", "Bun",
		"localStorage", "sessionStorage", "indexedDB", "caches", "crypto",
		"WebAssembly", "Atomics", "SharedArrayBuffer", "Proxy", "Reflect",
		"arguments",
	}
	for _, identifier := range identifiers {
		t.Run(identifier, func(t *testing.T) {
			source := identifier + `("x")`
			if identifier == "this" {
				source = "this"
			}
			result := Audit(source, ModeExpression, permissiveOptions())
			if result.OK {
				t.Fatalf("expected %s to be rejected", identifier)
			}
			if !containsCode(result, CodeForbiddenIdentifier) {
				t.Fatalf("expected forbidden identifier, got %v", issueCodes(result))
			}
		})
	}
}

func TestAuditRejectsForbiddenMembers(t *testing.T) {
	tests := []string{
		`inputs.constructor`,
		`inputs.__proto__`,
		`inputs.prototype`,
		`inputs.caller`,
		`inputs.callee`,
		`inputs.arguments`,
		`inputs["constructor"]`,
		`inputs["__proto__"]`,
		"inputs[`prototype`]",
		`({ constructor: 1 })`,
	}
	for _, source := range tests {
		t.Run(source, func(t *testing.T) {
			result := Audit(source, ModeExpression, permissiveOptions())
			if result.OK {
				t.Fatalf("expected member rejection")
			}
			if !containsCode(result, CodeForbiddenMember) {
				t.Fatalf("expected forbidden member, got %v", issueCodes(result))
			}
		})
	}
}

func TestAuditRejectsUnsafeNewExpressions(t *testing.T) {
	tests := []string{
		`new WeakRef({})`,
		`new Proxy({}, {})`,
		`new (Proxy)({}, {})`,
	}
	for _, source := range tests {
		t.Run(source, func(t *testing.T) {
			result := Audit(source, ModeExpression, permissiveOptions())
			if result.OK {
				t.Fatalf("expected new-expression rejection")
			}
			if !containsCode(result, CodeForbiddenNew) {
				t.Fatalf("expected forbidden new, got %v", issueCodes(result))
			}
		})
	}
}

func TestAuditEnforcesHostFunctionWhitelist(t *testing.T) {
	tests := []struct {
		name      string
		source    string
		requested []string
	}{
		{name: "unknown function", source: `functions.lookup(inputs.id)`, requested: []string{"len"}},
		{name: "not requested", source: `functions.len("x")`},
		{name: "dynamic access", source: `functions[inputs.name]("x")`, requested: []string{"len"}},
		{name: "direct object call", source: `functions(inputs)`, requested: []string{"len"}},
		{name: "bare host function call", source: `len(inputs.items) === 2`, requested: []string{"len"}},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			result := Audit(test.source, ModeExpression, permissiveOptions(test.requested...))
			if result.OK {
				t.Fatalf("expected function rejection")
			}
			if !containsCode(result, CodeForbiddenFunction) {
				t.Fatalf("expected forbidden function, got %v", issueCodes(result))
			}
		})
	}
}

func TestAuditRejectsRequestedFunctionOutsidePolicy(t *testing.T) {
	result := Audit(`true`, ModeExpression, Options{
		AllowedFunctions:   map[string]struct{}{},
		RequestedFunctions: []string{"len"},
	})
	if result.OK {
		t.Fatalf("expected requested function to be rejected")
	}
	if !containsCode(result, CodeForbiddenFunction) {
		t.Fatalf("expected forbidden function, got %v", issueCodes(result))
	}
}

func TestAuditLineAndColumnAreSourceRelative(t *testing.T) {
	source := "iteration > 0 &&\nfetch('x')"
	result := Audit(source, ModeExpression, permissiveOptions())
	if result.OK {
		t.Fatalf("expected audit failure")
	}
	var found bool
	for _, issue := range result.Issues {
		if issue.Code == CodeForbiddenIdentifier {
			found = true
			if issue.Line != 2 {
				t.Fatalf("expected line 2, got %+v", issue)
			}
			if issue.Column != 1 {
				t.Fatalf("expected column 1, got %+v", issue)
			}
		}
	}
	if !found {
		t.Fatalf("expected forbidden identifier, got %+v", result.Issues)
	}
}

func TestAuditDoesNotEchoSource(t *testing.T) {
	marker := "SUPER_SECRET_MARKER_42"
	result := Audit("fetch('"+marker+"')", ModeExpression, permissiveOptions())
	if result.OK {
		t.Fatalf("expected audit failure")
	}
	for _, issue := range result.Issues {
		if strings.Contains(issue.Message, marker) || strings.Contains(issue.Message, "fetch") {
			t.Fatalf("issue echoed source text: %+v", issue)
		}
	}
}

func TestAuditCaps(t *testing.T) {
	t.Run("source too long", func(t *testing.T) {
		result := Audit(strings.Repeat("a", policy.HardLimits.SourceChars+1), ModeExpression, permissiveOptions())
		if result.OK || !containsCode(result, CodeTooLong) {
			t.Fatalf("expected too-long result, got %+v", result)
		}
	})
	t.Run("node complexity", func(t *testing.T) {
		source := strings.Repeat("!", 5000) + "true"
		result := Audit(source, ModeExpression, permissiveOptions())
		if result.OK || !containsCode(result, CodeTooComplex) {
			t.Fatalf("expected complexity result, got %+v", result)
		}
	})
	t.Run("depth", func(t *testing.T) {
		source := strings.Repeat("[", 66) + "1" + strings.Repeat("]", 66)
		result := Audit(source, ModeExpression, permissiveOptions())
		if result.OK || !containsCode(result, CodeTooComplex) {
			t.Fatalf("expected depth result, got %+v", result)
		}
	})
	t.Run("parse error", func(t *testing.T) {
		result := Audit("if (", ModeBody, permissiveOptions())
		if result.OK || !containsCode(result, CodeParseError) {
			t.Fatalf("expected parse error, got %+v", result)
		}
	})
}

func TestAuditDoesNotCountDuplicateComplexityIssues(t *testing.T) {
	source := strings.Repeat("!", 5000) + "true"
	result := Audit(source, ModeExpression, permissiveOptions())
	count := 0
	for _, issue := range result.Issues {
		if issue.Code == CodeTooComplex {
			count++
		}
	}
	if count != 1 {
		t.Fatalf("expected one complexity issue, got %d (%+v)", count, result.Issues)
	}
}
