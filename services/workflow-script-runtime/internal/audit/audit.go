// Package audit performs a fail-closed static audit of tenant JavaScript.
// Static auditing is defense-in-depth; the Goja runtime and its limits remain
// the isolation boundary.
// 包 audit 对租户 JavaScript 执行失败关闭的静态审计。静态审计是纵深防御，
// Goja 运行时及其限额仍是隔离边界。
package audit

import (
	"errors"
	"fmt"
	"reflect"
	"strings"
	"unicode/utf8"

	"github.com/dop251/goja/ast"
	"github.com/dop251/goja/file"
	"github.com/dop251/goja/parser"

	"github.com/yd-uikit/workflow-script-runtime/internal/policy"
)

// Mode selects how source is wrapped for parsing and execution.
// Mode 选择源码解析与执行的包装方式。
type Mode string

const (
	ModeExpression Mode = "expression"
	ModeBody       Mode = "body"
)

// Issue is one sanitized audit finding. It never contains source text.
// Issue 是一条脱敏审计问题，绝不包含源码文本。
type Issue struct {
	Code    string `json:"code"`
	Message string `json:"message"`
	Line    int    `json:"line,omitempty"`
	Column  int    `json:"column,omitempty"`
}

// Result is the response shape for an audit.
// Result 是审计响应形状。
type Result struct {
	OK     bool    `json:"ok"`
	Issues []Issue `json:"issues"`
	Nodes  int     `json:"nodes"`
}

// Options configures an audit. Zero limits fall back to policy defaults.
// Options 配置审计；零值限额回退到策略默认值。
type Options struct {
	AllowedFunctions   map[string]struct{}
	RequestedFunctions []string
	DeniedGlobals      map[string]struct{}
	AllowedNew         map[string]struct{}
	MaxSourceRunes     int
	MaxNodes           int
	MaxDepth           int
}

const (
	CodeTooLong             = "script_too_long"
	CodeTooComplex          = "script_too_complex"
	CodeParseError          = "script_parse_error"
	CodeForbiddenSyntax     = "script_forbidden_syntax"
	CodeForbiddenIdentifier = "script_forbidden_identifier"
	CodeForbiddenMember     = "script_forbidden_member"
	CodeForbiddenNew        = "script_forbidden_new"
	CodeForbiddenFunction   = "script_forbidden_function"
)

var forbiddenMembers = map[string]struct{}{
	"__proto__":   {},
	"constructor": {},
	"prototype":   {},
	"caller":      {},
	"callee":      {},
	"arguments":   {},
}

// Audit parses and inspects source without executing it.
// Audit 解析并检查源码，但不执行源码。
func Audit(source string, mode Mode, opts Options) Result {
	if mode != ModeExpression && mode != ModeBody {
		return Result{
			Issues: []Issue{{
				Code:    CodeParseError,
				Message: "Script mode is not supported.",
			}},
		}
	}

	maxSource := opts.MaxSourceRunes
	if maxSource <= 0 {
		maxSource = policy.DefaultLimits().SourceChars
	}
	if utf8.RuneCountInString(source) > maxSource {
		return Result{
			Issues: []Issue{{
				Code:    CodeTooLong,
				Message: fmt.Sprintf("Script exceeds the %d character limit.", maxSource),
			}},
		}
	}

	wrapped, lineOffset := wrap(mode, source)
	program, err := parser.ParseFile(nil, "workflow-script.js", wrapped, 0, parser.WithDisableSourceMaps)
	if err != nil {
		return Result{
			Issues: []Issue{parseIssue(err, source, lineOffset)},
		}
	}

	a := &auditor{
		file:          program.File,
		lineOffset:    lineOffset,
		sourceLines:   strings.Count(source, "\n") + 1,
		maxNodes:      opts.MaxNodes,
		maxDepth:      opts.MaxDepth,
		allowedFuncs:  allowedFunctions(opts.RequestedFunctions, opts.AllowedFunctions),
		allowedNew:    allowedNew(opts.AllowedNew),
		forbiddenIDs:  forbiddenIdentifiers(opts.DeniedGlobals),
		forbiddenSeen: map[string]struct{}{},
		reported:      map[string]struct{}{},
	}
	if a.maxNodes <= 0 {
		a.maxNodes = policy.DefaultLimits().ASTNodes
	}
	if a.maxDepth <= 0 {
		a.maxDepth = policy.DefaultLimits().ASTDepth
	}
	for _, name := range opts.RequestedFunctions {
		if !policy.ValidFunctionName(name) {
			a.add(CodeForbiddenFunction, "This host function is not allowed.", nil, nil)
			continue
		}
		if _, ok := a.allowedFuncs[name]; !ok {
			a.add(CodeForbiddenFunction, "This host function is not allowed.", nil, nil)
		}
	}
	a.visit(program, 1)
	issues := a.issues
	if issues == nil {
		issues = []Issue{}
	}
	return Result{OK: len(issues) == 0, Issues: issues, Nodes: a.nodes}
}

