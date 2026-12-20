/*
 * Safe, side-effect-free expression engine for workflow conditions.
 * Supported syntax is deliberately bounded: literals, scope paths, arithmetic,
 * comparisons, boolean operators, nullish coalescing, ternary, array/string
 * indexing and a whitelist of pure methods. No `eval`, `new Function`, dynamic
 * property access outside the scope, or tenant code execution is possible.
 * 工作流条件的安全、无副作用表达式引擎。
 * 语法刻意收敛：字面量、作用域路径、算术、比较、布尔运算、空值合并、三元、
 * 数组/字符串索引与纯方法白名单。不使用 `eval`/`new Function`，不执行租户代码，
 * 也不能越过作用域做动态属性访问。
 */

export interface WorkflowExpressionScope {
  /** Zero-based loop iteration index. | 从零开始的循环轮次。 */
  iteration: number
  /** Output from the current iteration. | 当前轮次的输出。 */
  output: unknown
  /** Output from the previous iteration. | 上一轮次的输出。 */
  previousOutput?: unknown
  /** Values produced by active inbound edges. | 激活入边产出的值。 */
  inputs: Record<string, unknown>
  /** Node configuration. | 节点配置。 */
  config: Record<string, unknown>
}

export type CompiledWorkflowExpression = (scope: WorkflowExpressionScope) => unknown

/** Hard caps keep hostile expressions from consuming unbounded CPU or stack. | 硬性上限避免恶意表达式消耗无限 CPU 或栈。 */
export const WORKFLOW_EXPRESSION_LIMITS = {
  length: 2000,
  tokens: 512,
  depth: 48,
  arguments: 8,
} as const

const INVALID_EXPRESSION = 'flow.loop_condition_invalid'
const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

type Token =
  | { type: 'number'; value: number }
  | { type: 'string'; value: string }
  | { type: 'identifier'; value: string }
  | { type: 'operator'; value: string }
  | { type: 'punct'; value: string }
  | { type: 'eof' }

type ExpressionNode =
  | { kind: 'literal'; value: unknown }
  | { kind: 'root'; name: string }
  | { kind: 'unary'; operator: '!' | '-' | '+'; operand: ExpressionNode }
  | { kind: 'binary'; operator: string; left: ExpressionNode; right: ExpressionNode }
  | {
      kind: 'conditional'
      test: ExpressionNode
      consequent: ExpressionNode
      alternate: ExpressionNode
    }
  | { kind: 'group'; value: ExpressionNode }
  | { kind: 'member'; object: ExpressionNode; key: string; optional: boolean }
  | { kind: 'index'; object: ExpressionNode; index: ExpressionNode; optional: boolean }
  | {
      kind: 'call'
      /** `null` means a whitelisted global function. | `null` 表示白名单全局函数。 */
      receiver: ExpressionNode | null
      method: string
      args: ExpressionNode[]
      optional: boolean
    }

const IDENT_START = /[A-Za-z_$]/
const IDENT_PART = /[A-Za-z0-9_$]/
const DIGIT = /[0-9]/

function invalid(): never {
  throw new Error(INVALID_EXPRESSION)
}

/**
 * Preserves deliberate expression errors and normalizes native runtime failures
 * (TypeError, RangeError, ...) into the documented invalid-expression error.
 * 保留主动抛出的表达式错误，并把原生运行时异常（TypeError、RangeError 等）
 * 归一化为文档约定的表达式非法错误。
 */
function normalizeRuntimeError(error: unknown): never {
  if (error instanceof Error && error.message === INVALID_EXPRESSION) throw error
  invalid()
}

/**
 * Converts an arbitrary runtime value into a stable primitive for `String()`.
 * 将任意运行时值转换为稳定原始值，供 `String()` 使用。
 */
function toSafeString(value: unknown): string {
  if (value === null) return 'null'
  if (value === undefined) return 'undefined'
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value)
  }
  try {
    return JSON.stringify(value) ?? ''
  } catch {
    // Circular data must not break evaluation. | 循环引用数据不得中断求值。
    return '[object]'
  }
}

