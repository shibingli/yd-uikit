package eval

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	goruntime "runtime"
	"sort"
	"sync/atomic"
	"time"

	"github.com/dop251/goja"
	"github.com/dop251/goja/parser"

	"github.com/yd-uikit/workflow-script-runtime/internal/audit"
	"github.com/yd-uikit/workflow-script-runtime/internal/policy"
)

// Config configures an Engine.
// Config 配置引擎。
type Config struct {
	Policy       *policy.Runtime
	MaxTimeout   time.Duration
	MaxMemoryMiB int
}

// Request is one audited evaluation request.
// Request 是一次已审计的求值请求。
type Request struct {
	Source    string
	Mode      audit.Mode
	Scope     json.RawMessage
	Functions []string
	Timeout   time.Duration
	MemoryMiB int
}

// Engine evaluates scripts with a fresh runtime per request.
// Engine 为每个请求使用全新运行时执行脚本。
type Engine struct {
	policy       *policy.Runtime
	maxTimeout   time.Duration
	maxMemoryMiB int
	cache        *programCache
}

// NewEngine creates an immutable, concurrency-safe evaluation engine.
// NewEngine 创建不可变、并发安全的求值引擎。
func NewEngine(config Config) (*Engine, error) {
	if config.Policy == nil {
		return nil, fmt.Errorf("policy is required")
	}
	timeout := config.MaxTimeout
	if timeout <= 0 {
		timeout = time.Duration(config.Policy.Limits.TimeoutMS) * time.Millisecond
	}
	if timeout <= 0 {
		timeout = 500 * time.Millisecond
	}
	hardTimeout := time.Duration(policy.HardLimits.TimeoutMS) * time.Millisecond
	if timeout > hardTimeout {
		timeout = hardTimeout
	}
	memory := config.MaxMemoryMiB
	if memory <= 0 {
		memory = config.Policy.Limits.MemoryMiB
	}
	if memory <= 0 {
		memory = 16
	}
	if memory > policy.HardLimits.MemoryMiB {
		memory = policy.HardLimits.MemoryMiB
	}
	return &Engine{
		policy:       config.Policy,
		maxTimeout:   timeout,
		maxMemoryMiB: memory,
		cache:        newProgramCache(programCacheSize),
	}, nil
}

// CacheSize reports the number of compiled programs held by the LRU.
// CacheSize 返回 LRU 中缓存的编译程序数量。
func (e *Engine) CacheSize() int {
	return e.cache.len()
}

// Audit runs the static audit with the current policy.
// Audit 使用当前策略执行静态审计。
func (e *Engine) Audit(source string, mode audit.Mode, requested []string) audit.Result {
	return audit.Audit(source, mode, e.auditOptions(requested))
}

func (e *Engine) auditOptions(requested []string) audit.Options {
	return audit.Options{
		AllowedFunctions:   e.policy.AllowedFunctions,
		RequestedFunctions: requested,
		DeniedGlobals:      e.policy.DeniedGlobals,
		AllowedNew:         e.policy.AllowedNew,
		MaxSourceRunes:     e.policy.Limits.SourceChars,
		MaxNodes:           e.policy.Limits.ASTNodes,
		MaxDepth:           e.policy.Limits.ASTDepth,
	}
}

