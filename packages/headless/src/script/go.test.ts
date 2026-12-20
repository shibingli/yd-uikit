import { describe, expect, it } from 'vitest'
import type { WorkflowScriptScope } from '../workflow'
import { WorkflowScriptError } from './audit'
import { createGoWorkflowRuntime } from './go'
import type { GoWorkflowRuntimeOptions } from './go'

interface FetchCall {
  url: string
  init: RequestInit
}

type FetchHandler = (call: FetchCall) => Promise<Response>

function createFakeFetch(handler: FetchHandler): { fetch: typeof fetch; calls: FetchCall[] } {
  const calls: FetchCall[] = []
  const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const call: FetchCall = { url, init: init ?? {} }
    calls.push(call)
    return handler(call)
  }) as typeof fetch
  return { fetch: fakeFetch, calls }
}

function jsonResponse(payload: unknown, status = 200): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    text: async () => JSON.stringify(payload) ?? '',
  } as Response
}

function healthPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ok: true,
    engine: 'goja',
    version: '1.4.2',
    policyVersion: '2026-12-01',
    ...overrides,
  }
}

function createScope(overrides: Partial<WorkflowScriptScope> = {}): WorkflowScriptScope {
  return {
    iteration: 0,
    output: undefined,
    previousOutput: undefined,
    inputs: {},
    config: {},
    functions: {},
    ...overrides,
  }
}

function readHeaders(call: FetchCall): Record<string, string> {
  return (call.init.headers ?? {}) as Record<string, string>
}

function readBody(call: FetchCall): Record<string, unknown> {
  return JSON.parse(String(call.init.body)) as Record<string, unknown>
}

async function rejectScriptError(promise: Promise<unknown>): Promise<WorkflowScriptError> {
  try {
    await promise
  } catch (error) {
    if (error instanceof WorkflowScriptError) return error
    throw error
  }
  throw new Error('Expected the promise to reject with WorkflowScriptError.')
}

function pendingUntilAborted(signal: AbortSignal | null | undefined): Promise<Response> {
  return new Promise<Response>((_resolve, reject) => {
    const abort = (): void => reject(new Error('aborted'))
    if (signal?.aborted) {
      abort()
      return
    }
    signal?.addEventListener('abort', abort, { once: true })
  })
}

async function createRuntime(
  handler: FetchHandler,
  options: Partial<GoWorkflowRuntimeOptions> = {},
): Promise<{ runtime: Awaited<ReturnType<typeof createGoWorkflowRuntime>>; calls: FetchCall[] }> {
  const fake = createFakeFetch(handler)
  const runtime = await createGoWorkflowRuntime({
    fetch: fake.fetch,
    healthCheck: false,
    requestTimeoutMs: 5_000,
    ...options,
  })
  return { runtime, calls: fake.calls }
}

