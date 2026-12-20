/*
 * Opt-in audited QuickJS runtime for workflow conditions.
 * VM dependencies are optional: Node resolves the bundled wasm from node_modules;
 * browser bundlers must ship the quickjs-emscripten wasm asset with the runtime chunk.
 * 工作流条件的可选审计 QuickJS 运行时。
 * VM 依赖是可选的：Node 从 node_modules 解析内置 wasm；浏览器打包器必须把
 * quickjs-emscripten 的 wasm 资产随运行时分块一同发布。
 */

import { DefaultIntrinsics, getQuickJS } from 'quickjs-emscripten'
import type { QuickJSContext, QuickJSWASMModule } from 'quickjs-emscripten'
import type {
  WorkflowScriptAudit,
  WorkflowScriptAuditIssue,
  WorkflowScriptEvaluateOptions,
  WorkflowScriptFunction,
  WorkflowScriptMode,
  WorkflowScriptRuntime,
  WorkflowScriptScope,
} from '../workflow.js'
import {
  auditWorkflowScript,
  WORKFLOW_SCRIPT_AUDIT_LIMITS,
  WorkflowScriptError,
} from './audit.js'

// Re-export for hosts that import the runtime module directly. | 便于直接导入运行时模块的宿主使用。
export { WorkflowScriptError }

/** Runtime safety caps; callers may lower them but never raise them. | 运行时安全上限；调用方可降低，不能提高。 */
export const WORKFLOW_SCRIPT_RUNTIME_LIMITS = {
  defaultMemoryLimitMb: 16,
  minMemoryLimitMb: 1,
  maxMemoryLimitMb: 64,
  defaultTimeoutMs: 500,
  minTimeoutMs: 1,
  maxTimeoutMs: 5_000,
  defaultMaxHostCalls: 1_000,
  minMaxHostCalls: 1,
  maxMaxHostCalls: 10_000,
  defaultMaxResultBytes: 1024 * 1024,
  maxResultBytes: 64 * 1024 * 1024,
  defaultMaxSourceLength: WORKFLOW_SCRIPT_AUDIT_LIMITS.sourceLength,
  maxArgumentBytes: 64 * 1024,
  maxScopeBytes: 1024 * 1024,
  maxFunctions: 32,
  maxStackBytes: 512 * 1024,
  maxErrorChars: 500,
  maxResultDepth: 64,
} as const

/** Construction options for the QuickJS runtime adapter. | QuickJS 运行时适配器构建选项。 */
export interface QuickJsWorkflowRuntimeOptions {
  /** Memory cap per evaluation in MiB (default 16, clamped 1..64). | 单次求值内存上限（MiB，默认 16，钳制 1..64）。 */
  memoryLimitMb?: number
  /** Evaluation deadline in milliseconds (default 500, clamped 1..5000). | 求值截止时间（毫秒，默认 500，钳制 1..5000）。 */
  timeoutMs?: number
  /** Host function calls per evaluation (default 1000, clamped 1..10000). | 单次求值宿主函数调用上限（默认 1000，钳制 1..10000）。 */
  maxHostCalls?: number
  /** Serialized result size cap in bytes (default 1 MiB). | 序列化结果大小上限（字节，默认 1 MiB）。 */
  maxResultBytes?: number
  /** Source length cap (default and maximum 10000). | 源码长度上限（默认且最大 10000）。 */
  maxSourceLength?: number
  /** Expose the Date intrinsic (default true). | 暴露 Date 内建对象（默认 true）。 */
  allowDate?: boolean
  /** Expose the RegExp intrinsic (default true). | 暴露 RegExp 内建对象（默认 true）。 */
  allowRegExp?: boolean
}

interface QuickJsRuntimeConfig {
  memoryLimitMb: number
  timeoutMs: number
  maxHostCalls: number
  maxResultBytes: number
  maxSourceLength: number
  allowDate: boolean
  allowRegExp: boolean
}

interface NormalizedScriptScope {
  iteration: number
  output: unknown
  previousOutput: unknown
  inputs: unknown
  config: unknown
}

interface HostCallState {
  calls: number
  budgetExceeded: boolean
  maxCalls: number
  maxResultBytes: number
}

const HOST_BUDGET_MARKER = 'flow.script_function_budget'
const HOST_ARGUMENT_MARKER = 'flow.script_argument_invalid'
const HOST_CALL_MARKER = 'flow.script_host_call_failed'
const EVALUATION_MARKER = 'flow.script_evaluation_failed'