// Evaluate audits and runs a script. All evaluation failures are returned as
// sanitized flow errors; no guest exception text is exposed.
// Evaluate 审计并运行脚本。所有求值失败都以脱敏流程错误返回，不暴露 guest 异常文本。
func (e *Engine) Evaluate(ctx context.Context, request Request) (output json.RawMessage, flowErr *Error) {
	var interrupts *interruptState
	defer func() {
		if recovered := recover(); recovered != nil {
			if interrupts != nil {
				if reason := interrupts.reason.Load(); reason != nil {
					output = nil
					flowErr = flowError(reason.Code, reason.Message)
					return
				}
			}
			output = nil
			flowErr = flowError(CodeInternalError, MessageInternalError)
		}
	}()
	if ctx == nil {
		ctx = context.Background()
	}
	if request.Mode != audit.ModeExpression && request.Mode != audit.ModeBody {
		return nil, flowError(CodeInvalidRequest, MessageInvalidRequest)
	}
	if request.Timeout < 0 || request.MemoryMiB < 0 {
		return nil, flowError(CodeInvalidRequest, MessageInvalidRequest)
	}
	if len(request.Scope) == 0 {
		return nil, flowError(CodeInvalidRequest, MessageScopeInvalid)
	}
	if len(request.Scope) > e.policy.Limits.ScopeBytes {
		return nil, flowError(CodeInvalidRequest, MessageScopeTooLarge)
	}
	if err := validateScope(request.Scope); err != nil {
		return nil, flowError(CodeInvalidRequest, MessageScopeInvalid)
	}
	functions, functionErr := e.validateFunctions(request.Functions)
	if functionErr != nil {
		return nil, functionErr
	}

	auditResult := e.Audit(request.Source, request.Mode, functions)
	if !auditResult.OK {
		code := CodeAuditFailed
		message := MessageAuditFailed
		if hasFunctionIssue(auditResult.Issues) {
			code = CodeFunctionNotAllowed
			message = MessageFunctionNotAllowed
		}
		return nil, flowError(code, message, auditResult.Issues...)
	}

	program, err := e.compiledProgram(request.Mode, request.Source)
	if err != nil {
		return nil, flowError(CodeEvaluationFailed, MessageEvaluationFailed)
	}

	timeout := e.effectiveTimeout(request.Timeout)
	memoryMiB := e.effectiveMemory(request.MemoryMiB)

	vm := goja.New()
	vm.SetMaxCallStackSize(maxCallStackSize)
	vm.SetParserOptions(parser.WithDisableSourceMaps)
	interrupts = &interruptState{vm: vm}
	hostFunctions, err := e.buildFunctions(vm, interrupts, functions)
	if err != nil {
		return nil, flowError(CodeInternalError, MessageInternalError)
	}
	if err := installGlobals(vm, request.Scope, hostFunctions); err != nil {
		return nil, flowError(CodeInternalError, MessageInternalError)
	}
	hardenGlobals(vm, e.policy.DeniedGlobals)

	if ctx.Err() != nil {
		return nil, flowError(CodeTimeout, MessageCancelled)
	}

	stopGuards := startInterruptGuards(ctx, interrupts, timeout, memoryMiB)
	defer stopGuards()

	result, runErr := vm.RunProgram(program)
	if reason := interrupts.reason.Load(); reason != nil && (runErr != nil || reason.Code == CodeTimeout || reason.Code == CodeMemoryLimit) {
		return nil, flowError(reason.Code, reason.Message)
	}
	if runErr != nil {
		return nil, classifyRunError(runErr)
	}

	// Keep the deadline and memory watchdog active through Export/JSON
	// marshaling; object getters can execute guest code during serialization.
	// 在 Export/JSON 序列化期间继续保留截止时间与内存看门狗；对象 getter 可能在序列化时执行 guest 代码。
	serialized, serializeErr := serializeResult(vm, result, e.policy.Limits.ResultBytes)
	if reason := interrupts.reason.Load(); reason != nil {
		return nil, flowError(reason.Code, reason.Message)
	}
	if serializeErr != nil {
		return nil, serializeErr
	}
	return serialized, nil
}

func (e *Engine) effectiveTimeout(requested time.Duration) time.Duration {
	if requested <= 0 {
		return e.maxTimeout
	}
	if requested > e.maxTimeout {
		return e.maxTimeout
	}
	return requested
}

func (e *Engine) effectiveMemory(requested int) int {
	if requested <= 0 {
		return e.maxMemoryMiB
	}
	if requested > e.maxMemoryMiB {
		return e.maxMemoryMiB
	}
	return requested
}

func (e *Engine) validateFunctions(requested []string) ([]string, *Error) {
	if len(requested) > maxRequestedFunctions {
		return nil, flowError(CodeInvalidRequest, MessageInvalidRequest)
	}
	seen := make(map[string]struct{}, len(requested))
	functions := make([]string, 0, len(requested))
	for _, name := range requested {
		if !policy.ValidFunctionName(name) {
			return nil, flowError(CodeFunctionNotAllowed, MessageFunctionNotAllowed)
		}
		if _, denied := e.policy.DeniedFunctions[name]; denied {
			return nil, flowError(CodeFunctionNotAllowed, MessageFunctionNotAllowed)
		}
		if _, allowed := e.policy.AllowedFunctions[name]; !allowed {
			return nil, flowError(CodeFunctionNotAllowed, MessageFunctionNotAllowed)
		}
		if _, implemented := hostImplementations[name]; !implemented {
			return nil, flowError(CodeFunctionNotAllowed, MessageFunctionNotAllowed)
		}
		if _, exists := seen[name]; exists {
			continue
		}
		seen[name] = struct{}{}
		functions = append(functions, name)
	}
	sort.Strings(functions)
	return functions, nil
}

func hasFunctionIssue(issues []audit.Issue) bool {
	for _, issue := range issues {
		if issue.Code == audit.CodeForbiddenFunction {
			return true
		}
	}
	return false
}

func (e *Engine) compiledProgram(mode audit.Mode, source string) (*goja.Program, error) {
	key := cacheKeyFor(string(mode), source)
	if program, ok := e.cache.get(key); ok {
		return program, nil
	}
	program, err := compileProgram(mode, source)
	if err != nil {
		return nil, err
	}
	e.cache.put(key, program)
	return program, nil
}