/**
 * Reads a finite numeric value; numeric strings are accepted because imported
 * graphs and HTTP payloads often store numbers as text.
 * 读取有限数值；导入图与 HTTP 载荷常把数字存为文本，因此接受数字字符串。
 */
function toNumber(value: unknown): number {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) invalid()
    return value
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return invalid()
}

function readMember(value: unknown, key: string): unknown {
  if (BLOCKED_KEYS.has(key)) return undefined
  if (value === null || value === undefined) return undefined
  if (typeof value === 'string') {
    if (key === 'length') return value.length
    const index = Number(key)
    return Number.isInteger(index) ? value[index] : undefined
  }
  if (Array.isArray(value)) {
    if (key === 'length') return value.length
    const index = Number(key)
    return Number.isInteger(index) ? value[index] : undefined
  }
  if (typeof value !== 'object') return undefined
  return Object.prototype.hasOwnProperty.call(value, key)
    ? (value as Record<string, unknown>)[key]
    : undefined
}

function readIndex(value: unknown, index: unknown): unknown {
  if (value === null || value === undefined) return undefined
  if (typeof index === 'number') {
    if (!Number.isInteger(index)) return undefined
    if (typeof value === 'string' || Array.isArray(value)) return value[index]
    return readMember(value, String(index))
  }
  if (typeof index === 'string') return readMember(value, index)
  return undefined
}

function callStringMethod(value: string, method: string, args: unknown[]): unknown {
  switch (method) {
    case 'includes':
      return value.includes(toSafeString(args[0]))
    case 'startsWith':
      return value.startsWith(toSafeString(args[0]))
    case 'endsWith':
      return value.endsWith(toSafeString(args[0]))
    case 'indexOf': {
      const from = args.length > 1 ? toNumber(args[1]) : 0
      return value.indexOf(toSafeString(args[0]), from)
    }
    case 'toLowerCase':
      return value.toLowerCase()
    case 'toUpperCase':
      return value.toUpperCase()
    case 'trim':
      return value.trim()
    case 'trimStart':
      return value.trimStart()
    case 'trimEnd':
      return value.trimEnd()
    case 'slice': {
      const start = args.length > 0 ? toNumber(args[0]) : 0
      const end = args.length > 1 ? toNumber(args[1]) : undefined
      return value.slice(start, end)
    }
    case 'charAt':
      return value.charAt(toNumber(args[0]))
    case 'split': {
      const separator = toSafeString(args[0])
      return value.split(separator)
    }
    default:
      return invalid()
  }
}

function callArrayMethod(value: unknown[], method: string, args: unknown[]): unknown {
  switch (method) {
    case 'includes':
      return value.includes(args[0])
    case 'indexOf':
      return value.indexOf(args[0])
    case 'join':
      return value.join(args.length > 0 ? toSafeString(args[0]) : ',')
    case 'slice': {
      const start = args.length > 0 ? toNumber(args[0]) : 0
      const end = args.length > 1 ? toNumber(args[1]) : undefined
      return value.slice(start, end)
    }
    case 'at': {
      const index = toNumber(args[0])
      return Number.isInteger(index) ? value.at(index) : undefined
    }
    default:
      return invalid()
  }
}

function callNumberMethod(value: number, method: string, args: unknown[]): unknown {
  switch (method) {
    case 'toFixed':
      return value.toFixed(args.length > 0 ? toNumber(args[0]) : 0)
    default:
      return invalid()
  }
}

const MATH_METHODS = new Set([
  'min',
  'max',
  'abs',
  'floor',
  'ceil',
  'round',
  'trunc',
  'sqrt',
  'pow',
])
const GLOBAL_FUNCTIONS = new Set(['Number', 'String', 'Boolean'])

