/*
 * Static audit for opt-in workflow JavaScript conditions.
 * Parses untrusted source with acorn and rejects dangerous syntax, identifiers,
 * member accesses and constructors before the source reaches an interpreter.
 * 工作流可选 JavaScript 条件的静态审计。
 * 使用 acorn 解析不可信源码，在进入解释器前拒绝危险语法、标识符、成员访问与构造函数。
 */

import { parse, parseExpressionAt } from 'acorn'
import type { Node } from 'acorn'
import type {
  WorkflowScriptAudit,
  WorkflowScriptAuditIssue,
  WorkflowScriptMode,
} from '../workflow.js'

/** Hard audit limits. The runtime cannot raise them. | 审计硬上限，运行时不能提高。 */
export const WORKFLOW_SCRIPT_AUDIT_LIMITS = {
  /** Maximum UTF-16 code units accepted. | 允许的最大 UTF-16 码元数。 */
  sourceLength: 10_000,
  /** Maximum AST nodes visited. | 最多访问的 AST 节点数。 */
  nodes: 5_000,
  /** Maximum AST nesting depth. | AST 最大嵌套深度。 */
  depth: 64,
} as const

const BODY_PREFIX = '(function(scope){'
const BODY_SUFFIX = '\n})'

const SKIPPED_AST_KEYS = new Set(['start', 'end', 'loc', 'range'])

const FORBIDDEN_SYNTAX: Readonly<Record<string, string>> = {
  ImportExpression: 'Dynamic import is not allowed.',
  ImportDeclaration: 'Import declarations are not allowed.',
  ExportNamedDeclaration: 'Export declarations are not allowed.',
  ExportDefaultDeclaration: 'Export declarations are not allowed.',
  ExportAllDeclaration: 'Export declarations are not allowed.',
  WithStatement: 'With statements are not allowed.',
  DebuggerStatement: 'Debugger statements are not allowed.',
  MetaProperty: 'Meta properties are not allowed.',
  AwaitExpression: 'Await expressions are not allowed.',
  YieldExpression: 'Yield expressions are not allowed.',
  ThisExpression: 'This expressions are not allowed.',
}

// Denied identifiers include host globals and introspection helpers that an isolated
// interpreter must never expose to tenant conditions.
// 禁止的标识符包含宿主全局对象与反射辅助函数；隔离解释器绝不能向租户条件暴露它们。
const FORBIDDEN_IDENTIFIERS = new Set([
  'eval',
  'Function',
  'globalThis',
  'window',
  'document',
  'self',
  'top',
  'parent',
  'frames',
  'location',
  'navigator',
  'fetch',
  'XMLHttpRequest',
  'WebSocket',
  'Worker',
  'SharedWorker',
  'ServiceWorker',
  'importScripts',
  'postMessage',
  'process',
  'require',
  'module',
  'exports',
  'Deno',
  'Bun',
  'localStorage',
  'sessionStorage',
  'indexedDB',
  'caches',
  'crypto',
  'WebAssembly',
  'Atomics',
  'SharedArrayBuffer',
  'Proxy',
  'Reflect',
  'arguments',
])

const FORBIDDEN_MEMBERS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  'caller',
  'callee',
  'arguments',
])

// Constructors that are pure data containers or standard error/value wrappers.
// 纯数据容器或标准错误/值包装器构造函数。
const SAFE_CONSTRUCTORS = new Set([
  'Date',
  'RegExp',
  'Map',
  'Set',
  'WeakMap',
  'WeakSet',
  'Array',
  'Object',
  'Error',
  'TypeError',
  'RangeError',
  'Number',
  'String',
  'Boolean',
])

/** Error thrown by audited workflow script helpers. | 审计工作流脚本辅助函数抛出的错误。 */
export class WorkflowScriptError extends Error {
  readonly code: string
  readonly issues?: WorkflowScriptAuditIssue[]

