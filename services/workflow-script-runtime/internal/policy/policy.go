// Package policy resolves seed, file and CLI policy into a runtime policy snapshot.
// 包 policy 将种子、文件与命令行策略合并为运行时策略快照。
package policy

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"regexp"
	"sort"
	"strings"
)

const DefaultVersion = "2026-12-20.1"

// Limits are the resource ceilings enforced by the engine.
// 限额是引擎强制执行的资源上限。
type Limits struct {
	SourceChars     int `json:"sourceChars"`
	ASTNodes        int `json:"astNodes"`
	ASTDepth        int `json:"astDepth"`
	TimeoutMS       int `json:"timeoutMs"`
	MemoryMiB       int `json:"memoryMiB"`
	ScopeBytes      int `json:"scopeBytes"`
	ResultBytes     int `json:"resultBytes"`
	HostCalls       int `json:"hostCalls"`
	HostArgBytes    int `json:"hostArgBytes"`
	HostResultBytes int `json:"hostResultBytes"`
}

// HardLimits are absolute ceilings that configuration may lower but never raise.
// HardLimits 是配置只能调低、不能提高的绝对上限。
var HardLimits = Limits{
	SourceChars:     10_000,
	ASTNodes:        5_000,
	ASTDepth:        64,
	TimeoutMS:       5_000,
	MemoryMiB:       64,
	ScopeBytes:      1 << 20,
	ResultBytes:     1 << 20,
	HostCalls:       1_000,
	HostArgBytes:    64 << 10,
	HostResultBytes: 1 << 20,
}

// DefaultLimits are used when a policy file does not specify a value.
// 策略文件未指定时使用默认限额。
func DefaultLimits() Limits {
	return Limits{
		SourceChars:     10_000,
		ASTNodes:        5_000,
		ASTDepth:        64,
		TimeoutMS:       500,
		MemoryMiB:       16,
		ScopeBytes:      1 << 20,
		ResultBytes:     1 << 20,
		HostCalls:       1_000,
		HostArgBytes:    64 << 10,
		HostResultBytes: 1 << 20,
	}
}

type limitsPatch struct {
	SourceChars     *int `json:"sourceChars"`
	ASTNodes        *int `json:"astNodes"`
	ASTDepth        *int `json:"astDepth"`
	TimeoutMS       *int `json:"timeoutMs"`
	MemoryMiB       *int `json:"memoryMiB"`
	ScopeBytes      *int `json:"scopeBytes"`
	ResultBytes     *int `json:"resultBytes"`
	HostCalls       *int `json:"hostCalls"`
	HostArgBytes    *int `json:"hostArgBytes"`
	HostResultBytes *int `json:"hostResultBytes"`
}

// PolicyFile is the JSON shape accepted by seed/policy.json and overrides.
// PolicyFile 是 seed/policy.json 与覆盖文件接受的 JSON 形状。
type PolicyFile struct {
	Version          string      `json:"version"`
	AllowedFunctions []string    `json:"allowedFunctions"`
	DeniedFunctions  []string    `json:"deniedFunctions"`
	DeniedGlobals    []string    `json:"deniedGlobals"`
	AllowedNew       []string    `json:"allowedNew"`
	Limits           limitsPatch `json:"limits"`
}

// FunctionDescriptor documents one host function and whether it is enabled.
// FunctionDescriptor 描述一个宿主函数及其是否启用。
type FunctionDescriptor struct {
	Name        string `json:"name"`
	Enabled     bool   `json:"enabled"`
	Description string `json:"description"`
	Risk        string `json:"risk"`
}

// FunctionCatalog is the JSON shape accepted by seed/functions.json.
// FunctionCatalog 是 seed/functions.json 接受的 JSON 形状。
type FunctionCatalog struct {
	Version   string               `json:"version"`
	Functions []FunctionDescriptor `json:"functions"`
}