function callMathMethod(method: string, args: unknown[]): unknown {
  if (!MATH_METHODS.has(method)) return invalid()
  const numbers = args.map((argument) => toNumber(argument))
  switch (method) {
    case 'min':
      return Math.min(...numbers)
    case 'max':
      return Math.max(...numbers)
    case 'abs':
      return Math.abs(numbers[0] ?? Number.NaN)
    case 'floor':
      return Math.floor(numbers[0] ?? Number.NaN)
    case 'ceil':
      return Math.ceil(numbers[0] ?? Number.NaN)
    case 'round':
      return Math.round(numbers[0] ?? Number.NaN)
    case 'trunc':
      return Math.trunc(numbers[0] ?? Number.NaN)
    case 'sqrt':
      return Math.sqrt(numbers[0] ?? Number.NaN)
    case 'pow':
      return Math.pow(numbers[0] ?? Number.NaN, numbers[1] ?? Number.NaN)
    default:
      return invalid()
  }
}

function callGlobalFunction(name: string, args: unknown[]): unknown {
  switch (name) {
    case 'Number':
      return Number(args[0])
    case 'String':
      return toSafeString(args[0])
    case 'Boolean':
      return Boolean(args[0])
    default:
      return invalid()
  }
}

/**
 * Calls only whitelisted pure methods. Functions stored in workflow data are
 * never invoked, which keeps imported payloads from transferring behaviour.
 * 仅调用白名单纯方法。工作流数据中保存的函数绝不会被调用，
 * 避免导入载荷把行为带进求值器。
 */
function callMethod(
  receiver: ExpressionNode | null,
  receiverValue: unknown,
  method: string,
  args: unknown[],
): unknown {
  try {
    if (receiver === null) {
      if (!GLOBAL_FUNCTIONS.has(method)) return invalid()
      return callGlobalFunction(method, args)
    }
    if (receiver.kind === 'root' && receiver.name === 'Math') {
      return callMathMethod(method, args)
    }
    if (typeof receiverValue === 'string') return callStringMethod(receiverValue, method, args)
    if (Array.isArray(receiverValue)) return callArrayMethod(receiverValue, method, args)
    if (typeof receiverValue === 'number') return callNumberMethod(receiverValue, method, args)
    return invalid()
  } catch (error) {
    return normalizeRuntimeError(error)
  }
}

function evaluateBinary(operator: string, left: unknown, right: unknown): unknown {
  switch (operator) {
    case '===':
    case '==':
      return left === right
    case '!==':
    case '!=':
      return left !== right
    case '<':
      if (typeof left === 'number' && typeof right === 'number') return left < right
      if (typeof left === 'string' && typeof right === 'string') return left < right
      return false
    case '<=':
      if (typeof left === 'number' && typeof right === 'number') return left <= right
      if (typeof left === 'string' && typeof right === 'string') return left <= right
      return false
    case '>':
      if (typeof left === 'number' && typeof right === 'number') return left > right
      if (typeof left === 'string' && typeof right === 'string') return left > right
      return false
    case '>=':
      if (typeof left === 'number' && typeof right === 'number') return left >= right
      if (typeof left === 'string' && typeof right === 'string') return left >= right
      return false
    case '+':
      if (typeof left === 'number' && typeof right === 'number') return left + right
      if (typeof left === 'string' || typeof right === 'string') {
        return `${toSafeString(left)}${toSafeString(right)}`
      }
      return invalid()
    case '-':
      return toNumber(left) - toNumber(right)
    case '*':
      return toNumber(left) * toNumber(right)
    case '/':
      return toNumber(left) / toNumber(right)
    case '%':
      return toNumber(left) % toNumber(right)
    default:
      return invalid()
  }
}

/**
 * Reports whether a node belongs to an optional chain. Parenthesised groups end
 * the chain, matching JavaScript grouping boundaries.
 * 判断节点是否位于可选链中；括号分组会终止链路，与 JavaScript 分组边界一致。
 */
function isOptionalChain(node: ExpressionNode | null): boolean {
  if (node === null) return false
  switch (node.kind) {
    case 'member':
    case 'index':
      return node.optional || isOptionalChain(node.object)
    case 'call':
      return node.optional || isOptionalChain(node.receiver)
    default:
      return false
  }
}