let quickJsModulePromise: Promise<QuickJSWASMModule> | undefined

/**
 * Loads the shared QuickJS wasm module once. There is deliberately no top-level await:
 * the adapter stays compatible with both Node ESM and CJS consumers.
 * 只加载一次共享 QuickJS wasm 模块。刻意不使用顶层 await：
 * 适配器同时兼容 Node ESM 与 CJS 消费者。
 */
function loadQuickJS(): Promise<QuickJSWASMModule> {
  if (quickJsModulePromise === undefined) {
    quickJsModulePromise = getQuickJS().catch((error: unknown) => {
      // A failed wasm load must be retryable by the host. | wasm 加载失败后宿主可以重试。
      quickJsModulePromise = undefined
      throw error
    })
  }
  return quickJsModulePromise
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object'
}

function clampInteger(
  value: number | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.floor(value)))
}

function readBoolean(value: boolean | undefined, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

function normalizeRuntimeConfig(options: QuickJsWorkflowRuntimeOptions): QuickJsRuntimeConfig {
  return {
    memoryLimitMb: clampInteger(
      options.memoryLimitMb,
      WORKFLOW_SCRIPT_RUNTIME_LIMITS.defaultMemoryLimitMb,
      WORKFLOW_SCRIPT_RUNTIME_LIMITS.minMemoryLimitMb,
      WORKFLOW_SCRIPT_RUNTIME_LIMITS.maxMemoryLimitMb,
    ),
    timeoutMs: clampInteger(
      options.timeoutMs,
      WORKFLOW_SCRIPT_RUNTIME_LIMITS.defaultTimeoutMs,
      WORKFLOW_SCRIPT_RUNTIME_LIMITS.minTimeoutMs,
      WORKFLOW_SCRIPT_RUNTIME_LIMITS.maxTimeoutMs,
    ),
    maxHostCalls: clampInteger(
      options.maxHostCalls,
      WORKFLOW_SCRIPT_RUNTIME_LIMITS.defaultMaxHostCalls,
      WORKFLOW_SCRIPT_RUNTIME_LIMITS.minMaxHostCalls,
      WORKFLOW_SCRIPT_RUNTIME_LIMITS.maxMaxHostCalls,
    ),
    maxResultBytes: clampInteger(
      options.maxResultBytes,
      WORKFLOW_SCRIPT_RUNTIME_LIMITS.defaultMaxResultBytes,
      1,
      WORKFLOW_SCRIPT_RUNTIME_LIMITS.maxResultBytes,
    ),
    maxSourceLength: clampInteger(
      options.maxSourceLength,
      WORKFLOW_SCRIPT_RUNTIME_LIMITS.defaultMaxSourceLength,
      1,
      WORKFLOW_SCRIPT_AUDIT_LIMITS.sourceLength,
    ),
    allowDate: readBoolean(options.allowDate, true),
    allowRegExp: readBoolean(options.allowRegExp, true),
  }
}

let sharedTextEncoder: TextEncoder | undefined

function utf8ByteLength(value: string): number {
  if (sharedTextEncoder === undefined) sharedTextEncoder = new TextEncoder()
  return sharedTextEncoder.encode(value).length
}

/** Escapes line/paragraph separators so the JSON text is also a safe JS string literal. | 转义行/段分隔符，使 JSON 文本同时是安全的 JS 字符串字面量。 */
function toJsStringLiteral(value: string): string {
  return JSON.stringify(value)
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

function isThenable(value: unknown): boolean {
  if (!isRecord(value)) return false
  return typeof (value as { then?: unknown }).then === 'function'
}

/**
 * Validates JSON-like scope data before serialization. Functions, symbols and bigints
 * are rejected because they cannot cross the host/VM boundary; cycles are rejected too.
 * 序列化前校验类 JSON 作用域数据。函数、符号与 bigint 无法跨越宿主/VM 边界，必须拒绝；
 * 循环引用同样拒绝。
 */
function assertJsonValue(value: unknown, seen: Set<object>): void {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'bigint' || typeof value === 'function' || typeof value === 'symbol') {
      throw new Error(EVALUATION_MARKER)
    }
    return
  }
  if (seen.has(value)) throw new Error(EVALUATION_MARKER)
  seen.add(value)
  if (Array.isArray(value)) {
    for (const item of value) assertJsonValue(item, seen)
  } else {
    for (const key of Object.keys(value)) {
      assertJsonValue((value as Record<string, unknown>)[key], seen)
    }
  }
  seen.delete(value)
}