// Runtime is an immutable merged policy snapshot.
// Runtime 是合并后的不可变策略快照。
type Runtime struct {
	Version          string
	Limits           Limits
	AllowedFunctions map[string]struct{}
	DeniedFunctions  map[string]struct{}
	DeniedGlobals    map[string]struct{}
	AllowedNew       map[string]struct{}
	Descriptors      map[string]FunctionDescriptor
}

// BaselineDeniedGlobals can never be removed by a policy override.
// BaselineDeniedGlobals 不能被策略覆盖移除。
var BaselineDeniedGlobals = []string{
	"eval", "Function", "globalThis", "window", "document", "self", "top",
	"parent", "frames", "location", "navigator", "fetch", "XMLHttpRequest",
	"WebSocket", "Worker", "SharedWorker", "ServiceWorker", "importScripts",
	"postMessage", "process", "require", "module", "exports", "Deno", "Bun",
	"localStorage", "sessionStorage", "indexedDB", "caches", "crypto",
	"WebAssembly", "Atomics", "SharedArrayBuffer", "Proxy", "Reflect",
	"arguments", "global",
}

// BaselineDeniedFunctions can never be removed by a policy override.
// BaselineDeniedFunctions 不能被策略覆盖移除。
var BaselineDeniedFunctions = []string{
	"eval", "exec", "system", "open", "readFile", "fetch", "http", "net", "os",
}

// SafeNewConstructors is the closed set of constructors accepted after `new`.
// SafeNewConstructors 是 `new` 之后允许使用的闭合构造器集合。
var SafeNewConstructors = []string{
	"Date", "RegExp", "Map", "Set", "WeakMap", "WeakSet", "Array", "Object",
	"Error", "TypeError", "RangeError", "Number", "String", "Boolean",
}

var (
	functionNamePattern = regexp.MustCompile(`^[A-Za-z_$][A-Za-z0-9_$]*$`)
	safeNew             = toSet(SafeNewConstructors)
)

// ValidFunctionName reports whether a host function name is a safe identifier.
// ValidFunctionName 判断宿主函数名是否为安全标识符。
func ValidFunctionName(name string) bool {
	return functionNamePattern.MatchString(name)
}