function evaluateNode(node: ExpressionNode, scope: WorkflowExpressionScope): unknown {
  switch (node.kind) {
    case 'literal':
      return node.value
    case 'root': {
      switch (node.name) {
        case 'iteration':
          return scope.iteration
        case 'output':
          return scope.output
        case 'previousOutput':
          return scope.previousOutput
        case 'inputs':
          return scope.inputs
        case 'config':
          return scope.config
        case 'Math':
          // Marker namespace; only whitelisted calls can consume it. | 命名空间标记；仅白名单调用可消费。
          return MATH_NAMESPACE
        default:
          // Unqualified input values are convenient in simple conditions. | 简单条件可直接引用输入值。
          return Object.prototype.hasOwnProperty.call(scope.inputs, node.name)
            ? scope.inputs[node.name]
            : undefined
      }
    }
    case 'unary': {
      if (node.operator === '!') return !evaluateNode(node.operand, scope)
      const value = toNumber(evaluateNode(node.operand, scope))
      return node.operator === '-' ? -value : value
    }
    case 'binary': {
      // Short-circuit so an unused branch cannot raise. | 短路求值，未使用分支不会报错。
      if (node.operator === '&&') {
        const left = evaluateNode(node.left, scope)
        return left ? evaluateNode(node.right, scope) : left
      }
      if (node.operator === '||') {
        const left = evaluateNode(node.left, scope)
        return left ? left : evaluateNode(node.right, scope)
      }
      if (node.operator === '??') {
        const left = evaluateNode(node.left, scope)
        return left === null || left === undefined ? evaluateNode(node.right, scope) : left
      }
      return evaluateBinary(
        node.operator,
        evaluateNode(node.left, scope),
        evaluateNode(node.right, scope),
      )
    }
    case 'conditional':
      return evaluateNode(node.test, scope)
        ? evaluateNode(node.consequent, scope)
        : evaluateNode(node.alternate, scope)
    case 'group':
      return evaluateNode(node.value, scope)
    case 'member': {
      const value = evaluateNode(node.object, scope)
      if (value === MATH_NAMESPACE) return invalid()
      if (node.optional && (value === null || value === undefined)) return undefined
      return readMember(value, node.key)
    }
    case 'index': {
      const value = evaluateNode(node.object, scope)
      if (node.optional && (value === null || value === undefined)) return undefined
      return readIndex(value, evaluateNode(node.index, scope))
    }
    case 'call': {
      const receiverValue = node.receiver === null ? undefined : evaluateNode(node.receiver, scope)
      // A nullish link in an optional chain short-circuits later links and arguments.
      // 可选链中的空链会短路后续链路与参数求值。
      if (
        node.receiver !== null &&
        (receiverValue === null || receiverValue === undefined) &&
        (node.optional || isOptionalChain(node.receiver))
      ) {
        return undefined
      }
      if (node.args.length > WORKFLOW_EXPRESSION_LIMITS.arguments) return invalid()
      const args = node.args.map((argument) => evaluateNode(argument, scope))
      return callMethod(node.receiver, receiverValue, node.method, args)
    }
    default:
      return invalid()
  }
}

/** Opaque marker so member access on `Math` never leaks functions to data code. | 不透明标记，确保 `Math` 成员访问不会把函数泄露给数据代码。 */
const MATH_NAMESPACE: unique symbol = Symbol('yd.workflow.math')

/**
 * Tokenizes the bounded condition language and enforces hard caps.
 * 对收敛的条件语言做词法分析，并执行硬性上限。
 */