function cloneJsonValue(value: unknown, budget: { bytes: number }): unknown {
  if (value === undefined) return undefined
  assertJsonValue(value, new Set<object>())
  let serialized: string | undefined
  try {
    serialized = JSON.stringify(value)
  } catch {
    throw new Error(EVALUATION_MARKER)
  }
  if (serialized === undefined) return undefined
  budget.bytes += utf8ByteLength(serialized)
  if (budget.bytes > WORKFLOW_SCRIPT_RUNTIME_LIMITS.maxScopeBytes) {
    throw new Error(EVALUATION_MARKER)
  }
  try {
    return JSON.parse(serialized) as unknown
  } catch {
    throw new Error(EVALUATION_MARKER)
  }
}

function readHostFunctionNames(scope: WorkflowScriptScope): string[] {
  if (!isRecord(scope)) throw new Error(EVALUATION_MARKER)
  const raw = scope.functions
  if (raw === undefined) return []
  if (!isRecord(raw)) throw new Error(EVALUATION_MARKER)
  return Object.keys(raw)
}

function readHostFunctions(scope: WorkflowScriptScope): Record<string, WorkflowScriptFunction> {
  if (!isRecord(scope)) throw new Error(EVALUATION_MARKER)
  const raw = scope.functions
  if (raw === undefined) return {}
  if (!isRecord(raw)) throw new Error(EVALUATION_MARKER)
  const names = Object.keys(raw)
  if (names.length > WORKFLOW_SCRIPT_RUNTIME_LIMITS.maxFunctions) {
    throw new Error(EVALUATION_MARKER)
  }
  const functions: Record<string, WorkflowScriptFunction> = {}
  for (const name of names) {
    const candidate = raw[name]
    if (typeof candidate !== 'function') throw new Error(EVALUATION_MARKER)
    const constructorName = (candidate as unknown as { constructor?: { name?: unknown } })
      .constructor?.name
    if (
      constructorName === 'AsyncFunction' ||
      Object.prototype.toString.call(candidate) === '[object AsyncFunction]'
    ) {
      throw new Error(EVALUATION_MARKER)
    }
    // defineProperty keeps names like `__proto__` as data, never as a prototype mutation.
    // defineProperty 让 `__proto__` 之类的名字只作为数据，不会改写原型。
    Object.defineProperty(functions, name, {
      value: candidate,
      enumerable: true,
      configurable: true,
    })
  }
  return functions
}

function normalizeScope(scope: WorkflowScriptScope): NormalizedScriptScope {
  if (!isRecord(scope)) throw new Error(EVALUATION_MARKER)
  const budget = { bytes: 0 }
  const iteration =
    typeof scope.iteration === 'number' && Number.isFinite(scope.iteration) ? scope.iteration : 0
  return {
    iteration,
    output: cloneJsonValue(scope.output, budget),
    previousOutput: cloneJsonValue(scope.previousOutput, budget),
    inputs: scope.inputs === undefined ? {} : cloneJsonValue(scope.inputs, budget),
    config: scope.config === undefined ? {} : cloneJsonValue(scope.config, budget),
  }
}

function buildScopeDataText(scope: NormalizedScriptScope): string {
  const data: Record<string, unknown> = {
    iteration: scope.iteration,
    inputs: scope.inputs,
    config: scope.config,
  }
  if (scope.output !== undefined) data.output = scope.output
  if (scope.previousOutput !== undefined) data.previousOutput = scope.previousOutput
  return JSON.stringify(data)
}

function buildEvaluationCode(source: string, mode: WorkflowScriptMode): string {
  if (mode === 'body') {
    return `(function(scope){\n${source}\n})(scope)`
  }
  // Expression mode calls a top-level function value so arrows receive the scope, matching
  // the documented `(scope) => ...` condition form.
  // 表达式模式会调用顶层函数值，使箭头函数获得作用域，与文档中的 `(scope) => ...` 一致。
  return `const __yd_value = (\n${source}\n);\ntypeof __yd_value === 'function' ? __yd_value(scope) : __yd_value`
}

/**
 * Converts an already JSON-parsed value into a QuickJS handle. Callers must dispose the
 * returned handle after the guest value no longer needs it.
 * 将已解析的 JSON 值转换为 QuickJS 句柄。调用方在 guest 不再需要后必须释放返回句柄。
 */