// Load merges seed policy, optional file overrides and an optional CLI allowlist.
// The deny lists and baseline denials always win. Only registered, enabled
// functions can become callable.
// Load 合并种子策略、可选文件覆盖与可选命令行白名单。拒绝列表与基线拒绝始终优先，
// 只有已注册且启用的函数才会变为可调用。
func Load(
	seedPolicyJSON, seedFunctionsJSON []byte,
	overridePolicyJSON, overrideFunctionsJSON []byte,
	registered map[string]struct{},
	cliAllowlist []string,
) (*Runtime, []string, error) {
	if len(seedPolicyJSON) == 0 {
		return nil, nil, fmt.Errorf("seed policy is empty")
	}
	if len(seedFunctionsJSON) == 0 {
		return nil, nil, fmt.Errorf("seed function catalog is empty")
	}

	seedPolicy, err := parsePolicy(seedPolicyJSON)
	if err != nil {
		return nil, nil, fmt.Errorf("parse seed policy: %w", err)
	}
	seedCatalog, err := parseCatalog(seedFunctionsJSON)
	if err != nil {
		return nil, nil, fmt.Errorf("parse seed function catalog: %w", err)
	}

	overridePolicy := PolicyFile{}
	if len(overridePolicyJSON) > 0 {
		overridePolicy, err = parsePolicy(overridePolicyJSON)
		if err != nil {
			return nil, nil, fmt.Errorf("parse policy override: %w", err)
		}
	}
	overrideCatalog := FunctionCatalog{}
	if len(overrideFunctionsJSON) > 0 {
		overrideCatalog, err = parseCatalog(overrideFunctionsJSON)
		if err != nil {
			return nil, nil, fmt.Errorf("parse function catalog override: %w", err)
		}
	}

	version := seedPolicy.Version
	if overridePolicy.Version != "" {
		version = overridePolicy.Version
	}
	if version == "" {
		version = DefaultVersion
	}

	limits := DefaultLimits()
	if err := applyLimits(&limits, seedPolicy.Limits); err != nil {
		return nil, nil, fmt.Errorf("seed limits: %w", err)
	}
	if err := applyLimits(&limits, overridePolicy.Limits); err != nil {
		return nil, nil, fmt.Errorf("override limits: %w", err)
	}

	allowedNewList := seedPolicy.AllowedNew
	if overridePolicy.AllowedNew != nil {
		allowedNewList = overridePolicy.AllowedNew
	}
	allowedNew := map[string]struct{}{}
	for name := range toSet(allowedNewList) {
		if _, ok := safeNew[name]; !ok {
			return nil, nil, fmt.Errorf("constructor %q is not in the safe new-expression set", name)
		}
		allowedNew[name] = struct{}{}
	}

	deniedGlobals := unionSets(BaselineDeniedGlobals, seedPolicy.DeniedGlobals, overridePolicy.DeniedGlobals)
	deniedFunctions := unionSets(BaselineDeniedFunctions, seedPolicy.DeniedFunctions, overridePolicy.DeniedFunctions)
	for name := range deniedFunctions {
		if !ValidFunctionName(name) {
			return nil, nil, fmt.Errorf("invalid denied function name %q", name)
		}
	}

	descriptors := map[string]FunctionDescriptor{}
	for _, descriptor := range seedCatalog.Functions {
		if !ValidFunctionName(descriptor.Name) {
			return nil, nil, fmt.Errorf("invalid seed function name %q", descriptor.Name)
		}
		if _, exists := descriptors[descriptor.Name]; exists {
			return nil, nil, fmt.Errorf("duplicate seed function %q", descriptor.Name)
		}
		descriptors[descriptor.Name] = descriptor
	}
	overrideNames := map[string]struct{}{}
	for _, descriptor := range overrideCatalog.Functions {
		if !ValidFunctionName(descriptor.Name) {
			return nil, nil, fmt.Errorf("invalid override function name %q", descriptor.Name)
		}
		if _, exists := overrideNames[descriptor.Name]; exists {
			return nil, nil, fmt.Errorf("duplicate override function %q", descriptor.Name)
		}
		overrideNames[descriptor.Name] = struct{}{}
		descriptors[descriptor.Name] = descriptor
	}

	allowedList := seedPolicy.AllowedFunctions
	if overridePolicy.AllowedFunctions != nil {
		allowedList = overridePolicy.AllowedFunctions
	}
	allowedNames := toSet(allowedList)
	effective := map[string]struct{}{}
	warnings := make([]string, 0)
	sortedAllowed := sortedKeys(allowedNames)
	for _, name := range sortedAllowed {
		if !ValidFunctionName(name) {
			return nil, nil, fmt.Errorf("invalid allowed function name %q", name)
		}
		if _, denied := deniedFunctions[name]; denied {
			continue
		}
		descriptor, exists := descriptors[name]
		if !exists {
			warnings = append(warnings, fmt.Sprintf("function %q has no descriptor and stays disabled", name))
			continue
		}
		if !descriptor.Enabled {
			warnings = append(warnings, fmt.Sprintf("function %q is disabled by the function catalog", name))
			continue
		}
		if _, ok := registered[name]; !ok {
			warnings = append(warnings, fmt.Sprintf("function %q is not implemented and stays disabled", name))
			continue
		}
		effective[name] = struct{}{}
	}

	for name, descriptor := range descriptors {
		if !descriptor.Enabled {
			continue
		}
		if _, ok := registered[name]; !ok {
			warnings = append(warnings, fmt.Sprintf("function %q is not implemented and stays disabled", name))
		}
	}

	if cliAllowlist != nil {
		cliSet := map[string]struct{}{}
		for _, name := range cliAllowlist {
			name = strings.TrimSpace(name)
			if name == "" {
				continue
			}
			if !ValidFunctionName(name) {
				return nil, nil, fmt.Errorf("invalid command-line function name %q", name)
			}
			if _, ok := effective[name]; !ok {
				warnings = append(warnings, fmt.Sprintf("function %q is not enabled by policy and stays disabled", name))
				continue
			}
			cliSet[name] = struct{}{}
		}
		for name := range effective {
			if _, ok := cliSet[name]; !ok {
				delete(effective, name)
			}
		}
	}

	// Deduplicate warnings while keeping deterministic output.
	// 去重警告并保持稳定输出顺序。
	sort.Strings(warnings)
	warnings = dedupeStrings(warnings)

	return &Runtime{
		Version:          version,
		Limits:           limits,
		AllowedFunctions: effective,
		DeniedFunctions:  deniedFunctions,
		DeniedGlobals:    deniedGlobals,
		AllowedNew:       allowedNew,
		Descriptors:      descriptors,
	}, warnings, nil
}

