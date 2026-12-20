// Package eval executes audited JavaScript in a fresh Goja runtime.
// 包 eval 在全新的 Goja 运行时中执行已审计的 JavaScript。
package eval

import (
	"fmt"

	"github.com/yd-uikit/workflow-script-runtime/internal/audit"
)

// Error codes returned by the evaluation API.
// 求值 API 返回的错误码。
const (
	CodeAuditFailed        = "flow.script_audit_failed"
	CodeEvaluationFailed   = "flow.script_evaluation_failed"
	CodeTimeout            = "flow.script_timeout"
	CodeMemoryLimit        = "flow.script_memory_limit"
	CodeFunctionBudget     = "flow.script_function_budget"
	CodeFunctionNotAllowed = "flow.script_function_not_allowed"
	CodeResultTooLarge     = "flow.script_result_too_large"
	CodeInvalidRequest     = "flow.script_invalid_request"
	CodeUnauthorized       = "flow.script_unauthorized"
	CodeBusy               = "flow.script_busy"
	CodeInternalError      = "flow.script_internal_error"
)

// Fixed, sanitized error messages. They never echo source or scope values.
// 固定且脱敏的错误消息，绝不回显源码或作用域值。
const (
	MessageAuditFailed        = "Script failed static audit."
	MessageEvaluationFailed   = "Script evaluation failed."
	MessageTimeout            = "Script execution timed out."
	MessageCancelled          = "Script execution was cancelled."
	MessageMemoryLimit        = "Script exceeded the memory or stack limit."
	MessageFunctionBudget     = "Host function call budget exceeded."
	MessageFunctionNotAllowed = "Host function is not allowed."
	MessageResultTooLarge     = "Script result is too large."
	MessageInvalidRequest     = "Script request is invalid."
	MessageScopeTooLarge      = "Script scope is too large."
	MessageScopeInvalid       = "Script scope is invalid."
	MessageUnauthorized       = "Unauthorized."
	MessageBusy               = "The script runtime is busy."
	MessageInternalError      = "Script runtime internal error."
	MessageHostArgsInvalid    = "Host function arguments are invalid."
	MessageHostResultInvalid  = "Host function result is invalid."
)

// Error is a sanitized flow error returned to the API.
// Error 是返回给 API 的脱敏流程错误。
type Error struct {
	Code    string        `json:"code"`
	Message string        `json:"message"`
	Issues  []audit.Issue `json:"issues,omitempty"`
}

// Error implements error for internal use.
// Error 为内部使用实现 error。
func (e *Error) Error() string {
	if e == nil {
		return ""
	}
	return fmt.Sprintf("%s: %s", e.Code, e.Message)
}

func flowError(code, message string, issues ...audit.Issue) *Error {
	return &Error{Code: code, Message: message, Issues: issues}
}
