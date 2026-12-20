package eval

import (
	"bytes"
	"encoding/json"
	"errors"
	"math"
	"math/big"
	"reflect"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/dop251/goja"

	"github.com/yd-uikit/workflow-script-runtime/internal/policy"
)

const (
	maxRequestedFunctions = 32
	maxCallStackSize      = 1024
)

var (
	bigIntType  = reflect.TypeOf((*big.Int)(nil))
	promiseType = reflect.TypeOf((*goja.Promise)(nil))
)

// hostImplementation is a pure, synchronous, JSON-only host function.
// hostImplementation 是纯同步、仅 JSON 的宿主函数。
type hostImplementation func(args []any) (any, error)

var errHost = errors.New("host function rejected input")

var hostImplementations = map[string]hostImplementation{
	"len":        hostLen,
	"contains":   hostContains,
	"startsWith": hostStartsWith,
	"endsWith":   hostEndsWith,
	"lower":      hostLower,
	"upper":      hostUpper,
	"trim":       hostTrim,
	"number":     hostNumber,
	"string":     hostString,
	"bool":       hostBool,
	"jsonGet":    hostJSONGet,
}

// RegisteredFunctions returns the closed set of implemented host functions.
// RegisteredFunctions 返回已实现宿主函数的闭合集合。
func RegisteredFunctions() map[string]struct{} {
	names := make(map[string]struct{}, len(hostImplementations))
	for name := range hostImplementations {
		names[name] = struct{}{}
	}
	return names
}

type hostState struct {
	vm     *goja.Runtime
	limits policy.Limits
	state  *interruptState
	calls  int
}

func newHostFunction(state *hostState, impl hostImplementation) func(goja.FunctionCall) goja.Value {
	return func(call goja.FunctionCall) (result goja.Value) {
		defer func() {
			if recovered := recover(); recovered != nil {
				state.state.fail(CodeEvaluationFailed, MessageHostResultInvalid)
				result = goja.Undefined()
			}
		}()

		state.calls++
		if state.calls > state.limits.HostCalls {
			state.state.fail(CodeFunctionBudget, MessageFunctionBudget)
			return goja.Undefined()
		}

		args := make([]any, 0, len(call.Arguments))
		totalBytes := 0
		for _, argument := range call.Arguments {
			value, size, err := state.argument(argument)
			if err != nil {
				state.state.fail(CodeEvaluationFailed, MessageHostArgsInvalid)
				return goja.Undefined()
			}
			totalBytes += size
			if totalBytes > state.limits.HostArgBytes {
				state.state.fail(CodeEvaluationFailed, MessageHostArgsInvalid)
				return goja.Undefined()
			}
			args = append(args, value)
		}

		output, err := impl(args)
		if err != nil {
			state.state.fail(CodeEvaluationFailed, MessageHostResultInvalid)
			return goja.Undefined()
		}
		normalized, size, err := normalizeJSONValue(output)
		if err != nil || size > state.limits.HostResultBytes {
			state.state.fail(CodeEvaluationFailed, MessageHostResultInvalid)
			return goja.Undefined()
		}
		return state.vm.ToValue(normalized)
	}
}

func (h *hostState) argument(value goja.Value) (any, int, error) {
	if value == nil || goja.IsUndefined(value) || goja.IsNull(value) {
		return nil, 4, nil
	}
	if _, isSymbol := value.(*goja.Symbol); isSymbol {
		return nil, 0, errHost
	}
	if value.ExportType() == bigIntType || value.ExportType() == promiseType {
		return nil, 0, errHost
	}
	var exported any
	if exception := h.vm.Try(func() {
		exported = value.Export()
	}); exception != nil {
		return nil, 0, errHost
	}
	normalized, size, err := normalizeJSONValue(exported)
	if err != nil {
		return nil, 0, err
	}
	return normalized, size, nil
}

func normalizeJSONValue(value any) (any, int, error) {
	if !jsonCompatible(value, map[visit]struct{}{}) {
		return nil, 0, errHost
	}
	encoded, err := json.Marshal(value)
	if err != nil {
		return nil, 0, errHost
	}
	decoder := json.NewDecoder(bytes.NewReader(encoded))
	var normalized any
	if err := decoder.Decode(&normalized); err != nil {
		return nil, 0, errHost
	}
	return normalized, len(encoded), nil
}

type visit struct {
	kind reflect.Kind
	ptr  uintptr
}

func jsonCompatible(value any, seen map[visit]struct{}) bool {
	if value == nil {
		return true
	}
	if _, ok := value.(*big.Int); ok {
		return false
	}
	rv := reflect.ValueOf(value)
	switch rv.Kind() {
	case reflect.Bool, reflect.String:
		return true
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64:
		return true
	case reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64:
		return true
	case reflect.Float32, reflect.Float64:
		f := rv.Float()
		return !math.IsNaN(f) && !math.IsInf(f, 0)
	case reflect.Map:
		if rv.Type().Key().Kind() != reflect.String {
			return false
		}
		if rv.IsNil() {
			return true
		}
		key := visit{kind: reflect.Map, ptr: rv.Pointer()}
		if _, exists := seen[key]; exists {
			return false
		}
		seen[key] = struct{}{}
		defer delete(seen, key)
		iter := rv.MapRange()
		for iter.Next() {
			if !jsonCompatible(iter.Value().Interface(), seen) {
				return false
			}
		}
		return true
	case reflect.Slice, reflect.Array:
		if rv.Kind() == reflect.Slice && rv.IsNil() {
			return true
		}
		if rv.Kind() == reflect.Slice {
			key := visit{kind: reflect.Slice, ptr: rv.Pointer()}
			if _, exists := seen[key]; exists {
				return false
			}
			seen[key] = struct{}{}
			defer delete(seen, key)
		}
		for i := 0; i < rv.Len(); i++ {
			if !jsonCompatible(rv.Index(i).Interface(), seen) {
				return false
			}
		}
		return true
	default:
		// Functions, symbols, promises, structs, BigInt and other host values
		// are outside the JSON boundary.
		// 函数、符号、Promise、结构体、BigInt 与其他宿主值都不在 JSON 边界内。
		return false
	}
}