func parsePolicy(data []byte) (PolicyFile, error) {
	var file PolicyFile
	dec := json.NewDecoder(bytes.NewReader(data))
	if err := dec.Decode(&file); err != nil {
		return PolicyFile{}, err
	}
	if err := ensureEOF(dec); err != nil {
		return PolicyFile{}, err
	}
	return file, nil
}

func parseCatalog(data []byte) (FunctionCatalog, error) {
	var file FunctionCatalog
	dec := json.NewDecoder(bytes.NewReader(data))
	if err := dec.Decode(&file); err != nil {
		return FunctionCatalog{}, err
	}
	if err := ensureEOF(dec); err != nil {
		return FunctionCatalog{}, err
	}
	return file, nil
}

func ensureEOF(dec *json.Decoder) error {
	var extra any
	if err := dec.Decode(&extra); err == nil {
		return fmt.Errorf("unexpected trailing JSON value")
	} else if !errors.Is(err, io.EOF) {
		return err
	}
	return nil
}

func applyLimits(limits *Limits, patch limitsPatch) error {
	type field struct {
		name string
		ptr  *int
		dst  *int
		hard int
	}
	fields := []field{
		{"sourceChars", patch.SourceChars, &limits.SourceChars, HardLimits.SourceChars},
		{"astNodes", patch.ASTNodes, &limits.ASTNodes, HardLimits.ASTNodes},
		{"astDepth", patch.ASTDepth, &limits.ASTDepth, HardLimits.ASTDepth},
		{"timeoutMs", patch.TimeoutMS, &limits.TimeoutMS, HardLimits.TimeoutMS},
		{"memoryMiB", patch.MemoryMiB, &limits.MemoryMiB, HardLimits.MemoryMiB},
		{"scopeBytes", patch.ScopeBytes, &limits.ScopeBytes, HardLimits.ScopeBytes},
		{"resultBytes", patch.ResultBytes, &limits.ResultBytes, HardLimits.ResultBytes},
		{"hostCalls", patch.HostCalls, &limits.HostCalls, HardLimits.HostCalls},
		{"hostArgBytes", patch.HostArgBytes, &limits.HostArgBytes, HardLimits.HostArgBytes},
		{"hostResultBytes", patch.HostResultBytes, &limits.HostResultBytes, HardLimits.HostResultBytes},
	}
	for _, f := range fields {
		if f.ptr == nil {
			continue
		}
		if *f.ptr <= 0 {
			return fmt.Errorf("%s must be positive", f.name)
		}
		value := *f.ptr
		if value > f.hard {
			value = f.hard
		}
		*f.dst = value
	}
	return nil
}

func toSet(values []string) map[string]struct{} {
	set := make(map[string]struct{}, len(values))
	for _, value := range values {
		set[value] = struct{}{}
	}
	return set
}

func unionSets(groups ...[]string) map[string]struct{} {
	set := map[string]struct{}{}
	for _, values := range groups {
		for _, value := range values {
			set[value] = struct{}{}
		}
	}
	return set
}

func sortedKeys(set map[string]struct{}) []string {
	keys := make([]string, 0, len(set))
	for key := range set {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	return keys
}

func dedupeStrings(values []string) []string {
	if len(values) == 0 {
		return values
	}
	out := values[:1]
	for _, value := range values[1:] {
		if value != out[len(out)-1] {
			out = append(out, value)
		}
	}
	return out
}