func compileProgram(mode audit.Mode, source string) (*goja.Program, error) {
	wrapped := wrapForExecution(mode, source)
	parsed, err := parser.ParseFile(nil, "workflow-script.js", wrapped, 0, parser.WithDisableSourceMaps)
	if err != nil {
		return nil, err
	}
	return goja.CompileAST(parsed, false)
}

func wrapForExecution(mode audit.Mode, source string) string {
	if mode == audit.ModeBody {
		return "(function(scope){\n" + source + "\n})(scope)"
	}
	return "(function(scope){ const __v = (\n" + source + "\n); return typeof __v === 'function' ? __v(scope) : __v; })(scope)"
}

type interruptReason struct {
	Code    string
	Message string
}

type interruptState struct {
	vm     *goja.Runtime
	reason atomic.Pointer[interruptReason]
}

func (s *interruptState) fail(code, message string) {
	reason := &interruptReason{Code: code, Message: message}
	if s.reason.CompareAndSwap(nil, reason) {
		s.vm.Interrupt(reason)
	}
}

func (e *Engine) buildFunctions(vm *goja.Runtime, interrupts *interruptState, names []string) (*goja.Object, error) {
	object := vm.NewObject()
	if len(names) == 0 {
		return object, nil
	}
	state := &hostState{vm: vm, limits: e.policy.Limits, state: interrupts}
	for _, name := range names {
		implementation, ok := hostImplementations[name]
		if !ok {
			return nil, fmt.Errorf("host function is not implemented")
		}
		if err := object.Set(name, newHostFunction(state, implementation)); err != nil {
			return nil, err
		}
	}
	return object, nil
}

func installGlobals(vm *goja.Runtime, scope json.RawMessage, hostFunctions *goja.Object) error {
	if err := vm.Set("__flowScopeJSON", string(scope)); err != nil {
		return err
	}
	if err := vm.Set("__flowFunctions", hostFunctions); err != nil {
		return err
	}
	const setup = `
var scope = JSON.parse(__flowScopeJSON);
var functions = __flowFunctions;
Object.defineProperty(scope, "functions", {
  value: functions,
  writable: true,
  enumerable: false,
  configurable: true
});
var iteration = scope.iteration;
var output = scope.output;
var previousOutput = scope.previousOutput;
var inputs = scope.inputs;
var config = scope.config;
delete __flowScopeJSON;
delete __flowFunctions;
`
	if _, err := vm.RunString(setup); err != nil {
		return err
	}
	return nil
}

// runtimeOnlyDeniedGlobals close value-boundary gaps without changing the
// policy-facing identifier list. Symbol values are rejected by the JSON
// boundary, so removing their constructor prevents nested symbols from being
// flattened into strings by goja's Export.
// runtimeOnlyDeniedGlobals 在不改变策略标识符清单的前提下关闭值边界缺口。
// JSON 边界拒绝 Symbol；移除其构造器可避免 goja Export 把嵌套 Symbol 展平为字符串。
var runtimeOnlyDeniedGlobals = []string{"Symbol"}

func hardenGlobals(vm *goja.Runtime, extra map[string]struct{}) {
	global := vm.GlobalObject()
	names := make(map[string]struct{}, len(policy.BaselineDeniedGlobals)+len(extra)+len(runtimeOnlyDeniedGlobals))
	for _, name := range policy.BaselineDeniedGlobals {
		names[name] = struct{}{}
	}
	for _, name := range runtimeOnlyDeniedGlobals {
		names[name] = struct{}{}
	}
	for name := range extra {
		names[name] = struct{}{}
	}
	for name := range names {
		if err := global.Delete(name); err != nil {
			// A non-configurable binding is still overwritten with undefined
			// so guest code cannot obtain the original host value.
			// 对不可配置绑定也覆盖为 undefined，guest 代码无法取得原宿主值。
			_ = vm.Set(name, goja.Undefined())
		}
	}
}

func startInterruptGuards(ctx context.Context, interrupts *interruptState, timeout time.Duration, memoryMiB int) func() {
	if timeout <= 0 {
		timeout = 500 * time.Millisecond
	}
	timer := time.AfterFunc(timeout, func() {
		interrupts.fail(CodeTimeout, MessageTimeout)
	})
	stopContext := context.AfterFunc(ctx, func() {
		interrupts.fail(CodeTimeout, MessageCancelled)
	})
	watchdogDone := startMemoryWatchdog(interrupts, memoryMiB)
	return func() {
		timer.Stop()
		stopContext()
		close(watchdogDone)
	}
}