describe('createGoWorkflowRuntime health check', () => {
  it('probes /healthz by default without sending the token', async () => {
    const fake = createFakeFetch(() => Promise.resolve(jsonResponse(healthPayload())))
    const runtime = await createGoWorkflowRuntime({
      fetch: fake.fetch,
      token: 'secret-token',
    })

    expect(fake.calls).toHaveLength(1)
    const call = fake.calls[0]!
    expect(call.url).toBe('http://127.0.0.1:8787/healthz')
    expect(call.init.method).toBe('GET')
    expect(readHeaders(call).Authorization).toBeUndefined()

    await expect(runtime.health()).resolves.toEqual(healthPayload())
    expect(fake.calls).toHaveLength(2)
  })

  it('skips the probe when healthCheck is false', async () => {
    const fake = createFakeFetch(() => Promise.reject(new Error('must not be called')))
    await createGoWorkflowRuntime({ fetch: fake.fetch, healthCheck: false })
    expect(fake.calls).toHaveLength(0)
  })

  it('throws flow.script_runtime_missing when the service is unreachable', async () => {
    const fake = createFakeFetch(() => Promise.reject(new TypeError('connect ECONNREFUSED')))
    const error = await rejectScriptError(
      createGoWorkflowRuntime({ fetch: fake.fetch, requestTimeoutMs: 50 }),
    )
    expect(error.code).toBe('flow.script_runtime_missing')
    expect(error.message).not.toContain('ECONNREFUSED')
  })

  it('throws flow.script_service_unavailable for unhealthy or foreign engines', async () => {
    for (const payload of [healthPayload({ ok: false }), healthPayload({ engine: 'quickjs' })]) {
      const fake = createFakeFetch(() => Promise.resolve(jsonResponse(payload)))
      const error = await rejectScriptError(createGoWorkflowRuntime({ fetch: fake.fetch }))
      expect(error.code).toBe('flow.script_service_unavailable')
    }
  })

  it('throws flow.script_service_unavailable for malformed health responses', async () => {
    for (const response of [
      jsonResponse({ unexpected: true }),
      jsonResponse(healthPayload(), 503),
    ]) {
      const fake = createFakeFetch(() => Promise.resolve(response))
      const error = await rejectScriptError(createGoWorkflowRuntime({ fetch: fake.fetch }))
      expect(error.code).toBe('flow.script_service_unavailable')
    }
  })

  it('reports a parsed health object even when ok is false', async () => {
    const payload = healthPayload({ ok: false })
    const fake = createFakeFetch(() => Promise.resolve(jsonResponse(payload)))
    const runtime = await createGoWorkflowRuntime({ fetch: fake.fetch, healthCheck: false })
    await expect(runtime.health()).resolves.toEqual(payload)
  })

  it('maps health request timeouts to flow.script_runtime_missing', async () => {
    const fake = createFakeFetch((call) => pendingUntilAborted(call.init.signal))
    const error = await rejectScriptError(
      createGoWorkflowRuntime({ fetch: fake.fetch, requestTimeoutMs: 0 }),
    )
    expect(error.code).toBe('flow.script_runtime_missing')
  })
})

describe('createGoWorkflowRuntime options', () => {
  it('rejects non-http URLs and invalid option types', async () => {
    const cases: GoWorkflowRuntimeOptions[] = [
      { url: 'ftp://127.0.0.1:8787', healthCheck: false },
      { url: 'not a url', healthCheck: false },
      { fetch: 1 as unknown as typeof fetch, healthCheck: false },
      { token: 1 as unknown as string, healthCheck: false },
      { token: 'bad\r\nheader', healthCheck: false },
    ]
    for (const options of cases) {
      const error = await rejectScriptError(createGoWorkflowRuntime(options))
      expect(error.code).toBe('flow.script_invalid_request')
    }
  })

  it('accepts https URLs with a base path and strips trailing slashes', async () => {
    const fake = createFakeFetch(() => Promise.resolve(jsonResponse(healthPayload())))
    await createGoWorkflowRuntime({
      url: 'https://script.local:9443/api/',
      fetch: fake.fetch,
    })
    expect(fake.calls[0]?.url).toBe('https://script.local:9443/api/healthz')
  })
})

describe('createGoWorkflowRuntime audit', () => {
  it('delegates to the local acorn preflight without touching the network', async () => {
    const { runtime, calls } = await createRuntime(() =>
      Promise.reject(new Error('must not be called')),
    )

    expect(runtime.audit('functions.now()', 'expression', ['now']).ok).toBe(true)
    const missing = runtime.audit('functions.now()')
    expect(missing.ok).toBe(false)
    expect(missing.issues.some((issue) => issue.code === 'script_forbidden_function')).toBe(true)

    const forbidden = runtime.audit('eval("1")')
    expect(forbidden.ok).toBe(false)
    expect(forbidden.issues.some((issue) => issue.code === 'script_forbidden_identifier')).toBe(
      true,
    )
    expect(calls).toHaveLength(0)
  })
})