func hostLen(args []any) (any, error) {
	if len(args) != 1 {
		return nil, errHost
	}
	switch value := args[0].(type) {
	case nil:
		return float64(0), nil
	case string:
		return float64(utf8.RuneCountInString(value)), nil
	case []any:
		return float64(len(value)), nil
	case map[string]any:
		return float64(len(value)), nil
	default:
		return nil, errHost
	}
}

func hostContains(args []any) (any, error) {
	if len(args) != 2 {
		return nil, errHost
	}
	switch haystack := args[0].(type) {
	case string:
		needle, ok := args[1].(string)
		if !ok {
			return nil, errHost
		}
		return strings.Contains(haystack, needle), nil
	case []any:
		for _, candidate := range haystack {
			if reflect.DeepEqual(candidate, args[1]) {
				return true, nil
			}
		}
		return false, nil
	default:
		return nil, errHost
	}
}

func hostStartsWith(args []any) (any, error) {
	if len(args) != 2 {
		return nil, errHost
	}
	value, ok1 := args[0].(string)
	prefix, ok2 := args[1].(string)
	if !ok1 || !ok2 {
		return nil, errHost
	}
	return strings.HasPrefix(value, prefix), nil
}

func hostEndsWith(args []any) (any, error) {
	if len(args) != 2 {
		return nil, errHost
	}
	value, ok1 := args[0].(string)
	suffix, ok2 := args[1].(string)
	if !ok1 || !ok2 {
		return nil, errHost
	}
	return strings.HasSuffix(value, suffix), nil
}

func hostLower(args []any) (any, error) {
	if len(args) != 1 {
		return nil, errHost
	}
	value, ok := args[0].(string)
	if !ok {
		return nil, errHost
	}
	return strings.ToLower(value), nil
}

func hostUpper(args []any) (any, error) {
	if len(args) != 1 {
		return nil, errHost
	}
	value, ok := args[0].(string)
	if !ok {
		return nil, errHost
	}
	return strings.ToUpper(value), nil
}

func hostTrim(args []any) (any, error) {
	if len(args) != 1 {
		return nil, errHost
	}
	value, ok := args[0].(string)
	if !ok {
		return nil, errHost
	}
	return strings.TrimSpace(value), nil
}

func hostNumber(args []any) (any, error) {
	if len(args) != 1 {
		return nil, errHost
	}
	switch value := args[0].(type) {
	case nil:
		return float64(0), nil
	case float64:
		if math.IsNaN(value) || math.IsInf(value, 0) {
			return nil, errHost
		}
		return value, nil
	case string:
		parsed, err := strconv.ParseFloat(strings.TrimSpace(value), 64)
		if err != nil || math.IsNaN(parsed) || math.IsInf(parsed, 0) {
			return nil, errHost
		}
		return parsed, nil
	case bool:
		if value {
			return float64(1), nil
		}
		return float64(0), nil
	default:
		return nil, errHost
	}
}

func hostString(args []any) (any, error) {
	if len(args) != 1 {
		return nil, errHost
	}
	switch value := args[0].(type) {
	case nil:
		return "", nil
	case string:
		return value, nil
	case float64:
		if math.IsNaN(value) || math.IsInf(value, 0) {
			return nil, errHost
		}
		return strconv.FormatFloat(value, 'g', -1, 64), nil
	case bool:
		return strconv.FormatBool(value), nil
	default:
		encoded, err := json.Marshal(value)
		if err != nil {
			return nil, errHost
		}
		return string(encoded), nil
	}
}

func hostBool(args []any) (any, error) {
	if len(args) != 1 {
		return nil, errHost
	}
	switch value := args[0].(type) {
	case nil:
		return false, nil
	case bool:
		return value, nil
	case string:
		return value != "", nil
	case float64:
		return value != 0 && !math.IsNaN(value), nil
	case []any:
		return len(value) > 0, nil
	case map[string]any:
		return len(value) > 0, nil
	default:
		return nil, errHost
	}
}

func hostJSONGet(args []any) (any, error) {
	if len(args) != 2 {
		return nil, errHost
	}
	path, ok := args[1].(string)
	if !ok {
		return nil, errHost
	}
	value := args[0]
	if path == "" {
		return value, nil
	}
	for _, part := range strings.Split(path, ".") {
		if part == "" {
			return nil, errHost
		}
		if _, forbidden := forbiddenPathKeys[part]; forbidden {
			return nil, errHost
		}
	}
	for _, part := range strings.Split(path, ".") {
		switch current := value.(type) {
		case map[string]any:
			next, exists := current[part]
			if !exists {
				return nil, nil
			}
			value = next
		case []any:
			index, err := strconv.Atoi(part)
			if err != nil || index < 0 || index >= len(current) {
				return nil, nil
			}
			value = current[index]
		default:
			return nil, nil
		}
	}
	return value, nil
}

var forbiddenPathKeys = map[string]struct{}{
	"__proto__":   {},
	"constructor": {},
	"prototype":   {},
	"caller":      {},
	"callee":      {},
	"arguments":   {},
}