func wrap(mode Mode, source string) (string, int) {
	if mode == ModeBody {
		// The newline keeps source line numbers and columns stable.
		// 换行可保持源码行号与列号稳定。
		return "(function(scope){\n" + source + "\n})", 1
	}
	return "(\n" + source + "\n)", 1
}

func parseIssue(err error, source string, lineOffset int) Issue {
	line, column := 1, 1
	var parseErr *parser.Error
	var list parser.ErrorList
	switch {
	case errors.As(err, &parseErr) && parseErr != nil:
		if parseErr.File != nil {
			pos := parseErr.File.Position(parseErr.Offset)
			line, column = pos.Line, pos.Column
		}
	case errors.As(err, &list) && len(list) > 0 && list[0].File != nil:
		pos := list[0].File.Position(list[0].Offset)
		line, column = pos.Line, pos.Column
	}
	line -= lineOffset
	lineCount := strings.Count(source, "\n") + 1
	if line < 1 {
		line = 1
	}
	if line > lineCount {
		line = lineCount
	}
	if column < 1 {
		column = 1
	}
	return Issue{
		Code:    CodeParseError,
		Message: "Script could not be parsed.",
		Line:    line,
		Column:  column,
	}
}

type auditor struct {
	file          *file.File
	lineOffset    int
	sourceLines   int
	maxNodes      int
	maxDepth      int
	nodes         int
	issues        []Issue
	allowedFuncs  map[string]struct{}
	allowedNew    map[string]struct{}
	forbiddenIDs  map[string]struct{}
	forbiddenSeen map[string]struct{}
	reported      map[string]struct{}
}

func allowedFunctions(requested []string, policyAllowed map[string]struct{}) map[string]struct{} {
	allowed := map[string]struct{}{}
	for _, name := range requested {
		if _, ok := policyAllowed[name]; ok && policy.ValidFunctionName(name) {
			allowed[name] = struct{}{}
		}
	}
	return allowed
}

func allowedNew(policyAllowed map[string]struct{}) map[string]struct{} {
	base := map[string]struct{}{}
	for _, name := range policy.SafeNewConstructors {
		base[name] = struct{}{}
	}
	if policyAllowed == nil {
		return base
	}
	allowed := map[string]struct{}{}
	for name := range policyAllowed {
		if _, ok := base[name]; ok {
			allowed[name] = struct{}{}
		}
	}
	return allowed
}

func forbiddenIdentifiers(extra map[string]struct{}) map[string]struct{} {
	set := map[string]struct{}{}
	for _, name := range policy.BaselineDeniedGlobals {
		set[name] = struct{}{}
	}
	for name := range extra {
		set[name] = struct{}{}
	}
	return set
}