function tokenize(expression: string): Token[] {
  if (expression.length > WORKFLOW_EXPRESSION_LIMITS.length) invalid()
  const tokens: Token[] = []
  let index = 0
  const push = (token: Token): void => {
    tokens.push(token)
    if (tokens.length > WORKFLOW_EXPRESSION_LIMITS.tokens) invalid()
  }
  while (index < expression.length) {
    const char = expression[index]!
    if (/\s/.test(char)) {
      index += 1
      continue
    }
    if (char === '"' || char === "'") {
      const quote = char
      let value = ''
      index += 1
      let closed = false
      while (index < expression.length) {
        const current = expression[index]!
        if (current === '\\') {
          const escaped = expression[index + 1]
          if (escaped === undefined) invalid()
          const escapes: Record<string, string> = {
            n: '\n',
            r: '\r',
            t: '\t',
            b: '\b',
            f: '\f',
            v: '\v',
            '0': '\0',
            '\\': '\\',
            '"': '"',
            "'": "'",
          }
          if (escaped === 'u') {
            const hex = expression.slice(index + 2, index + 6)
            if (!/^[0-9a-fA-F]{4}$/.test(hex)) invalid()
            value += String.fromCharCode(Number.parseInt(hex, 16))
            index += 6
            continue
          }
          value += escapes[escaped] ?? escaped
          index += 2
          continue
        }
        if (current === quote) {
          closed = true
          index += 1
          break
        }
        value += current
        index += 1
      }
      if (!closed) invalid()
      push({ type: 'string', value })
      continue
    }
    if (DIGIT.test(char) || (char === '.' && DIGIT.test(expression[index + 1] ?? ''))) {
      const start = index
      if (char === '.') index += 1
      while (index < expression.length && DIGIT.test(expression[index]!)) index += 1
      if (expression[index] === '.') {
        index += 1
        while (index < expression.length && DIGIT.test(expression[index]!)) index += 1
      }
      if (expression[index] === 'e' || expression[index] === 'E') {
        const exponentStart = index
        index += 1
        if (expression[index] === '+' || expression[index] === '-') index += 1
        if (!DIGIT.test(expression[index] ?? '')) {
          index = exponentStart
        } else {
          while (index < expression.length && DIGIT.test(expression[index]!)) index += 1
        }
      }
      const numeric = Number(expression.slice(start, index))
      if (!Number.isFinite(numeric)) invalid()
      push({ type: 'number', value: numeric })
      continue
    }
    if (IDENT_START.test(char)) {
      const start = index
      index += 1
      while (index < expression.length && IDENT_PART.test(expression[index]!)) index += 1
      push({ type: 'identifier', value: expression.slice(start, index) })
      continue
    }
    const three = expression.slice(index, index + 3)
    if (three === '===' || three === '!==') {
      push({ type: 'operator', value: three })
      index += 3
      continue
    }
    const two = expression.slice(index, index + 2)
    if (['==', '!=', '<=', '>=', '&&', '||', '??', '?.'].includes(two)) {
      push({ type: 'operator', value: two })
      index += 2
      continue
    }
    if (['+', '-', '*', '/', '%', '<', '>', '!'].includes(char)) {
      push({ type: 'operator', value: char })
      index += 1
      continue
    }
    if (['(', ')', '[', ']', '.', ',', '?', ':'].includes(char)) {
      push({ type: 'punct', value: char })
      index += 1
      continue
    }
    invalid()
  }
  push({ type: 'eof' })
  return tokens
}

class ExpressionParser {
  private index = 0
  private depth = 0
  private readonly tokens: Token[]

  constructor(tokens: Token[]) {
    this.tokens = tokens
  }

  parse(): ExpressionNode {
    const node = this.parseConditional()
    if (this.peek().type !== 'eof') invalid()
    return node
  }

  private peek(): Token {
    return this.tokens[this.index] ?? { type: 'eof' }
  }

  private advance(): Token {
    const token = this.peek()
    this.index += 1
    return token
  }

  private matchPunct(value: string): boolean {
    const token = this.peek()
    if (token.type === 'punct' && token.value === value) {
      this.index += 1
      return true
    }
    return false
  }

  private matchOperator(value: string): boolean {
    const token = this.peek()
    if (token.type === 'operator' && token.value === value) {
      this.index += 1
      return true
    }
    return false
  }