function jsonValueToHandle(
  context: QuickJSContext,
  value: unknown,
  depth = 0,
): ReturnType<QuickJSContext['newNumber']> {
  if (depth > WORKFLOW_SCRIPT_RUNTIME_LIMITS.maxResultDepth) {
    throw new Error(HOST_CALL_MARKER)
  }
  if (value === null) return context.null
  if (value === undefined) return context.undefined
  if (typeof value === 'boolean') return value ? context.true : context.false
  if (typeof value === 'number') return context.newNumber(value)
  if (typeof value === 'string') return context.newString(value)
  if (Array.isArray(value)) {
    const array = context.newArray()
    try {
      value.forEach((item, index) => {
        const child = jsonValueToHandle(context, item, depth + 1)
        try {
          context.defineProp(array, index, {
            value: child,
            configurable: true,
            enumerable: true,
          })
        } finally {
          child.dispose()
        }
      })
      return array
    } catch (error) {
      array.dispose()
      throw error
    }
  }
  if (typeof value === 'object') {
    const object = context.newObject()
    try {
      for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
        if (item === undefined) continue
        const child = jsonValueToHandle(context, item, depth + 1)
        try {
          context.defineProp(object, key, {
            value: child,
            configurable: true,
            enumerable: true,
          })
        } finally {
          child.dispose()
        }
      }
      return object
    } catch (error) {
      object.dispose()
      throw error
    }
  }
  throw new Error(HOST_CALL_MARKER)
}

/** Serializes a host function result and enforces the per-call size cap. | 序列化宿主函数结果并执行单次调用大小上限。 */
function hostResultToHandle(
  context: QuickJSContext,
  value: unknown,
  maxResultBytes: number,
): ReturnType<QuickJSContext['newNumber']> {
  if (value === undefined) return context.undefined
  if (
    typeof value === 'function' ||
    typeof value === 'symbol' ||
    typeof value === 'bigint' ||
    isThenable(value)
  ) {
    throw new Error(HOST_CALL_MARKER)
  }
  let serialized: string | undefined
  try {
    serialized = JSON.stringify(value)
  } catch {
    throw new Error(HOST_CALL_MARKER)
  }
  if (serialized === undefined) throw new Error(HOST_CALL_MARKER)
  if (utf8ByteLength(serialized) > maxResultBytes) throw new Error(HOST_CALL_MARKER)
  return jsonValueToHandle(context, JSON.parse(serialized) as unknown)
}

function createHostFunction(
  context: QuickJSContext,
  name: string,
  fn: WorkflowScriptFunction,
  state: HostCallState,
): ReturnType<QuickJSContext['newFunction']> {
  return context.newFunction(name, (...argumentHandles) => {
    state.calls += 1
    if (state.calls > state.maxCalls) {
      state.budgetExceeded = true
      throw new Error(HOST_BUDGET_MARKER)
    }

    const args: unknown[] = []
    let argumentBytes = 0
    for (const argumentHandle of argumentHandles) {
      const type = context.typeof(argumentHandle)
      if (type === 'function' || type === 'symbol' || type === 'bigint') {
        throw new Error(HOST_ARGUMENT_MARKER)
      }
      let dumped: unknown
      try {
        dumped = context.dump(argumentHandle)
      } catch {
        throw new Error(HOST_ARGUMENT_MARKER)
      }
      if (typeof dumped === 'bigint' || typeof dumped === 'function' || typeof dumped === 'symbol') {
        throw new Error(HOST_ARGUMENT_MARKER)
      }
      let serialized: string | undefined
      try {
        serialized = dumped === undefined ? 'null' : JSON.stringify(dumped)
      } catch {
        throw new Error(HOST_ARGUMENT_MARKER)
      }
      if (serialized === undefined) throw new Error(HOST_ARGUMENT_MARKER)
      argumentBytes += utf8ByteLength(serialized)
      if (argumentBytes > WORKFLOW_SCRIPT_RUNTIME_LIMITS.maxArgumentBytes) {
        throw new Error(HOST_ARGUMENT_MARKER)
      }
      args.push(dumped)
    }

    let result: unknown
    try {
      result = fn(...args)
    } catch {
      throw new Error(HOST_CALL_MARKER)
    }
    return hostResultToHandle(context, result, state.maxResultBytes)
  })
}