func (a *auditor) visit(node ast.Node, depth int) {
	if node == nil {
		return
	}
	// A typed nil pointer can be stored in an interface by traversal helpers.
	// 遍历辅助函数可能把带类型的 nil 指针存入接口。
	value := reflect.ValueOf(node)
	if value.Kind() == reflect.Pointer && value.IsNil() {
		return
	}
	a.nodes++
	if a.nodes > a.maxNodes {
		a.addOnce(CodeTooComplex, fmt.Sprintf("Script exceeds the %d node complexity limit.", a.maxNodes), node, nil)
		return
	}
	if depth > a.maxDepth {
		a.addOnce(CodeTooComplex, fmt.Sprintf("Script exceeds the %d level depth limit.", a.maxDepth), node, nil)
	}

	a.inspect(node)

	switch n := node.(type) {
	case *ast.Program:
		a.visitStatements(n.Body, depth+1)
		a.visitDeclarations(n.DeclarationList, depth+1)
	case *ast.ArrayLiteral:
		a.visitExpressions(n.Value, depth+1)
	case *ast.ArrayPattern:
		a.visitExpressions(n.Elements, depth+1)
		a.visit(n.Rest, depth+1)
	case *ast.AssignExpression:
		a.visit(n.Left, depth+1)
		a.visit(n.Right, depth+1)
	case *ast.AwaitExpression:
		a.visit(n.Argument, depth+1)
	case *ast.BinaryExpression:
		a.visit(n.Left, depth+1)
		a.visit(n.Right, depth+1)
	case *ast.BracketExpression:
		a.visit(n.Left, depth+1)
		a.visit(n.Member, depth+1)
	case *ast.CallExpression:
		a.visit(n.Callee, depth+1)
		a.visitExpressions(n.ArgumentList, depth+1)
	case *ast.ConditionalExpression:
		a.visit(n.Test, depth+1)
		a.visit(n.Consequent, depth+1)
		a.visit(n.Alternate, depth+1)
	case *ast.DotExpression:
		a.visit(n.Left, depth+1)
	case *ast.PrivateDotExpression:
		a.visit(n.Left, depth+1)
	case *ast.OptionalChain:
		a.visit(n.Expression, depth+1)
	case *ast.Optional:
		a.visit(n.Expression, depth+1)
	case *ast.FunctionLiteral:
		a.visit(n.Name, depth+1)
		a.visitParameters(n.ParameterList, depth+1)
		a.visit(n.Body, depth+1)
		a.visitDeclarations(n.DeclarationList, depth+1)
	case *ast.ClassLiteral:
		a.visit(n.Name, depth+1)
		a.visit(n.SuperClass, depth+1)
		for _, element := range n.Body {
			switch e := element.(type) {
			case *ast.FieldDefinition:
				a.visitPropertyKey(e.Key, e.Computed, depth+1)
				a.visit(e.Initializer, depth+1)
			case *ast.MethodDefinition:
				a.visitPropertyKey(e.Key, e.Computed, depth+1)
				a.visit(e.Body, depth+1)
			case *ast.ClassStaticBlock:
				a.visit(e.Block, depth+1)
				a.visitDeclarations(e.DeclarationList, depth+1)
			default:
				a.addOnce(CodeForbiddenSyntax, "This syntax is not supported.", element, nil)
			}
		}
	case *ast.ArrowFunctionLiteral:
		a.visitParameters(n.ParameterList, depth+1)
		switch body := n.Body.(type) {
		case *ast.ExpressionBody:
			a.visit(body.Expression, depth+1)
		case *ast.BlockStatement:
			a.visit(body, depth+1)
		default:
			a.addOnce(CodeForbiddenSyntax, "This syntax is not supported.", n.Body, nil)
		}
		a.visitDeclarations(n.DeclarationList, depth+1)
	case *ast.NewExpression:
		a.visit(n.Callee, depth+1)
		a.visitExpressions(n.ArgumentList, depth+1)
	case *ast.ObjectLiteral:
		for _, property := range n.Value {
			a.visit(property, depth+1)
		}
	case *ast.ObjectPattern:
		for _, property := range n.Properties {
			a.visit(property, depth+1)
		}
		a.visit(n.Rest, depth+1)
	case *ast.PropertyShort:
		a.visit(&n.Name, depth+1)
		a.visit(n.Initializer, depth+1)
	case *ast.PropertyKeyed:
		a.visitPropertyKey(n.Key, n.Computed, depth+1)
		a.visit(n.Value, depth+1)
	case *ast.SpreadElement:
		a.visit(n.Expression, depth+1)
	case *ast.SequenceExpression:
		a.visitExpressions(n.Sequence, depth+1)
	case *ast.TemplateLiteral:
		a.visit(n.Tag, depth+1)
		a.visitExpressions(n.Expressions, depth+1)
	case *ast.UnaryExpression:
		a.visit(n.Operand, depth+1)
	case *ast.YieldExpression:
		a.visit(n.Argument, depth+1)
	case *ast.Binding:
		a.visit(n.Target, depth+1)
		a.visit(n.Initializer, depth+1)
	case *ast.VariableDeclaration:
		a.visitBindings(n.List, depth+1)
	case *ast.BlockStatement:
		a.visitStatements(n.List, depth+1)
	case *ast.CaseStatement:
		a.visit(n.Test, depth+1)
		a.visitStatements(n.Consequent, depth+1)
	case *ast.CatchStatement:
		a.visit(n.Parameter, depth+1)
		a.visit(n.Body, depth+1)
	case *ast.DoWhileStatement:
		a.visit(n.Test, depth+1)
		a.visit(n.Body, depth+1)
	case *ast.ExpressionStatement:
		a.visit(n.Expression, depth+1)
	case *ast.ForInStatement:
		a.visitForInto(n.Into, depth+1)
		a.visit(n.Source, depth+1)
		a.visit(n.Body, depth+1)
	case *ast.ForOfStatement:
		a.visitForInto(n.Into, depth+1)
		a.visit(n.Source, depth+1)
		a.visit(n.Body, depth+1)
	case *ast.ForStatement:
		switch init := n.Initializer.(type) {
		case *ast.ForLoopInitializerExpression:
			a.visit(init.Expression, depth+1)
		case *ast.ForLoopInitializerVarDeclList:
			a.visitBindings(init.List, depth+1)
		case *ast.ForLoopInitializerLexicalDecl:
			a.visitBindings(init.LexicalDeclaration.List, depth+1)
		default:
			a.addOnce(CodeForbiddenSyntax, "This syntax is not supported.", n.Initializer, nil)
		}
		a.visit(n.Update, depth+1)
		a.visit(n.Test, depth+1)
		a.visit(n.Body, depth+1)
	case *ast.IfStatement:
		a.visit(n.Test, depth+1)
		a.visit(n.Consequent, depth+1)
		a.visit(n.Alternate, depth+1)
	case *ast.LabelledStatement:
		a.visit(n.Statement, depth+1)
	case *ast.ReturnStatement:
		a.visit(n.Argument, depth+1)
	case *ast.SwitchStatement:
		a.visit(n.Discriminant, depth+1)
		for _, body := range n.Body {
			a.visit(body, depth+1)
		}
	case *ast.ThrowStatement:
		a.visit(n.Argument, depth+1)
	case *ast.TryStatement:
		a.visit(n.Body, depth+1)
		a.visit(n.Catch, depth+1)
		a.visit(n.Finally, depth+1)
	case *ast.VariableStatement:
		a.visitBindings(n.List, depth+1)
	case *ast.LexicalDeclaration:
		a.visitBindings(n.List, depth+1)
	case *ast.WhileStatement:
		a.visit(n.Test, depth+1)
		a.visit(n.Body, depth+1)
	case *ast.WithStatement:
		a.visit(n.Object, depth+1)
		a.visit(n.Body, depth+1)
	case *ast.FunctionDeclaration:
		a.visit(n.Function, depth+1)
	case *ast.ClassDeclaration:
		a.visit(n.Class, depth+1)
	case *ast.BranchStatement, *ast.DebuggerStatement, *ast.EmptyStatement,
		*ast.Identifier, *ast.PrivateIdentifier, *ast.BooleanLiteral,
		*ast.NullLiteral, *ast.NumberLiteral, *ast.RegExpLiteral,
		*ast.StringLiteral, *ast.ThisExpression, *ast.SuperExpression,
		*ast.MetaProperty, *ast.BadExpression, *ast.BadStatement:
		// Leaf or already-checked syntax nodes.
		// 叶子节点或已检查的语法节点。
	default:
		// Unknown syntax must fail closed rather than being silently skipped.
		// 未知语法必须失败关闭，而不是被静默跳过。
		a.addOnce(CodeForbiddenSyntax, "This syntax is not supported.", node, nil)
	}
}