  private expectPunct(value: string): void {
    if (!this.matchPunct(value)) invalid()
  }

  private enter(): void {
    this.depth += 1
    if (this.depth > WORKFLOW_EXPRESSION_LIMITS.depth) invalid()
  }

  private leave(): void {
    this.depth -= 1
  }

  private parseConditional(): ExpressionNode {
    this.enter()
    try {
      const test = this.parseNullish()
      if (!this.matchPunct('?')) return test
      const consequent = this.parseConditional()
      this.expectPunct(':')
      const alternate = this.parseConditional()
      return { kind: 'conditional', test, consequent, alternate }
    } finally {
      this.leave()
    }
  }

  private parseNullish(): ExpressionNode {
    let left = this.parseOr()
    while (this.matchOperator('??')) {
      left = { kind: 'binary', operator: '??', left, right: this.parseOr() }
    }
    return left
  }

  private parseOr(): ExpressionNode {
    let left = this.parseAnd()
    while (this.matchOperator('||')) {
      left = { kind: 'binary', operator: '||', left, right: this.parseAnd() }
    }
    return left
  }

  private parseAnd(): ExpressionNode {
    let left = this.parseEquality()
    while (this.matchOperator('&&')) {
      left = { kind: 'binary', operator: '&&', left, right: this.parseEquality() }
    }
    return left
  }

  private parseEquality(): ExpressionNode {
    let left = this.parseRelational()
    for (;;) {
      const token = this.peek()
      if (token.type !== 'operator' || !['===', '!==', '==', '!='].includes(token.value)) {
        return left
      }
      this.advance()
      left = {
        kind: 'binary',
        operator: token.value,
        left,
        right: this.parseRelational(),
      }
    }
  }

  private parseRelational(): ExpressionNode {
    let left = this.parseAdditive()
    for (;;) {
      const token = this.peek()
      if (token.type !== 'operator' || !['<', '<=', '>', '>='].includes(token.value)) {
        return left
      }
      this.advance()
      left = { kind: 'binary', operator: token.value, left, right: this.parseAdditive() }
    }
  }

  private parseAdditive(): ExpressionNode {
    let left = this.parseMultiplicative()
    for (;;) {
      const token = this.peek()
      if (token.type !== 'operator' || !['+', '-'].includes(token.value)) return left
      this.advance()
      left = { kind: 'binary', operator: token.value, left, right: this.parseMultiplicative() }
    }
  }

  private parseMultiplicative(): ExpressionNode {
    let left = this.parseUnary()
    for (;;) {
      const token = this.peek()
      if (token.type !== 'operator' || !['*', '/', '%'].includes(token.value)) return left
      this.advance()
      left = { kind: 'binary', operator: token.value, left, right: this.parseUnary() }
    }
  }

  private parseUnary(): ExpressionNode {
    this.enter()
    try {
      const token = this.peek()
      if (token.type === 'operator' && ['!', '-', '+'].includes(token.value)) {
        this.advance()
        return {
          kind: 'unary',
          operator: token.value as '!' | '-' | '+',
          operand: this.parseUnary(),
        }
      }
      return this.parsePostfix()
    } finally {
      this.leave()
    }
  }

  private parseArguments(): ExpressionNode[] {
    const args: ExpressionNode[] = []
    if (this.matchPunct(')')) return args
    for (;;) {
      args.push(this.parseConditional())
      if (args.length > WORKFLOW_EXPRESSION_LIMITS.arguments) invalid()
      if (this.matchPunct(')')) return args
      this.expectPunct(',')
    }
  }