function installGlobals(
  context: QuickJSContext,
  functions: Record<string, WorkflowScriptFunction>,
  scope: NormalizedScriptScope,
  state: HostCallState,
): void {
  const functionsHandle = context.newObject()
  try {
    for (const [name, fn] of Object.entries(functions)) {
      const functionHandle = createHostFunction(context, name, fn, state)
      try {
        context.defineProp(functionsHandle, name, {
          value: functionHandle,
          configurable: false,
          enumerable: true,
        })
      } finally {
        functionHandle.dispose()
      }
    }
    context.setProp(context.global, '__yd_functions', functionsHandle)
  } finally {
    functionsHandle.dispose()
  }

  const dataText = buildScopeDataText(scope)
  // JSON.parse creates own data properties, so `__proto__` keys in host data cannot mutate
  // prototypes inside the sandbox.
  // JSON.parse 创建自有数据属性，宿主数据中的 `__proto__` 键无法篡改沙箱原型。
  const setupCode = [
    '(function(){',
    `var __yd_data=JSON.parse(${toJsStringLiteral(dataText)});`,
    'var __yd_fns=__yd_functions;',
    '__yd_data.functions=__yd_fns;',
    'globalThis.scope=__yd_data;',
    'globalThis.iteration=__yd_data.iteration;',
    'globalThis.output=__yd_data.output;',
    'globalThis.previousOutput=__yd_data.previousOutput;',
    'globalThis.inputs=__yd_data.inputs;',
    'globalThis.config=__yd_data.config;',
    'globalThis.functions=__yd_fns;',
    // quickjs-emscripten's evalCode entry point itself needs the Eval intrinsic, so the
    // guest-visible eval/Function globals are deleted before any tenant code runs.
    // The static audit separately rejects both names and dynamic reflection paths.
    // quickjs-emscripten 的 evalCode 入口本身需要 Eval 内建，因此在任何租户代码运行前
    // 删除 guest 可见的 eval/Function 全局对象。静态审计也会拒绝这两个名字与动态反射路径。
    'delete globalThis.eval;',
    'delete globalThis.Function;',
    '})()',
  ].join('')
  const setupResult = context.evalCode(setupCode)
  const setupHandle = context.unwrapResult(setupResult)
  setupHandle.dispose()
}

function normalizeResult(value: unknown, maxResultBytes: number): unknown {
  if (value === undefined) return undefined
  if (
    typeof value === 'function' ||
    typeof value === 'symbol' ||
    typeof value === 'bigint' ||
    isThenable(value)
  ) {
    throw new WorkflowScriptError(
      'flow.script_evaluation_failed',
      undefined,
      'Workflow script result must be a JSON-like value.',
    )
  }
  let serialized: string | undefined
  try {
    serialized = JSON.stringify(value)
  } catch {
    throw new WorkflowScriptError(
      'flow.script_evaluation_failed',
      undefined,
      'Workflow script result could not be serialized.',
    )
  }
  if (serialized === undefined) {
    throw new WorkflowScriptError(
      'flow.script_evaluation_failed',
      undefined,
      'Workflow script result must be a JSON-like value.',
    )
  }
  if (utf8ByteLength(serialized) > maxResultBytes) {
    throw new WorkflowScriptError(
      'flow.script_evaluation_failed',
      undefined,
      'Workflow script result exceeds the allowed size.',
    )
  }
  return JSON.parse(serialized) as unknown
}

function executeWorkflowScript(
  context: QuickJSContext,
  source: string,
  mode: WorkflowScriptMode,
  maxResultBytes: number,
): unknown {
  const evalResult = context.evalCode(buildEvaluationCode(source, mode))
  const resultHandle = context.unwrapResult(evalResult)
  try {
    const type = context.typeof(resultHandle)
    if (type === 'function' || type === 'symbol' || type === 'bigint') {
      throw new WorkflowScriptError(
        'flow.script_evaluation_failed',
        undefined,
        'Workflow condition must return a value, not a function.',
      )
    }
    const dumped: unknown = type === 'undefined' ? undefined : context.dump(resultHandle)
    return normalizeResult(dumped, maxResultBytes)
  } finally {
    resultHandle.dispose()
  }
}