func (a *auditor) inspect(node ast.Node) {
	switch n := node.(type) {
	case *ast.Identifier:
		if _, forbidden := a.forbiddenIDs[n.Name.String()]; forbidden {
			a.add(CodeForbiddenIdentifier, "This identifier is not allowed.", n, nil)
		}
	case *ast.WithStatement:
		a.add(CodeForbiddenSyntax, "This syntax is not allowed.", n, nil)
	case *ast.DebuggerStatement:
		a.add(CodeForbiddenSyntax, "This syntax is not allowed.", n, nil)
	case *ast.MetaProperty:
		a.add(CodeForbiddenSyntax, "This syntax is not allowed.", n, nil)
	case *ast.AwaitExpression:
		a.add(CodeForbiddenSyntax, "This syntax is not allowed.", n, nil)
	case *ast.YieldExpression:
		a.add(CodeForbiddenSyntax, "This syntax is not allowed.", n, nil)
	case *ast.ThisExpression:
		a.add(CodeForbiddenSyntax, "This syntax is not allowed.", n, nil)
	case *ast.SuperExpression:
		a.add(CodeForbiddenSyntax, "This syntax is not allowed.", n, nil)
	case *ast.NewExpression:
		name, ok := simpleIdentifier(n.Callee)
		if !ok {
			a.add(CodeForbiddenNew, "This constructor is not allowed.", n, nil)
			return
		}
		if _, allowed := a.allowedNew[name]; !allowed {
			a.add(CodeForbiddenNew, "This constructor is not allowed.", n, nil)
		}
	case *ast.DotExpression:
		a.checkMemberName(n.Identifier.Name.String(), &n.Identifier, nil)
		a.checkHostFunctionAccess(n.Left, n.Identifier.Name.String(), &n.Identifier, nil)
	case *ast.PrivateDotExpression:
		a.checkMemberName(n.Identifier.Name.String(), &n.Identifier, nil)
	case *ast.BracketExpression:
		name, static := staticMemberName(n.Member)
		if static {
			a.checkMemberName(name, n.Member, nil)
			a.checkHostFunctionAccess(n.Left, name, n.Member, nil)
			break
		}
		if ident, ok := simpleIdentifier(n.Left); ok && (ident == "functions" || ident == "function") {
			a.add(CodeForbiddenFunction, "Dynamic host function access is not allowed.", n.Member, nil)
		}
	case *ast.PropertyKeyed:
		if !n.Computed {
			if key, ok := propertyKeyNode(n.Key); ok {
				if rule := staticMemberRule(key); rule != "" {
					a.checkMemberName(rule, key, nil)
				}
			}
		}
	case *ast.CallExpression:
		if id, ok := simpleIdentifier(n.Callee); ok {
			if id == "functions" || id == "function" {
				a.add(CodeForbiddenFunction, "Dynamic host function access is not allowed.", n, nil)
			} else if _, hostFunction := a.allowedFuncs[id]; hostFunction {
				// Host functions are only exposed through `functions.name`; a bare call would fail at runtime.
				// 宿主函数仅通过 `functions.name` 暴露；裸调用会在运行时失败。
				a.add(CodeForbiddenFunction, "Call host functions through functions.name.", n, nil)
			}
		}
	}
}