  constructor(code: string, issues?: readonly WorkflowScriptAuditIssue[], message?: string) {
    super(message ?? code)
    this.name = 'WorkflowScriptError'
    this.code = code
    if (issues) this.issues = issues.map((issue) => ({ ...issue }))
  }
}

interface ParsedWorkflowScript {
  node: Node
  /** Prefix length inserted before user source; only line 1 columns shift. | 用户源码前插入的前缀长度；仅第一行列偏移。 */
  prefixLength: number
}

interface ParseFailure {
  issue: WorkflowScriptAuditIssue
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object'
}

function isAstNode(value: unknown): value is Node {
  return isRecord(value) && typeof value.type === 'string'
}

/** Converts a 0-based source offset into a 1-based line/column pair. | 将零基源码偏移转换为 1 基行列。 */
function positionAt(source: string, offset: number): { line: number; column: number } {
  let line = 1
  let lineStart = 0
  const limit = Math.min(offset, source.length)
  for (let index = 0; index < limit; index += 1) {
    if (source[index] === '\n') {
      line += 1
      lineStart = index + 1
    }
  }
  return { line, column: limit - lineStart + 1 }
}

/** Builds an issue without ever copying source text into its message. | 构建问题，绝不把源码文本写入消息。 */
function makeIssue(
  code: string,
  message: string,
  location?: { line: number; column: number },
): WorkflowScriptAuditIssue {
  return location
    ? { code, message, line: location.line, column: location.column }
    : { code, message }
}

function adjustLocation(
  location: { line: number; column: number } | undefined,
  prefixLength: number,
): { line: number; column: number } | undefined {
  if (!location) return undefined
  if (location.line !== 1 || prefixLength === 0) return location
  return { line: 1, column: Math.max(1, location.column - prefixLength) }
}

function nodeLocation(
  node: Node | undefined,
  prefixLength = 0,
): { line: number; column: number } | undefined {
  if (!node?.loc) return undefined
  return adjustLocation(
    { line: node.loc.start.line, column: node.loc.start.column + 1 },
    prefixLength,
  )
}

interface AcornSyntaxError extends SyntaxError {
  loc: { line: number; column: number }
}

function isAcornSyntaxError(error: unknown): error is AcornSyntaxError {
  return (
    error instanceof SyntaxError &&
    isRecord(error) &&
    isRecord(error.loc) &&
    typeof error.loc.line === 'number' &&
    typeof error.loc.column === 'number'
  )
}

function isFunctionExpressionNode(node: Node): boolean {
  return node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression'
}

