/*
 * Remote workflow-script runtime backed by the pure-Go Goja service.
 * The client runs the local acorn preflight, then sends source, mode, scope data,
 * allowlisted function names and resource limits to the service, which audits again
 * and executes inside its own Goja sandbox. Only function names cross the wire:
 * JavaScript host callbacks cannot survive the HTTP boundary, so hosts that need
 * host callbacks must use the QuickJS runtime instead.
 * 基于纯 Go Goja 服务的远程工作流脚本运行时。
 * 客户端先执行 acorn 本地预审，再把源码、模式、作用域数据、允许的函数名与资源上限
 * 发送给服务；服务会再次审计并在自有的 Goja 沙箱内执行。跨网络传输的只有函数名：
 * JavaScript 宿主回调无法跨越 HTTP 边界，需要宿主回调的宿主应改用 QuickJS 运行时。
 */

import type {
  WorkflowScriptAudit,
  WorkflowScriptAuditIssue,
  WorkflowScriptEvaluateOptions,
  WorkflowScriptMode,
  WorkflowScriptRuntime,
  WorkflowScriptScope,
} from '../workflow.js'
import { auditWorkflowScript, WorkflowScriptError } from './audit.js'

/** Default Goja service origin. | Goja 服务默认地址。 */
const DEFAULT_SERVICE_URL = 'http://127.0.0.1:8787'
/** Default HTTP request timeout in milliseconds. | 默认 HTTP 请求超时（毫秒）。 */
const DEFAULT_REQUEST_TIMEOUT_MS = 10_000
/** Lower bound for the HTTP request timeout. | HTTP 请求超时下限。 */
const MIN_REQUEST_TIMEOUT_MS = 1
/** Upper bound for the HTTP request timeout. | HTTP 请求超时上限。 */
const MAX_REQUEST_TIMEOUT_MS = 30_000
/** Default evaluation deadline forwarded to the service. | 转发给服务的默认求值截止时间。 */
const DEFAULT_EVALUATION_TIMEOUT_MS = 500
/** Lower bound for the forwarded evaluation deadline. | 转发的求值截止时间下限。 */
const MIN_EVALUATION_TIMEOUT_MS = 1
/** Upper bound for the forwarded evaluation deadline. | 转发的求值截止时间上限。 */
const MAX_EVALUATION_TIMEOUT_MS = 30_000
/** Default evaluation memory cap in MiB. | 默认求值内存上限（MiB）。 */
const DEFAULT_EVALUATION_MEMORY_MIB = 16
/** Lower bound for the forwarded memory cap. | 转发的内存上限下限。 */
const MIN_EVALUATION_MEMORY_MIB = 1
/** Upper bound for the forwarded memory cap. | 转发的内存上限上限。 */
const MAX_EVALUATION_MEMORY_MIB = 64
/** Maximum characters retained from a service diagnostic. | 服务诊断信息保留的最大字符数。 */
const MAX_DIAGNOSTIC_CHARS = 500

/** Options for the remote Goja workflow-script runtime. | 远程 Goja 工作流脚本运行时选项。 */
export interface GoWorkflowRuntimeOptions {
  /** Service base URL, http/https only (default `http://127.0.0.1:8787`). | 服务基址，仅限 http/https（默认 `http://127.0.0.1:8787`）。 */
  url?: string
  /** Bearer token sent to `/v1/*` requests only, never to `/healthz`. | 仅发往 `/v1/*` 的 Bearer 令牌，绝不发往 `/healthz`。 */
  token?: string
  /** Fetch implementation override for tests or custom transports. | 测试或自定义传输使用的 fetch 实现覆盖。 */
  fetch?: typeof fetch
  /** HTTP request timeout in milliseconds (default 10000, clamped 1..30000). | HTTP 请求超时（毫秒，默认 10000，钳制 1..30000）。 */
  requestTimeoutMs?: number
  /** Probe `/healthz` while creating the runtime (default true). | 创建运行时时探测 `/healthz`（默认 true）。 */
  healthCheck?: boolean
}

/** Parsed `/healthz` response. | `/healthz` 响应解析结果。 */
export interface GoWorkflowRuntimeHealth {
  ok: boolean
  engine: string
  version: string
  policyVersion: string
}