func (a *auditor) checkHostFunctionAccess(left ast.Expression, dotName string, at ast.Node, fallback ast.Node) {
	ident, ok := simpleIdentifier(left)
	if !ok || (ident != "functions" && ident != "function") {
		return
	}
	if dotName == "" {
		a.add(CodeForbiddenFunction, "Dynamic host function access is not allowed.", at, fallback)
		return
	}
	if _, allowed := a.allowedFuncs[dotName]; !allowed {
		a.add(CodeForbiddenFunction, "This host function is not allowed.", at, fallback)
	}
}

func (a *auditor) checkMemberName(name string, at ast.Node, fallback ast.Node) {
	if _, forbidden := forbiddenMembers[name]; forbidden {
		a.add(CodeForbiddenMember, "This member name is not allowed.", at, fallback)
	}
}

func (a *auditor) visitExpressions(nodes []ast.Expression, depth int) {
	for _, node := range nodes {
		a.visit(node, depth)
	}
}

func (a *auditor) visitStatements(nodes []ast.Statement, depth int) {
	for _, node := range nodes {
		a.visit(node, depth)
	}
}

func (a *auditor) visitBindings(nodes []*ast.Binding, depth int) {
	for _, node := range nodes {
		a.visit(node, depth)
	}
}

func (a *auditor) visitDeclarations(nodes []*ast.VariableDeclaration, depth int) {
	for _, node := range nodes {
		a.visit(node, depth)
	}
}