function parseWorkflowScript(source: string, mode: WorkflowScriptMode): ParsedWorkflowScript | ParseFailure {
  if (mode === 'body') {
    const wrapped = `${BODY_PREFIX}${source}${BODY_SUFFIX}`
    try {
      const program = parse(wrapped, { ecmaVersion: 'latest', locations: true })
      // The wrapper must remain one parenthesised function expression. Anything else means
      // the source escaped the wrapper while still parsing.
      // 包装后必须仍是单个括号函数表达式；否则意味着源码在可解析的情况下逃逸了包装。
      const statement = program.body[0]
      if (
        program.body.length !== 1 ||
        !statement ||
        statement.type !== 'ExpressionStatement' ||
        !isFunctionExpressionNode(statement.expression)
      ) {
        return {
          issue: makeIssue(
            'script_parse_error',
            'Workflow script body changes the required function wrapper.',
            positionAt(source, 0),
          ),
        }
      }
      return { node: program, prefixLength: BODY_PREFIX.length }
    } catch (error) {
      if (error instanceof RangeError) {
        return {
          issue: makeIssue(
            'script_too_complex',
            'Workflow script nesting is too deep to audit.',
            positionAt(source, 0),
          ),
        }
      }
      const location = isAcornSyntaxError(error)
        ? adjustLocation(
            { line: error.loc.line, column: error.loc.column + 1 },
            BODY_PREFIX.length,
          )
        : positionAt(source, 0)
      return {
        issue: makeIssue('script_parse_error', 'Workflow script could not be parsed.', location),
      }
    }
  }

  try {
    const node: Node = parseExpressionAt(source, 0, {
      ecmaVersion: 'latest',
      locations: true,
    })
    // parseExpressionAt stops before optional closing parentheses, so trailing tokens are
    // validated by parsing the expression inside a wrapper. Any extra token, statement or
    // unbalanced parenthesis makes the wrapper invalid.
    // parseExpressionAt 会停在可选右括号之前，因此通过括号包装解析校验尾部记号。
    // 任何多余记号、语句或不配对括号都会使包装解析失败。
    const wrapped = `(${source}\n)`
    const program = parse(wrapped, { ecmaVersion: 'latest', locations: true })
    const statement = program.body[0]
    if (
      program.body.length !== 1 ||
      !statement ||
      statement.type !== 'ExpressionStatement'
    ) {
      return {
        issue: makeIssue(
          'script_parse_error',
          'Workflow expression must contain exactly one expression.',
          positionAt(source, 0),
        ),
      }
    }
    return { node, prefixLength: 0 }
  } catch (error) {
    if (error instanceof RangeError) {
      return {
        issue: makeIssue(
          'script_too_complex',
          'Workflow script nesting is too deep to audit.',
          positionAt(source, 0),
        ),
      }
    }
    const location = isAcornSyntaxError(error)
      ? adjustLocation(
          { line: error.loc.line, column: error.loc.column + 1 },
          1,
        )
      : positionAt(source, 0)
    return {
      issue: makeIssue('script_parse_error', 'Workflow script could not be parsed.', location),
    }
  }
}

interface WalkState {
  issues: WorkflowScriptAuditIssue[]
  allowedFunctions: ReadonlySet<string>
  prefixLength: number
  nodes: number
  nodeLimitHit: boolean
  depthLimitHit: boolean
}

function readIdentifierName(node: Node): string | undefined {
  if (node.type !== 'Identifier') return undefined
  const name = (node as unknown as { name?: unknown }).name
  return typeof name === 'string' ? name : undefined
}

function readStaticString(node: Node): string | undefined {
  if (node.type === 'Literal') {
    const value = (node as unknown as { value?: unknown }).value
    return typeof value === 'string' ? value : undefined
  }
  if (node.type === 'TemplateLiteral') {
    const template = node as unknown as { expressions?: unknown; quasis?: unknown }
    if (
      Array.isArray(template.expressions) &&
      template.expressions.length === 0 &&
      Array.isArray(template.quasis)
    ) {
      const quasi = template.quasis[0]
      if (isRecord(quasi) && isRecord(quasi.value) && typeof quasi.value.cooked === 'string') {
        return quasi.value.cooked
      }
    }
  }
  return undefined
}

/**
 * Resolves a statically known property key. Computed literal keys are included so
 * `value['constructor']` cannot bypass the member deny list.
 * 解析静态属性名。包含计算字符串键，避免 `value['constructor']` 绕过成员拒绝列表。
 */
function readStaticProperty(node: Node, key: 'property' | 'key'): string | undefined {
  const record = node as unknown as { computed?: unknown } & Record<string, unknown>
  const child = record[key]
  if (!isAstNode(child)) return undefined
  if (record.computed === true) return readStaticString(child)
  return readIdentifierName(child)
}

function isNonComputedPropertyName(
  parent: Node | undefined,
  key: string | undefined,
): boolean {
  if (!parent || key !== 'key') return false
  const record = parent as unknown as Record<string, unknown>
  if (record.computed === true) return false
  if (
    parent.type !== 'Property' &&
    parent.type !== 'MethodDefinition' &&
    parent.type !== 'PropertyDefinition'
  ) {
    return false
  }
  // A shorthand property references a variable through the same node; treat it as a use.
  // 简写属性使用同一节点引用变量；需要按变量使用处理。
  if (parent.type === 'Property' && record.shorthand === true) return false
  return true
}