  private parsePostfix(): ExpressionNode {
    let expression = this.parsePrimary()
    for (;;) {
      if (this.matchPunct('.')) {
        const token = this.advance()
        if (token.type !== 'identifier') invalid()
        if (this.matchPunct('(')) {
          // `Math.floor(...)` calls the namespace directly so no function leaks to data.
          // `Math.floor(...)` 直接调用命名空间，避免函数泄露给数据。
          const mathReceiver =
            expression.kind === 'member' &&
            expression.object.kind === 'root' &&
            expression.object.name === 'Math'
              ? expression.object
              : null
          expression = {
            kind: 'call',
            receiver: mathReceiver ?? expression,
            method: token.value,
            args: this.parseArguments(),
            optional: false,
          }
        } else {
          expression = {
            kind: 'member',
            object: expression,
            key: token.value,
            optional: false,
          }
        }
        continue
      }
      if (this.matchOperator('?.')) {
        if (this.matchPunct('[')) {
          const index = this.parseConditional()
          this.expectPunct(']')
          expression = { kind: 'index', object: expression, index, optional: true }
          continue
        }
        const token = this.advance()
        if (token.type !== 'identifier') invalid()
        if (this.matchPunct('(')) {
          const mathReceiver =
            expression.kind === 'member' &&
            expression.object.kind === 'root' &&
            expression.object.name === 'Math'
              ? expression.object
              : null
          expression = {
            kind: 'call',
            receiver: mathReceiver ?? expression,
            method: token.value,
            args: this.parseArguments(),
            optional: true,
          }
        } else {
          expression = {
            kind: 'member',
            object: expression,
            key: token.value,
            optional: true,
          }
        }
        continue
      }
      if (this.matchPunct('[')) {
        const index = this.parseConditional()
        this.expectPunct(']')
        expression = { kind: 'index', object: expression, index, optional: false }
        continue
      }
      if (this.matchPunct('(')) {
        // Parenthesised values are data, never callable. Only bare global names may call.
        // 括号值属于数据，永不可调用；只有裸全局名可调用。
        if (expression.kind !== 'root') invalid()
        expression = {
          kind: 'call',
          receiver: null,
          method: expression.name,
          args: this.parseArguments(),
          optional: false,
        }
        continue
      }
      return expression
    }
  }

  private parsePrimary(): ExpressionNode {
    const token = this.advance()
    if (token.type === 'number' || token.type === 'string') {
      return { kind: 'literal', value: token.value }
    }
    if (token.type === 'identifier') {
      if (token.value === 'true') return { kind: 'literal', value: true }
      if (token.value === 'false') return { kind: 'literal', value: false }
      if (token.value === 'null') return { kind: 'literal', value: null }
      if (token.value === 'undefined') return { kind: 'literal', value: undefined }
      return { kind: 'root', name: token.value }
    }
    if (token.type === 'punct' && token.value === '(') {
      const value = this.parseConditional()
      this.expectPunct(')')
      // Group nodes preserve JavaScript's optional-chain boundary. | 分组节点保留 JavaScript 可选链边界。
      return { kind: 'group', value }
    }
    return invalid()
  }
}

/**
 * Compiles a condition once; the returned closure is pure and safe to reuse for
 * every loop iteration. Invalid syntax or unsupported constructs throw
 * `flow.loop_condition_invalid` synchronously.
 * 一次性编译条件；返回的闭包为纯函数，可在每轮循环复用。
 * 非法语法或不支持的构造会同步抛出 `flow.loop_condition_invalid`。
 */
export function compileWorkflowExpression(source: string): CompiledWorkflowExpression {
  if (typeof source !== 'string') invalid()
  const ast = new ExpressionParser(tokenize(source)).parse()
  return (scope: WorkflowExpressionScope): unknown => {
    try {
      return evaluateNode(ast, scope)
    } catch (error) {
      return normalizeRuntimeError(error)
    }
  }
}

/**
 * Convenience wrapper for one-off evaluation. Prefer `compileWorkflowExpression`
 * inside loops and hot paths.
 * 一次性求值便捷包装。循环与热路径请优先使用 `compileWorkflowExpression`。
 */
export function evaluateWorkflowExpression(
  source: string,
  scope: WorkflowExpressionScope,
): unknown {
  return compileWorkflowExpression(source)(scope)
}