func startMemoryWatchdog(interrupts *interruptState, memoryMiB int) chan struct{} {
	done := make(chan struct{})
	if memoryMiB <= 0 {
		return done
	}
	var baseline runtimeMemStats
	readMemStats(&baseline)
	limit := uint64(memoryMiB) * 1024 * 1024
	go func() {
		ticker := time.NewTicker(10 * time.Millisecond)
		defer ticker.Stop()
		for {
			select {
			case <-done:
				return
			case <-ticker.C:
				var current runtimeMemStats
				readMemStats(&current)
				if current.HeapAlloc > baseline.HeapAlloc+limit {
					interrupts.fail(CodeMemoryLimit, MessageMemoryLimit)
					return
				}
			}
		}
	}()
	return done
}

// runtimeMemStats isolates the process-wide nature of the memory watchdog for
// documentation and testing.
// runtimeMemStats 隔离内存看门狗进程级特性，便于文档与测试。
type runtimeMemStats struct {
	HeapAlloc uint64
}

func readMemStats(stats *runtimeMemStats) {
	var memStats goruntime.MemStats
	goruntime.ReadMemStats(&memStats)
	stats.HeapAlloc = memStats.HeapAlloc
}

func classifyRunError(err error) *Error {
	if err == nil {
		return nil
	}
	var interrupted *goja.InterruptedError
	if errors.As(err, &interrupted) {
		if reason, ok := interrupted.Value().(*interruptReason); ok {
			return flowError(reason.Code, reason.Message)
		}
		return flowError(CodeEvaluationFailed, MessageEvaluationFailed)
	}
	var stack *goja.StackOverflowError
	if errors.As(err, &stack) {
		return flowError(CodeMemoryLimit, MessageMemoryLimit)
	}
	return flowError(CodeEvaluationFailed, MessageEvaluationFailed)
}

func serializeResult(vm *goja.Runtime, value goja.Value, maxBytes int) (json.RawMessage, *Error) {
	if value == nil || goja.IsUndefined(value) || goja.IsNull(value) {
		return json.RawMessage("null"), nil
	}
	if _, isSymbol := value.(*goja.Symbol); isSymbol {
		return nil, flowError(CodeEvaluationFailed, MessageEvaluationFailed)
	}
	exportType := value.ExportType()
	if exportType == bigIntType || exportType == promiseType {
		return nil, flowError(CodeEvaluationFailed, MessageEvaluationFailed)
	}
	var exported any
	if exception := vm.Try(func() {
		exported = value.Export()
	}); exception != nil {
		return nil, flowError(CodeEvaluationFailed, MessageEvaluationFailed)
	}
	if !jsonCompatible(exported, map[visit]struct{}{}) {
		return nil, flowError(CodeEvaluationFailed, MessageEvaluationFailed)
	}
	encoded, err := json.Marshal(exported)
	if err != nil {
		return nil, flowError(CodeEvaluationFailed, MessageEvaluationFailed)
	}
	if len(encoded) > maxBytes {
		return nil, flowError(CodeResultTooLarge, MessageResultTooLarge)
	}
	if !json.Valid(encoded) {
		return nil, flowError(CodeEvaluationFailed, MessageEvaluationFailed)
	}
	return json.RawMessage(encoded), nil
}

func validateScope(raw json.RawMessage) error {
	if len(raw) == 0 {
		return fmt.Errorf("scope is empty")
	}
	var fields map[string]json.RawMessage
	decoder := json.NewDecoder(bytes.NewReader(raw))
	if err := decoder.Decode(&fields); err != nil {
		return err
	}
	if fields == nil {
		return fmt.Errorf("scope must be an object")
	}
	if err := ensureJSONEOF(decoder); err != nil {
		return err
	}
	if iteration, exists := fields["iteration"]; exists {
		var value any
		numberDecoder := json.NewDecoder(bytes.NewReader(iteration))
		numberDecoder.UseNumber()
		if err := numberDecoder.Decode(&value); err != nil {
			return err
		}
		number, ok := value.(json.Number)
		if !ok {
			return fmt.Errorf("iteration must be a number")
		}
		parsed, err := number.Float64()
		if err != nil || math.IsNaN(parsed) || math.IsInf(parsed, 0) {
			return fmt.Errorf("iteration must be finite")
		}
	}
	for _, name := range []string{"inputs", "config"} {
		value, exists := fields[name]
		if !exists {
			continue
		}
		var object map[string]json.RawMessage
		objectDecoder := json.NewDecoder(bytes.NewReader(value))
		if err := objectDecoder.Decode(&object); err != nil || object == nil {
			return fmt.Errorf("%s must be an object", name)
		}
	}
	return nil
}

func ensureJSONEOF(decoder *json.Decoder) error {
	var extra any
	if err := decoder.Decode(&extra); err == nil {
		return fmt.Errorf("unexpected trailing JSON")
	} else if !errors.Is(err, io.EOF) {
		return err
	}
	return nil
}