function isNonComputedMemberProperty(
  parent: Node | undefined,
  key: string | undefined,
): boolean {
  if (!parent || parent.type !== 'MemberExpression' || key !== 'property') return false
  return (parent as unknown as { computed?: unknown }).computed !== true
}

function pushIssue(
  state: WalkState,
  code: string,
  message: string,
  node?: Node,
): void {
  state.issues.push(makeIssue(code, message, nodeLocation(node, state.prefixLength)))
}

/** Recognises both `functions` and `scope.functions` as the host-function registry. | 识别 `functions` 与 `scope.functions` 作为宿主函数注册表。 */
function isFunctionsRegistry(node: Node): boolean {
  if (node.type === 'ChainExpression') {
    const inner = (node as unknown as { expression?: unknown }).expression
    return isAstNode(inner) ? isFunctionsRegistry(inner) : false
  }
  if (node.type === 'Identifier') return readIdentifierName(node) === 'functions'
  if (node.type !== 'MemberExpression') return false
  if (readStaticProperty(node, 'property') !== 'functions') return false
  const object = (node as unknown as { object?: unknown }).object
  return isAstNode(object) && object.type === 'Identifier' && readIdentifierName(object) === 'scope'
}

function inspectNode(
  node: Node,
  parent: Node | undefined,
  key: string | undefined,
  state: WalkState,
): void {
  const syntaxMessage = FORBIDDEN_SYNTAX[node.type]
  if (syntaxMessage) {
    pushIssue(state, 'script_forbidden_syntax', syntaxMessage, node)
  }

  if (node.type === 'Identifier') {
    const name = readIdentifierName(node)
    if (
      name !== undefined &&
      FORBIDDEN_IDENTIFIERS.has(name) &&
      !isNonComputedPropertyName(parent, key) &&
      !isNonComputedMemberProperty(parent, key)
    ) {
      pushIssue(state, 'script_forbidden_identifier', 'Forbidden identifier is not allowed.', node)
    }
  }

  if (node.type === 'MemberExpression') {
    const name = readStaticProperty(node, 'property')
    if (name !== undefined && FORBIDDEN_MEMBERS.has(name)) {
      pushIssue(state, 'script_forbidden_member', 'Forbidden member access is not allowed.', node)
    }
  }

  // Destructuring also reads properties; deny prototype-like keys there as well.
  // 解构同样读取属性；此处也拒绝原型类键。
  if (node.type === 'Property' && parent?.type === 'ObjectPattern') {
    const name = readStaticProperty(node, 'key')
    if (name !== undefined && FORBIDDEN_MEMBERS.has(name)) {
      pushIssue(state, 'script_forbidden_member', 'Forbidden member access is not allowed.', node)
    }
  }

  if (node.type === 'NewExpression') {
    const callee = (node as unknown as { callee?: unknown }).callee
    const name = isAstNode(callee) ? readIdentifierName(callee) : undefined
    if (name === undefined || !SAFE_CONSTRUCTORS.has(name)) {
      pushIssue(state, 'script_forbidden_new', 'Only safe constructors may be used with new.', node)
    }
  }

  if (node.type === 'CallExpression') {
    const callee = (node as unknown as { callee?: unknown }).callee
    if (isAstNode(callee) && callee.type === 'MemberExpression') {
      const object = (callee as unknown as { object?: unknown }).object
      if (isAstNode(object) && isFunctionsRegistry(object)) {
        const name = readStaticProperty(callee, 'property')
        if (name !== undefined && !state.allowedFunctions.has(name)) {
          pushIssue(state, 'script_forbidden_function', 'Unknown host function is not allowed.', callee)
        }
      }
    } else if (isAstNode(callee) && callee.type === 'Identifier') {
      const name = readIdentifierName(callee)
      if (name !== undefined && state.allowedFunctions.has(name)) {
        // Host functions are only exposed through `functions.name`.
        // 宿主函数仅通过 `functions.name` 暴露。
        pushIssue(state, 'script_forbidden_function', 'Call host functions through functions.name.', callee)
      }
    }
  }
}

