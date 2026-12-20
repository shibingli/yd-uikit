package policy

import (
	"encoding/json"
	"os"
	"strings"
	"testing"
)

func seedBytes(t *testing.T, name string) []byte {
	t.Helper()
	data, err := os.ReadFile("../../seed/" + name)
	if err != nil {
		t.Fatalf("read seed %s: %v", name, err)
	}
	return data
}

func registeredSeedFunctions() map[string]struct{} {
	return map[string]struct{}{
		"len": {}, "contains": {}, "startsWith": {}, "endsWith": {},
		"lower": {}, "upper": {}, "trim": {}, "number": {}, "string": {},
		"bool": {}, "jsonGet": {},
	}
}

func loadSeed(t *testing.T, policyOverride, functionsOverride []byte, allowlist []string) (*Runtime, []string) {
	t.Helper()
	runtimePolicy, warnings, err := Load(
		seedBytes(t, "policy.json"),
		seedBytes(t, "functions.json"),
		policyOverride,
		functionsOverride,
		registeredSeedFunctions(),
		allowlist,
	)
	if err != nil {
		t.Fatalf("load seed policy: %v", err)
	}
	return runtimePolicy, warnings
}

func TestSeedPolicyLoads(t *testing.T) {
	runtimePolicy, warnings := loadSeed(t, nil, nil, nil)
	if len(warnings) != 0 {
		t.Fatalf("expected no warnings, got %v", warnings)
	}
	if runtimePolicy.Version != "2026-12-20.1" {
		t.Fatalf("unexpected version %q", runtimePolicy.Version)
	}
	if len(runtimePolicy.AllowedFunctions) != 11 {
		t.Fatalf("expected 11 enabled functions, got %d", len(runtimePolicy.AllowedFunctions))
	}
	if _, ok := runtimePolicy.AllowedFunctions["now"]; ok {
		t.Fatalf("disabled function now must not be effective")
	}
	if _, denied := runtimePolicy.DeniedGlobals["globalThis"]; !denied {
		t.Fatalf("globalThis must remain denied")
	}
	if runtimePolicy.Limits.SourceChars != HardLimits.SourceChars {
		t.Fatalf("unexpected source limit %d", runtimePolicy.Limits.SourceChars)
	}
}

func TestCLIAllowlistNarrowsFunctions(t *testing.T) {
	runtimePolicy, warnings := loadSeed(t, nil, nil, []string{"len", "jsonGet"})
	if len(warnings) != 0 {
		t.Fatalf("expected no warnings, got %v", warnings)
	}
	if len(runtimePolicy.AllowedFunctions) != 2 {
		t.Fatalf("expected 2 functions, got %v", runtimePolicy.AllowedFunctions)
	}
	if _, ok := runtimePolicy.AllowedFunctions["len"]; !ok {
		t.Fatalf("len should remain enabled")
	}
	if _, ok := runtimePolicy.AllowedFunctions["upper"]; ok {
		t.Fatalf("upper should be disabled by CLI allowlist")
	}
}

func TestDenyWinsOverAllow(t *testing.T) {
	override := []byte(`{"deniedFunctions":["len"],"allowedFunctions":["len"]}`)
	runtimePolicy, _ := loadSeed(t, override, nil, nil)
	if _, ok := runtimePolicy.AllowedFunctions["len"]; ok {
		t.Fatalf("deny must win over allow")
	}
}

func TestPolicyOverrideCanLowerButNotRaiseLimits(t *testing.T) {
	override := []byte(`{"limits":{"sourceChars":999999,"hostCalls":2,"resultBytes":128}}`)
	runtimePolicy, _ := loadSeed(t, override, nil, nil)
	if runtimePolicy.Limits.SourceChars != HardLimits.SourceChars {
		t.Fatalf("source cap must not be raised, got %d", runtimePolicy.Limits.SourceChars)
	}
	if runtimePolicy.Limits.HostCalls != 2 {
		t.Fatalf("host call cap should be lowered, got %d", runtimePolicy.Limits.HostCalls)
	}
	if runtimePolicy.Limits.ResultBytes != 128 {
		t.Fatalf("result cap should be lowered, got %d", runtimePolicy.Limits.ResultBytes)
	}
}