func (a *auditor) visitParameters(params *ast.ParameterList, depth int) {
	if params == nil {
		return
	}
	a.visitBindings(params.List, depth)
	a.visit(params.Rest, depth)
}

func (a *auditor) visitForInto(into ast.ForInto, depth int) {
	switch target := into.(type) {
	case *ast.ForIntoVar:
		a.visit(target.Binding, depth)
	case *ast.ForDeclaration:
		a.visit(target.Target, depth)
	case *ast.ForIntoExpression:
		a.visit(target.Expression, depth)
	default:
		a.addOnce(CodeForbiddenSyntax, "This syntax is not supported.", into, nil)
	}
}

func (a *auditor) visitPropertyKey(key ast.Expression, computed bool, depth int) {
	if computed {
		a.visit(key, depth)
		return
	}
	if rule := staticMemberRule(key); rule != "" {
		a.checkMemberName(rule, key, nil)
	}
}

func (a *auditor) add(code, message string, at ast.Node, fallback ast.Node) {
	issue := Issue{Code: code, Message: message}
	if at == nil {
		at = fallback
	}
	if at != nil && a.file != nil {
		pos := a.file.Position(int(at.Idx0()) - a.file.Base())
		if pos.Line > 0 {
			line := pos.Line - a.lineOffset
			if line < 1 {
				line = 1
			}
			if line > a.sourceLines {
				line = a.sourceLines
			}
			issue.Line = line
			if pos.Column > 0 {
				issue.Column = pos.Column
			}
		}
	}
	a.issues = append(a.issues, issue)
}

func (a *auditor) addOnce(code, message string, at ast.Node, fallback ast.Node) {
	if _, exists := a.reported[code]; exists {
		return
	}
	a.reported[code] = struct{}{}
	a.add(code, message, at, fallback)
}

func simpleIdentifier(expression ast.Expression) (string, bool) {
	switch n := expression.(type) {
	case *ast.Identifier:
		return n.Name.String(), true
	case *ast.OptionalChain:
		return simpleIdentifier(n.Expression)
	default:
		return "", false
	}
}

func staticMemberName(expression ast.Expression) (string, bool) {
	switch n := expression.(type) {
	case *ast.StringLiteral:
		return n.Value.String(), true
	case *ast.NumberLiteral:
		return n.Literal, true
	case *ast.Identifier:
		return n.Name.String(), true
	case *ast.TemplateLiteral:
		if len(n.Expressions) != 0 {
			return "", false
		}
		var builder strings.Builder
		for _, element := range n.Elements {
			if !element.Valid {
				return "", false
			}
			builder.WriteString(element.Parsed.String())
		}
		return builder.String(), true
	default:
		return "", false
	}
}

func propertyKeyNode(expression ast.Expression) (ast.Expression, bool) {
	switch n := expression.(type) {
	case *ast.StringLiteral, *ast.NumberLiteral, *ast.Identifier, *ast.TemplateLiteral:
		return expression, true
	case *ast.Optional:
		return propertyKeyNode(n.Expression)
	default:
		return nil, false
	}
}

func staticMemberRule(expression ast.Expression) string {
	switch n := expression.(type) {
	case *ast.Identifier:
		return n.Name.String()
	case *ast.StringLiteral:
		return n.Value.String()
	case *ast.TemplateLiteral:
		if len(n.Expressions) != 0 {
			return ""
		}
		var builder strings.Builder
		for _, element := range n.Elements {
			if !element.Valid {
				return ""
			}
			builder.WriteString(element.Parsed.String())
		}
		return builder.String()
	default:
		return ""
	}
}