function visitNode(
  value: unknown,
  depth: number,
  parent: Node | undefined,
  key: string | undefined,
  state: WalkState,
): void {
  if (!isAstNode(value)) return
  state.nodes += 1
  if (state.nodes > WORKFLOW_SCRIPT_AUDIT_LIMITS.nodes) {
    if (!state.nodeLimitHit) {
      state.nodeLimitHit = true
      state.issues.push(
        makeIssue(
          'script_too_complex',
          'Workflow script contains too many syntax nodes.',
          { line: 1, column: 1 },
        ),
      )
    }
    return
  }
  if (depth > WORKFLOW_SCRIPT_AUDIT_LIMITS.depth) {
    if (!state.depthLimitHit) {
      state.depthLimitHit = true
      state.issues.push(
        makeIssue(
          'script_too_complex',
          'Workflow script nesting exceeds the allowed depth.',
          nodeLocation(value, state.prefixLength),
        ),
      )
    }
    return
  }

  inspectNode(value, parent, key, state)

  const record = value as unknown as Record<string, unknown>
  for (const [childKey, child] of Object.entries(record)) {
    if (SKIPPED_AST_KEYS.has(childKey)) continue
    if (Array.isArray(child)) {
      for (const item of child) visitNode(item, depth + 1, value, childKey, state)
    } else {
      visitNode(child, depth + 1, value, childKey, state)
    }
  }
}

/**
 * Audits workflow JavaScript without executing it. The auditor never includes source
 * text in issue messages, so hostile input cannot leak through diagnostics.
 * 审计工作流 JavaScript 而不执行。审计器不会在问题消息中写入源码文本，恶意输入无法通过诊断泄漏。
 */
export function auditWorkflowScript(
  source: string,
  mode: WorkflowScriptMode = 'expression',
  allowedFunctions: readonly string[] = [],
): WorkflowScriptAudit {
  if (typeof source !== 'string') {
    return {
      ok: false,
      issues: [makeIssue('script_parse_error', 'Workflow script must be a string.')],
      nodes: 0,
    }
  }
  if (source.length > WORKFLOW_SCRIPT_AUDIT_LIMITS.sourceLength) {
    return {
      ok: false,
      issues: [
        makeIssue('script_too_long', 'Workflow script exceeds the allowed length.', {
          line: 1,
          column: 1,
        }),
      ],
      nodes: 0,
    }
  }

  const parsed = parseWorkflowScript(source, mode === 'body' ? 'body' : 'expression')
  if ('issue' in parsed) {
    return { ok: false, issues: [parsed.issue], nodes: 0 }
  }

  const allowed = new Set(
    Array.isArray(allowedFunctions)
      ? allowedFunctions.filter((name): name is string => typeof name === 'string')
      : [],
  )
  const state: WalkState = {
    issues: [],
    allowedFunctions: allowed,
    prefixLength: parsed.prefixLength,
    nodes: 0,
    nodeLimitHit: false,
    depthLimitHit: false,
  }
  visitNode(parsed.node, 0, undefined, undefined, state)
  const uniqueIssues: WorkflowScriptAuditIssue[] = []
  const seenIssues = new Set<string>()
  for (const issue of state.issues) {
    const signature = `${issue.code}\u0000${issue.line ?? ''}\u0000${issue.column ?? ''}\u0000${issue.message}`
    if (seenIssues.has(signature)) continue
    seenIssues.add(signature)
    uniqueIssues.push(issue)
  }
  return {
    ok: uniqueIssues.length === 0,
    issues: uniqueIssues,
    nodes: state.nodes,
  }
}