func TestUnknownSeedFunctionIsDisabledWithWarning(t *testing.T) {
	overridePolicy := []byte(`{"allowedFunctions":["mystery"]}`)
	overrideFunctions := []byte(`{"functions":[{"name":"mystery","enabled":true,"description":"unknown","risk":"n/a"}]}`)
	runtimePolicy, warnings := loadSeed(t, overridePolicy, overrideFunctions, nil)
	if _, ok := runtimePolicy.AllowedFunctions["mystery"]; ok {
		t.Fatalf("unregistered function must not be enabled")
	}
	found := false
	for _, warning := range warnings {
		if strings.Contains(warning, "mystery") && strings.Contains(warning, "not implemented") {
			found = true
		}
	}
	if !found {
		t.Fatalf("expected unregistered warning, got %v", warnings)
	}
}

func TestDisallowedOrUnsafeConfigurationFails(t *testing.T) {
	tests := []struct {
		name           string
		policyOverride []byte
		functionsOver  []byte
		allowlist      []string
	}{
		{name: "bad allowed name", policyOverride: []byte(`{"allowedFunctions":["bad-name"]}`)},
		{name: "unsafe new", policyOverride: []byte(`{"allowedNew":["Proxy"]}`)},
		{name: "bad cli name", allowlist: []string{"bad-name"}},
		{name: "invalid json", policyOverride: []byte(`{`)},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			_, _, err := Load(
				seedBytes(t, "policy.json"),
				seedBytes(t, "functions.json"),
				test.policyOverride,
				test.functionsOver,
				registeredSeedFunctions(),
				test.allowlist,
			)
			if err == nil {
				t.Fatalf("expected configuration error")
			}
		})
	}
}

func TestBaselineDenialsCannotBeRemoved(t *testing.T) {
	override := []byte(`{"deniedGlobals":[],"deniedFunctions":[]}`)
	runtimePolicy, _ := loadSeed(t, override, nil, nil)
	if _, ok := runtimePolicy.DeniedGlobals["eval"]; !ok {
		t.Fatalf("eval must stay denied")
	}
	if _, ok := runtimePolicy.DeniedFunctions["fetch"]; !ok {
		t.Fatalf("fetch host function name must stay denied")
	}
}

func TestSeedFunctionCatalogDocumentsEnabledAndDisabledFunctions(t *testing.T) {
	var catalog FunctionCatalog
	if err := json.Unmarshal(seedBytes(t, "functions.json"), &catalog); err != nil {
		t.Fatalf("decode function catalog: %v", err)
	}
	enabled := 0
	disabled := 0
	for _, descriptor := range catalog.Functions {
		if descriptor.Description == "" || descriptor.Risk == "" {
			t.Fatalf("function %q is missing documentation", descriptor.Name)
		}
		if descriptor.Enabled {
			enabled++
		} else {
			disabled++
		}
	}
	if enabled != 11 {
		t.Fatalf("expected 11 enabled host functions, got %d", enabled)
	}
	if disabled < 1 {
		t.Fatalf("expected at least one disabled example")
	}
}

func TestPolicyOverrideCanNarrowAllowedSets(t *testing.T) {
	override := []byte(`{"allowedFunctions":["len"],"allowedNew":["Date"]}`)
	runtimePolicy, _ := loadSeed(t, override, nil, nil)
	if len(runtimePolicy.AllowedFunctions) != 1 {
		t.Fatalf("expected allowed functions to be replaced, got %v", runtimePolicy.AllowedFunctions)
	}
	if _, ok := runtimePolicy.AllowedFunctions["len"]; !ok {
		t.Fatalf("len should remain allowed")
	}
	if _, ok := runtimePolicy.AllowedNew["Date"]; !ok {
		t.Fatalf("Date should remain an allowed constructor")
	}
	if _, ok := runtimePolicy.AllowedNew["RegExp"]; ok {
		t.Fatalf("allowedNew should be replaceable by the policy file")
	}
}