describe('createGoWorkflowRuntime evaluate', () => {
  it('posts source, scope data, function names and limits with the bearer token', async () => {
    const hostCallback = (): string => 'HOST_CALLBACK_SECRET'
    const scope = createScope({
      iteration: 2,
      output: { done: false },
      previousOutput: { count: 1 },
      inputs: { limit: 3 },
      config: { threshold: 2 },
      functions: { now: hostCallback, lookup: () => 'x' },
    })
    const { runtime, calls } = await createRuntime(
      () => Promise.resolve(jsonResponse({ ok: true, value: true })),
      { url: 'http://script.local:9000/base/', token: 'secret-token' },
    )

    await expect(
      runtime.evaluate('return functions.now() > inputs.limit', scope, {
        mode: 'body',
        timeoutMs: 1500,
        memoryLimitMb: 8,
      }),
    ).resolves.toBe(true)

    expect(calls).toHaveLength(1)
    const call = calls[0]!
    expect(call.url).toBe('http://script.local:9000/base/v1/evaluate')
    expect(call.init.method).toBe('POST')
    const headers = readHeaders(call)
    expect(headers.Authorization).toBe('Bearer secret-token')
    expect(headers['Content-Type']).toBe('application/json')

    const body = readBody(call)
    expect(body.source).toBe('return functions.now() > inputs.limit')
    expect(body.mode).toBe('body')
    expect(body.scope).toEqual({
      iteration: 2,
      output: { done: false },
      previousOutput: { count: 1 },
      inputs: { limit: 3 },
      config: { threshold: 2 },
    })
    expect(body.scope).not.toHaveProperty('functions')
    expect(body.functions).toEqual(['now', 'lookup'])
    expect(body.limits).toEqual({ timeoutMs: 1500, memoryMiB: 8 })
    // Implementations stay on the host; only names cross the wire.
    expect(JSON.stringify(body)).not.toContain('HOST_CALLBACK_SECRET')
  })

  it('uses expression mode and default limits when options are omitted', async () => {
    const { runtime, calls } = await createRuntime(() =>
      Promise.resolve(jsonResponse({ ok: true, value: { matched: true } })),
    )

    await expect(
      runtime.evaluate('inputs.limit > 1', createScope({ inputs: { limit: 2 } })),
    ).resolves.toEqual({ matched: true })

    const body = readBody(calls[0]!)
    expect(body.mode).toBe('expression')
    expect(body.functions).toEqual([])
    expect(body.limits).toEqual({ timeoutMs: 500, memoryMiB: 16 })
  })

  it('throws server flow.script_ codes with issues and sanitized messages', async () => {
    const issues = [
      { code: 'script_forbidden_identifier', message: 'Forbidden identifier.', line: 1, column: 1 },
    ]
    const { runtime } = await createRuntime(() =>
      Promise.resolve(
        jsonResponse({
          ok: false,
          error: {
            code: 'flow.script_audit_failed',
            message: 'The service rejected the source.',
            issues,
          },
        }),
      ),
    )

    const error = await rejectScriptError(runtime.evaluate('true', createScope()))
    expect(error.code).toBe('flow.script_audit_failed')
    expect(error.issues).toEqual(issues)
    expect(error.message).toBe('The service rejected the source.')
  })

  it('maps non-flow server error codes to flow.script_evaluation_failed', async () => {
    const { runtime } = await createRuntime(() =>
      Promise.resolve(
        jsonResponse({ ok: false, error: { code: 'internal_error', message: 'boom' } }),
      ),
    )
    const error = await rejectScriptError(runtime.evaluate('true', createScope()))
    expect(error.code).toBe('flow.script_evaluation_failed')
  })

  it('maps HTTP statuses to script error codes', async () => {
    const cases: Array<[number, string]> = [
      [401, 'flow.script_unauthorized'],
      [429, 'flow.script_busy'],
      [400, 'flow.script_invalid_request'],
      [503, 'flow.script_service_unavailable'],
    ]
    for (const [status, code] of cases) {
      const { runtime } = await createRuntime(() => Promise.resolve(jsonResponse({}, status)))
      const error = await rejectScriptError(runtime.evaluate('true', createScope()))
      expect(error.code).toBe(code)
    }
  })

  it('maps HTTP statuses even when the error body is not JSON', async () => {
    const fake = createFakeFetch(() =>
      Promise.resolve({
        status: 401,
        ok: false,
        text: async () => 'Unauthorized',
      } as Response),
    )
    const runtime = await createGoWorkflowRuntime({
      fetch: fake.fetch,
      healthCheck: false,
      requestTimeoutMs: 5_000,
    })
    const error = await rejectScriptError(runtime.evaluate('true', createScope()))
    expect(error.code).toBe('flow.script_unauthorized')
  })

  it('preserves a flow.script_ code returned with HTTP 400', async () => {
    const { runtime } = await createRuntime(() =>
      Promise.resolve(
        jsonResponse(
          { ok: false, error: { code: 'flow.script_audit_failed', message: 'bad' } },
          400,
        ),
      ),
    )
    const error = await rejectScriptError(runtime.evaluate('true', createScope()))
    expect(error.code).toBe('flow.script_audit_failed')
  })

  it('maps network failures to flow.script_service_unavailable', async () => {
    const { runtime } = await createRuntime(() =>
      Promise.reject(new TypeError('connect ECONNREFUSED')),
    )
    const error = await rejectScriptError(
      runtime.evaluate('true', createScope({ inputs: { secret: 'SCOPE_SECRET_MARKER' } })),
    )
    expect(error.code).toBe('flow.script_service_unavailable')
    expect(error.message).not.toContain('ECONNREFUSED')
    expect(error.message).not.toContain('SCOPE_SECRET_MARKER')
  })

  it('maps request timeouts to flow.script_timeout', async () => {
    const { runtime } = await createRuntime((call) => pendingUntilAborted(call.init.signal), {
      requestTimeoutMs: 0,
    })
    const error = await rejectScriptError(runtime.evaluate('true', createScope()))
    expect(error.code).toBe('flow.script_timeout')
  })

  it('maps external aborts to flow.script_aborted', async () => {
    const fake = createFakeFetch((call) => pendingUntilAborted(call.init.signal))
    const runtime = await createGoWorkflowRuntime({
      fetch: fake.fetch,
      healthCheck: false,
      requestTimeoutMs: 5_000,
    })
    const controller = new AbortController()
    const pending = runtime.evaluate('true', createScope(), { signal: controller.signal })
    expect(fake.calls).toHaveLength(1)
    controller.abort()
    const error = await rejectScriptError(pending)
    expect(error.code).toBe('flow.script_aborted')
  })

  it('rejects an already aborted signal without calling fetch', async () => {
    const { runtime, calls } = await createRuntime(() =>
      Promise.resolve(jsonResponse({ ok: true, value: true })),
    )
    const controller = new AbortController()
    controller.abort()
    const error = await rejectScriptError(
      runtime.evaluate('true', createScope(), { signal: controller.signal }),
    )
    expect(error.code).toBe('flow.script_aborted')
    expect(calls).toHaveLength(0)
  })

  it('fails the local preflight before sending rejected source', async () => {
    const { runtime, calls } = await createRuntime(() =>
      Promise.resolve(jsonResponse({ ok: true, value: true })),
    )
    const error = await rejectScriptError(runtime.evaluate('eval("1")', createScope()))
    expect(error.code).toBe('flow.script_audit_failed')
    expect(error.issues?.some((issue) => issue.code === 'script_forbidden_identifier')).toBe(true)
    expect(calls).toHaveLength(0)
  })

  it('never echoes source text in transport or service diagnostics', async () => {
    const source = 'inputs.secret === "PRIVATE_SOURCE_MARKER"'

    const network = await createRuntime(() => Promise.reject(new TypeError('connect failed')))
    const networkError = await rejectScriptError(network.runtime.evaluate(source, createScope()))
    expect(networkError.message).not.toContain('PRIVATE_SOURCE_MARKER')

    const server = await createRuntime(() =>
      Promise.resolve(
        jsonResponse({
          ok: false,
          error: {
            code: 'flow.script_evaluation_failed',
            message: `Evaluation failed for ${source}`,
          },
        }),
      ),
    )
    const serverError = await rejectScriptError(server.runtime.evaluate(source, createScope()))
    expect(serverError.code).toBe('flow.script_evaluation_failed')
    expect(serverError.message).not.toContain('PRIVATE_SOURCE_MARKER')
    expect(serverError.message).toContain('[source]')
  })
})