function sanitizeQuickJsMessage(error: unknown, source: string): string | undefined {
  if (!(error instanceof Error) || error.message.length === 0) return undefined
  // Keep the first line only; QuickJS stack frames often include source excerpts.
  // 只保留第一行；QuickJS 堆栈帧通常包含源码摘录。
  let message = error.message.split(/[\r\n]/, 1)[0] ?? ''
  message = Array.from(message)
    .map((char) => {
      const code = char.charCodeAt(0)
      return code < 32 || code === 127 ? ' ' : char
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
  const trimmedSource = source.trim()
  if (trimmedSource.length >= 4) {
    message = message.split(trimmedSource).join('[source]')
  }
  if (message.length > WORKFLOW_SCRIPT_RUNTIME_LIMITS.maxErrorChars) {
    message = message.slice(0, WORKFLOW_SCRIPT_RUNTIME_LIMITS.maxErrorChars)
  }
  return message.length > 0 ? message : undefined
}

function classifyEvaluationError(
  error: unknown,
  signal: AbortSignal | undefined,
  deadline: number,
  hostBudgetExceeded: boolean,
): string {
  if (signal?.aborted) return 'flow.script_aborted'
  if (hostBudgetExceeded) return 'flow.script_function_budget'
  const message = error instanceof Error ? error.message : String(error)
  if (message.includes(HOST_BUDGET_MARKER)) return 'flow.script_function_budget'
  if (/out of memory|allocation failed|memory limit|string too long|invalid string length/i.test(message)) {
    return 'flow.script_memory_limit'
  }
  if (Date.now() >= deadline || /interrupt(ed)?/i.test(message)) return 'flow.script_timeout'
  if (/stack overflow|maximum call stack|stack size/i.test(message)) {
    return 'flow.script_memory_limit'
  }
  return 'flow.script_evaluation_failed'
}

function buildErrorMessage(code: string, error: unknown, source: string): string {
  // Guest-thrown messages can contain source text or host data. Only resource-limit
  // failures retain the engine's fixed diagnostic; everything else reports the code alone.
  // guest 抛出的消息可能包含源码文本或宿主数据。仅资源上限失败保留引擎固定诊断，
  // 其他失败只报告错误码。
  if (code === 'flow.script_evaluation_failed' || code === 'flow.script_function_budget') {
    return code
  }
  const sanitized = sanitizeQuickJsMessage(error, source)
  return sanitized === undefined ? code : `${code}: ${sanitized}`
}

function tooLongIssue(): WorkflowScriptAuditIssue {
  return {
    code: 'script_too_long',
    message: 'Workflow script exceeds the allowed length.',
    line: 1,
    column: 1,
  }
}

async function evaluateWorkflowScript(
  module: QuickJSWASMModule,
  config: QuickJsRuntimeConfig,
  source: string,
  scope: WorkflowScriptScope,
  options: WorkflowScriptEvaluateOptions,
): Promise<unknown> {
  if (typeof source !== 'string') {
    throw new WorkflowScriptError(
      'flow.script_evaluation_failed',
      undefined,
      'Workflow script must be a string.',
    )
  }
  const mode: WorkflowScriptMode = options.mode === 'body' ? 'body' : 'expression'
  const signal = options.signal

  let functionNames: string[]
  try {
    functionNames = readHostFunctionNames(scope)
  } catch {
    throw new WorkflowScriptError('flow.script_evaluation_failed')
  }

  const audit = auditWorkflowScript(source, mode, functionNames)
  if (!audit.ok) throw new WorkflowScriptError('flow.script_audit_failed', audit.issues)
  if (source.length > config.maxSourceLength) {
    throw new WorkflowScriptError('flow.script_audit_failed', [tooLongIssue()])
  }
  if (signal?.aborted) throw new WorkflowScriptError('flow.script_aborted')

  let functions: Record<string, WorkflowScriptFunction>
  try {
    functions = readHostFunctions(scope)
  } catch {
    throw new WorkflowScriptError('flow.script_evaluation_failed')
  }

  let normalized: NormalizedScriptScope
  try {
    normalized = normalizeScope(scope)
  } catch {
    throw new WorkflowScriptError('flow.script_evaluation_failed')
  }

  const timeoutMs = clampInteger(
    options.timeoutMs,
    config.timeoutMs,
    WORKFLOW_SCRIPT_RUNTIME_LIMITS.minTimeoutMs,
    WORKFLOW_SCRIPT_RUNTIME_LIMITS.maxTimeoutMs,
  )
  const memoryLimitMb = clampInteger(
    options.memoryLimitMb,
    config.memoryLimitMb,
    WORKFLOW_SCRIPT_RUNTIME_LIMITS.minMemoryLimitMb,
    WORKFLOW_SCRIPT_RUNTIME_LIMITS.maxMemoryLimitMb,
  )
  const deadline = Date.now() + timeoutMs
  const hostState: HostCallState = {
    calls: 0,
    budgetExceeded: false,
    maxCalls: config.maxHostCalls,
    maxResultBytes: config.maxResultBytes,
  }

  const runtime = module.newRuntime()
  let context: QuickJSContext | undefined
  try {
    runtime.setMemoryLimit(memoryLimitMb * 1024 * 1024)
    runtime.setMaxStackSize(WORKFLOW_SCRIPT_RUNTIME_LIMITS.maxStackBytes)
    runtime.setInterruptHandler(
      () => Boolean(signal?.aborted) || hostState.budgetExceeded || Date.now() >= deadline,
    )
    context = runtime.newContext({
      intrinsics: {
        ...DefaultIntrinsics,
        // Eval must stay enabled for the library's evalCode entry point; the setup code
        // deletes both eval and Function from the guest global before tenant code runs.
        // Eval 必须保持开启以支持库的 evalCode 入口；安装代码会在租户代码运行前
        // 从 guest 全局对象删除 eval 与 Function。
        Proxy: false,
        Date: config.allowDate,
        RegExp: config.allowRegExp,
      },
    })
    installGlobals(context, functions, normalized, hostState)
    // QuickJS evalCode is the intended interpreter entry point, not the JavaScript `eval`
    // primitive: it compiles and runs bytecode inside a disposable sandboxed VM with memory,
    // stack and interrupt limits, and never touches the host realm.
    // QuickJS evalCode 是预期的解释器入口，而非 JavaScript `eval` 原语：
    // 它在可释放的沙箱 VM 内编译执行字节码，受内存、栈与中断上限约束，且不接触宿主领域。
    return executeWorkflowScript(context, source, mode, config.maxResultBytes)
  } catch (error) {
    if (error instanceof WorkflowScriptError) throw error
    const code = classifyEvaluationError(error, signal, deadline, hostState.budgetExceeded)
    throw new WorkflowScriptError(code, undefined, buildErrorMessage(code, error, source))
  } finally {
    if (context !== undefined) {
      try {
        context.dispose()
      } catch {
        // Disposal is best effort; the runtime below still releases wasm resources.
        // 释放为尽力而为；下方仍会释放运行时资源。
      }
    }
    try {
      runtime.dispose()
    } catch {
      // A failed disposal must not mask the evaluation outcome. | 释放失败不得覆盖求值结果。
    }
  }
}

/**
 * Creates an opt-in audited QuickJS workflow script runtime.
 *
 * The wasm module is loaded lazily on first use. Node resolves it from node_modules;
 * in browsers the bundler must emit the quickjs-emscripten wasm asset alongside the
 * optional runtime chunk. Keep this module out of default entry bundles.
 * 创建可选的审计 QuickJS 工作流脚本运行时。
 *
 * wasm 模块在首次使用时惰性加载。Node 从 node_modules 解析；浏览器打包器必须把
 * quickjs-emscripten wasm 资产随运行时可选分块一同输出。请勿把本模块打入默认入口包。
 */
export async function createQuickJsWorkflowRuntime(
  options: QuickJsWorkflowRuntimeOptions = {},
): Promise<WorkflowScriptRuntime> {
  const module = await loadQuickJS()
  const config = normalizeRuntimeConfig(options)
  return {
    audit(
      source: string,
      mode: WorkflowScriptMode = 'expression',
      allowedFunctions: readonly string[] = [],
    ): WorkflowScriptAudit {
      if (typeof source !== 'string') {
        return {
          ok: false,
          issues: [
            {
              code: 'script_parse_error',
              message: 'Workflow script must be a string.',
            },
          ],
          nodes: 0,
        }
      }
      if (source.length > config.maxSourceLength) {
        return { ok: false, issues: [tooLongIssue()], nodes: 0 }
      }
      return auditWorkflowScript(source, mode, allowedFunctions)
    },
    evaluate(
      source: string,
      scope: WorkflowScriptScope,
      evaluateOptions: WorkflowScriptEvaluateOptions = {},
    ): Promise<unknown> {
      return evaluateWorkflowScript(module, config, source, scope, evaluateOptions)
    },
  }
}