interface GoRuntimeConfig {
  baseUrl: string
  token?: string
  fetch: typeof fetch
  requestTimeoutMs: number
  healthCheck: boolean
}

interface JsonRequest {
  method: 'GET' | 'POST'
  path: string
  body?: string
  signal?: AbortSignal
  /** Send the bearer token; `/healthz` must stay unauthenticated. | 是否携带 Bearer 令牌；`/healthz` 必须保持匿名。 */
  auth: boolean
  /** Code reported when the request deadline expires. | 请求截止时间到期时报告的错误码。 */
  timeoutCode: string
  /** Code reported when the service is unreachable or a transport fails. | 服务不可达或传输失败时报告的错误码。 */
  unavailableCode: string
}

interface JsonResponse {
  status: number
  payload: unknown
}

interface ServerErrorPayload {
  code: string
  message?: string
  issues?: WorkflowScriptAuditIssue[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function createScriptError(code: string, message: string): WorkflowScriptError {
  return new WorkflowScriptError(code, undefined, message)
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

/**
 * Validates and normalizes the configured base URL. Query strings and fragments are
 * dropped so every endpoint resolves below the configured path.
 * 校验并规范化配置的基址。查询串与片段会被丢弃，使所有端点都落在配置路径之下。
 */
function normalizeServiceUrl(raw: string | undefined): string {
  if (raw !== undefined && typeof raw !== 'string') {
    throw createScriptError(
      'flow.script_invalid_request',
      'Workflow script service URL must be a string.',
    )
  }
  const candidate = raw !== undefined && raw.trim() !== '' ? raw.trim() : DEFAULT_SERVICE_URL
  let parsed: URL
  try {
    parsed = new URL(candidate)
  } catch {
    throw createScriptError(
      'flow.script_invalid_request',
      'Workflow script service URL is invalid.',
    )
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw createScriptError(
      'flow.script_invalid_request',
      'Workflow script service URL must use http or https.',
    )
  }
  const pathname = parsed.pathname.replace(/\/+$/, '')
  return `${parsed.origin}${pathname}`
}

function normalizeOptions(options: GoWorkflowRuntimeOptions): GoRuntimeConfig {
  if (typeof options !== 'object' || options === null) {
    throw createScriptError(
      'flow.script_invalid_request',
      'Workflow script service options must be an object.',
    )
  }
  const baseUrl = normalizeServiceUrl(options.url)

  if (options.token !== undefined && typeof options.token !== 'string') {
    throw createScriptError(
      'flow.script_invalid_request',
      'Workflow script service token must be a string.',
    )
  }
  // Reject header-splitting characters before the token reaches fetch.
  // 在令牌进入 fetch 前拒绝可拆分请求头的字符。
  if (typeof options.token === 'string' && /[\r\n]/.test(options.token)) {
    throw createScriptError(
      'flow.script_invalid_request',
      'Workflow script service token contains invalid characters.',
    )
  }
  const token =
    typeof options.token === 'string' && options.token.length > 0 ? options.token : undefined

  if (options.fetch !== undefined && typeof options.fetch !== 'function') {
    throw createScriptError(
      'flow.script_invalid_request',
      'Workflow script service fetch option must be a function.',
    )
  }
  const fetchImpl =
    typeof options.fetch === 'function'
      ? options.fetch
      : typeof globalThis.fetch === 'function'
        ? globalThis.fetch.bind(globalThis)
        : undefined
  if (fetchImpl === undefined) {
    throw createScriptError(
      'flow.script_runtime_missing',
      'No fetch implementation is available for the workflow script service.',
    )
  }

  return {
    baseUrl,
    token,
    fetch: fetchImpl,
    requestTimeoutMs: clampInteger(
      options.requestTimeoutMs,
      DEFAULT_REQUEST_TIMEOUT_MS,
      MIN_REQUEST_TIMEOUT_MS,
      MAX_REQUEST_TIMEOUT_MS,
    ),
    healthCheck: options.healthCheck !== false,
  }
}

/**
 * Performs one JSON request with a combined deadline and caller abort signal.
 * Callers decide which error codes timeout and transport failures map to.
 * 执行单次 JSON 请求，同时合入截止时间与调用方中止信号。
 * 超时与传输失败映射到哪个错误码由调用方决定。
 */
async function requestJson(config: GoRuntimeConfig, request: JsonRequest): Promise<JsonResponse> {
  if (request.signal?.aborted) {
    throw createScriptError('flow.script_aborted', 'Workflow script evaluation was aborted.')
  }

  const controller = new AbortController()
  let timedOut = false
  let externallyAborted = false
  const signal = request.signal
  const onAbort = (): void => {
    externallyAborted = true
    controller.abort()
  }
  if (signal !== undefined) signal.addEventListener('abort', onAbort, { once: true })

  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, config.requestTimeoutMs)

  const headers: Record<string, string> = { Accept: 'application/json' }
  if (request.body !== undefined) headers['Content-Type'] = 'application/json'
  if (request.auth && config.token !== undefined) {
    headers.Authorization = `Bearer ${config.token}`
  }

  try {
    const response = await config.fetch(`${config.baseUrl}${request.path}`, {
      method: request.method,
      headers,
      body: request.body,
      signal: controller.signal,
      cache: 'no-store',
    })
    const text = await response.text()
    let payload: unknown
    if (text.trim() !== '') {
      try {
        payload = JSON.parse(text) as unknown
      } catch {
        // A non-JSON body is invalid data, not a transport failure: callers still map
        // HTTP status codes and reject successful responses without a valid payload.
        // 非 JSON 响应属于非法数据而非传输失败：调用方仍会映射 HTTP 状态码，
        // 并拒绝没有有效负载的成功响应。
        payload = undefined
      }
    }
    return { status: response.status, payload }
  } catch (error) {
    if (error instanceof WorkflowScriptError) throw error
    if (externallyAborted || signal?.aborted) {
      throw createScriptError('flow.script_aborted', 'Workflow script evaluation was aborted.')
    }
    if (timedOut) {
      throw createScriptError(request.timeoutCode, 'Workflow script service request timed out.')
    }
    throw createScriptError(request.unavailableCode, 'Workflow script service is unavailable.')
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

function parseHealthPayload(payload: unknown): GoWorkflowRuntimeHealth | undefined {
  if (!isRecord(payload)) return undefined
  const { ok, engine, version, policyVersion } = payload
  if (
    typeof ok !== 'boolean' ||
    typeof engine !== 'string' ||
    typeof version !== 'string' ||
    typeof policyVersion !== 'string'
  ) {
    return undefined
  }
  return { ok, engine, version, policyVersion }
}

async function readHealth(config: GoRuntimeConfig): Promise<GoWorkflowRuntimeHealth> {
  const { status, payload } = await requestJson(config, {
    method: 'GET',
    path: '/healthz',
    auth: false,
    timeoutCode: 'flow.script_runtime_missing',
    unavailableCode: 'flow.script_runtime_missing',
  })
  const health = parseHealthPayload(payload)
  if (status < 200 || status >= 300 || health === undefined) {
    throw createScriptError(
      'flow.script_service_unavailable',
      'Workflow script service health check failed.',
    )
  }
  return health
}

/**
 * Reads allowlisted host-function names from the scope without touching their
 * implementations, which never leave the host.
 * 从作用域读取允许的宿主函数名，不触碰其实现；实现永远不离开宿主。
 */
function readFunctionNames(scope: WorkflowScriptScope): string[] {
  const functions = (scope as unknown as Record<string, unknown>).functions
  if (functions === undefined || functions === null) return []
  if (!isRecord(functions)) {
    throw createScriptError(
      'flow.script_evaluation_failed',
      'Workflow script functions must be an object.',
    )
  }
  return Object.keys(functions)
}

/** Converts a service diagnostic into a bounded, source-free message. | 将服务诊断转换为有界且不含源码的消息。 */
function sanitizeDiagnostic(message: string, source: string): string | undefined {
  let text = message.split(/[\r\n]/, 1)[0] ?? ''
  text = Array.from(text)
    .map((char) => {
      const code = char.charCodeAt(0)
      return code < 32 || code === 127 ? ' ' : char
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
  const trimmedSource = source.trim()
  if (trimmedSource.length >= 4) text = text.split(trimmedSource).join('[source]')
  if (text.length > MAX_DIAGNOSTIC_CHARS) text = text.slice(0, MAX_DIAGNOSTIC_CHARS)
  return text.length > 0 ? text : undefined
}

function readIssues(value: unknown): WorkflowScriptAuditIssue[] | undefined {
  if (!Array.isArray(value)) return undefined
  const issues: WorkflowScriptAuditIssue[] = []
  for (const item of value) {
    if (!isRecord(item)) continue
    if (typeof item.code !== 'string' || typeof item.message !== 'string') continue
    const issue: WorkflowScriptAuditIssue = { code: item.code, message: item.message }
    if (typeof item.line === 'number' && Number.isFinite(item.line)) issue.line = item.line
    if (typeof item.column === 'number' && Number.isFinite(item.column)) {
      issue.column = item.column
    }
    issues.push(issue)
  }
  return issues.length > 0 ? issues : undefined
}

function readServerError(payload: unknown): ServerErrorPayload | undefined {
  if (!isRecord(payload) || !isRecord(payload.error)) return undefined
  const error = payload.error
  if (typeof error.code !== 'string' || error.code.length === 0) return undefined
  const result: ServerErrorPayload = { code: error.code }
  if (typeof error.message === 'string' && error.message.length > 0) {
    result.message = error.message
  }
  const issues = readIssues(error.issues)
  if (issues !== undefined) result.issues = issues
  return result
}

/** Maps a service response onto a value or a typed runtime error. | 将服务响应映射为值或类型化运行时错误。 */
function readEvaluationResult(status: number, payload: unknown, source: string): unknown {
  const serverError = readServerError(payload)
  // Service-owned script codes carry the most precise diagnosis and win over HTTP status.
  // 服务自有的 script 错误码诊断最精确，优先于 HTTP 状态。
  if (serverError !== undefined && serverError.code.startsWith('flow.script_')) {
    throw new WorkflowScriptError(
      serverError.code,
      serverError.issues,
      sanitizeDiagnostic(serverError.message ?? '', source),
    )
  }
  if (status === 401) {
    throw createScriptError(
      'flow.script_unauthorized',
      'Workflow script service rejected the credentials.',
    )
  }
  if (status === 429) {
    throw createScriptError('flow.script_busy', 'Workflow script service is busy; retry later.')
  }
  if (status === 400) {
    throw createScriptError(
      'flow.script_invalid_request',
      'Workflow script service rejected the request.',
    )
  }
  if (status < 200 || status >= 300) {
    throw createScriptError(
      'flow.script_service_unavailable',
      'Workflow script service is unavailable.',
    )
  }
  if (!isRecord(payload)) {
    throw createScriptError(
      'flow.script_service_unavailable',
      'Workflow script service returned an invalid response.',
    )
  }
  if (payload.ok === true) return payload.value
  if (serverError !== undefined) {
    throw new WorkflowScriptError(
      'flow.script_evaluation_failed',
      serverError.issues,
      sanitizeDiagnostic(serverError.message ?? '', source),
    )
  }
  throw createScriptError(
    'flow.script_service_unavailable',
    'Workflow script service returned an invalid response.',
  )
}

async function evaluateRemote(
  config: GoRuntimeConfig,
  source: string,
  scope: WorkflowScriptScope,
  options: WorkflowScriptEvaluateOptions,
): Promise<unknown> {
  if (typeof source !== 'string') {
    throw createScriptError('flow.script_evaluation_failed', 'Workflow script must be a string.')
  }
  if (options.signal?.aborted) {
    throw createScriptError('flow.script_aborted', 'Workflow script evaluation was aborted.')
  }
  if (typeof scope !== 'object' || scope === null) {
    throw createScriptError(
      'flow.script_evaluation_failed',
      'Workflow script scope must be an object.',
    )
  }

  const mode: WorkflowScriptMode = options.mode === 'body' ? 'body' : 'expression'
  const functionNames = readFunctionNames(scope)
  // Local preflight fails fast; the service audits the source again before evaluation.
  // 本地预审快速失败；服务在求值前会再次审计源码。
  const localAudit = auditWorkflowScript(source, mode, functionNames)
  if (!localAudit.ok) {
    throw new WorkflowScriptError('flow.script_audit_failed', localAudit.issues)
  }

  const limits = {
    timeoutMs: clampInteger(
      options.timeoutMs,
      DEFAULT_EVALUATION_TIMEOUT_MS,
      MIN_EVALUATION_TIMEOUT_MS,
      MAX_EVALUATION_TIMEOUT_MS,
    ),
    memoryMiB: clampInteger(
      options.memoryLimitMb,
      DEFAULT_EVALUATION_MEMORY_MIB,
      MIN_EVALUATION_MEMORY_MIB,
      MAX_EVALUATION_MEMORY_MIB,
    ),
  }
  const body: Record<string, unknown> = {
    source,
    mode,
    // Scope carries data only; function implementations stay on the host.
    // 作用域只携带数据；函数实现保留在宿主。
    scope: {
      iteration: scope.iteration,
      output: scope.output,
      previousOutput: scope.previousOutput,
      inputs: scope.inputs,
      config: scope.config,
    },
    functions: functionNames,
    limits,
  }
  let serialized: string
  try {
    const text = JSON.stringify(body)
    if (text === undefined) throw new Error('unserializable')
    serialized = text
  } catch {
    throw createScriptError(
      'flow.script_evaluation_failed',
      'Workflow script scope could not be serialized.',
    )
  }

  const { status, payload } = await requestJson(config, {
    method: 'POST',
    path: '/v1/evaluate',
    body: serialized,
    signal: options.signal,
    auth: true,
    timeoutCode: 'flow.script_timeout',
    unavailableCode: 'flow.script_service_unavailable',
  })
  return readEvaluationResult(status, payload, source)
}

/**
 * Creates a workflow-script runtime that delegates execution to the pure-Go Goja service.
 *
 * The local `audit` method wraps the shared acorn preflight and never touches the
 * network. `evaluate` sends source, mode, scope data, allowlisted function names and
 * limits; JavaScript host callbacks are not supported by this client, so use the
 * QuickJS runtime when host callbacks are required. Set `healthCheck: false` when the
 * service is intentionally started later; the first request will report availability.
 * 创建把执行委托给纯 Go Goja 服务的工作流脚本运行时。
 *
 * 本地 `audit` 方法包装共享的 acorn 预审，绝不访问网络。`evaluate` 发送源码、模式、
 * 作用域数据、允许的函数名与资源上限；本客户端不支持 JavaScript 宿主回调，需要宿主
 * 回调时请使用 QuickJS 运行时。若服务会延迟启动，可设置 `healthCheck: false`；
 * 首次请求会报告可用性。
 */
export async function createGoWorkflowRuntime(
  options: GoWorkflowRuntimeOptions = {},
): Promise<WorkflowScriptRuntime & { health(): Promise<GoWorkflowRuntimeHealth> }> {
  const config = normalizeOptions(options)
  const runtime: WorkflowScriptRuntime & {
    health(): Promise<GoWorkflowRuntimeHealth>
  } = {
    audit(
      source: string,
      mode: WorkflowScriptMode = 'expression',
      allowedFunctions: readonly string[] = [],
    ): WorkflowScriptAudit {
      return auditWorkflowScript(source, mode === 'body' ? 'body' : 'expression', allowedFunctions)
    },
    evaluate(
      source: string,
      scope: WorkflowScriptScope,
      evaluateOptions: WorkflowScriptEvaluateOptions = {},
    ): Promise<unknown> {
      return evaluateRemote(config, source, scope, evaluateOptions)
    },
    health(): Promise<GoWorkflowRuntimeHealth> {
      return readHealth(config)
    },
  }

  if (config.healthCheck) {
    const health = await runtime.health()
    if (!health.ok || health.engine !== 'goja') {
      throw createScriptError(
        'flow.script_service_unavailable',
        'Workflow script service health check failed.',
      )
    }
  }
  return runtime
}
