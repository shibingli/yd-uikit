import { beforeAll, describe, expect, it } from 'vitest'
import type { WorkflowScriptRuntime, WorkflowScriptScope } from '../workflow'
import { WorkflowScriptError } from './audit'
import { createQuickJsWorkflowRuntime } from './quickjs'

function createScope(): WorkflowScriptScope {
  return {
    iteration: 2,
    output: { done: false, count: 4 },
    previousOutput: { count: 3 },
    inputs: { limit: 5, name: 'job' },
    config: { threshold: 2 },
    functions: {},
  }
}

async function rejectCode(promise: Promise<unknown>): Promise<string> {
  try {
    await promise
  } catch (error) {
    expect(error).toBeInstanceOf(WorkflowScriptError)
    return (error as WorkflowScriptError).code
  }
  throw new Error('expected evaluation to reject')
}

describe('QuickJS workflow script runtime', () => {
  let runtime: WorkflowScriptRuntime

  beforeAll(async () => {
    runtime = await createQuickJsWorkflowRuntime()
  })

  it('evaluates boolean expressions', async () => {
    await expect(runtime.evaluate('inputs.limit > 2 && !output.done', createScope())).resolves.toBe(true)
    await expect(runtime.evaluate('inputs.limit < 2', createScope())).resolves.toBe(false)
  })

  it('calls top-level arrow functions with the workflow scope', async () => {
    await expect(runtime.evaluate('(scope) => scope.inputs.limit === 5', createScope())).resolves.toBe(true)
    await expect(
      runtime.evaluate('(scope) => ({ iteration: scope.iteration, label: scope.inputs.name })', createScope()),
    ).resolves.toEqual({ iteration: 2, label: 'job' })
  })

  it('executes body mode with return and scope globals', async () => {
    await expect(runtime.evaluate('return inputs.limit + config.threshold', createScope(), { mode: 'body' })).resolves.toBe(7)
    await expect(
      runtime.evaluate('[iteration, output.count, previousOutput.count, inputs.name, config.threshold]', createScope()),
    ).resolves.toEqual([2, 4, 3, 'job', 2])
  })

  it('returns cloned JSON-like objects', async () => {
    const scope = createScope()
    const result = await runtime.evaluate('({ nested: { value: inputs.limit } })', scope)
    expect(result).toEqual({ nested: { value: 5 } })
    expect(result).not.toBe(scope.inputs)
  })

  it('passes JSON arguments to host functions and returns JSON results', async () => {
    let received: unknown
    const scope = createScope()
    scope.functions = {
      capture(value: unknown) {
        received = value
        return { ok: true, count: 3 }
      },
      add(left: unknown, right: unknown) {
        return Number(left) + Number(right)
      },
    }
    await expect(runtime.evaluate('functions.capture(inputs)', createScope())).rejects.toMatchObject({
      code: 'flow.script_audit_failed',
    })
    const captured = await runtime.evaluate('functions.capture(inputs)', scope)
    expect(captured).toEqual({ ok: true, count: 3 })
    expect(received).toEqual({ limit: 5, name: 'job' })
    expect(received).not.toBe(scope.inputs)
    await expect(runtime.evaluate('functions.add(inputs.limit, config.threshold)', scope)).resolves.toBe(7)
  })

  it('rejects unknown host functions during audit', async () => {
    const error = await runtime
      .evaluate('functions.missing()', createScope())
      .catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(WorkflowScriptError)
    if (error instanceof WorkflowScriptError) {
      expect(error.code).toBe('flow.script_audit_failed')
      expect(error.issues?.some((issue) => issue.code === 'script_forbidden_function')).toBe(true)
    }
  })

  it('enforces the host call budget', async () => {
    const budgetRuntime = await createQuickJsWorkflowRuntime({ maxHostCalls: 2, timeoutMs: 1000 })
    let calls = 0
    const scope = createScope()
    scope.functions = {
      bump() {
        calls += 1
        return calls
      },
    }
    await expect(
      budgetRuntime.evaluate('functions.bump() + functions.bump() + functions.bump()', scope),
    ).rejects.toMatchObject({ code: 'flow.script_function_budget' })
    expect(calls).toBe(2)
  })

  it('stops runaway scripts at the deadline', async () => {
    const code = await rejectCode(
      runtime.evaluate('while(true){}', createScope(), { mode: 'body', timeoutMs: 50 }),
    )
    expect(code).toBe('flow.script_timeout')
  })

  it('honors a pre-aborted signal', async () => {
    const controller = new AbortController()
    controller.abort()
    const code = await rejectCode(
      runtime.evaluate('true', createScope(), { signal: controller.signal }),
    )
    expect(code).toBe('flow.script_aborted')
  })

  it('interrupts a running script when the signal aborts from a host call', async () => {
    const controller = new AbortController()
    const scope = createScope()
    scope.functions = {
      stop() {
        controller.abort()
        return undefined
      },
    }
    const code = await rejectCode(
      runtime.evaluate('while(true){ functions.stop() }', scope, {
        mode: 'body',
        signal: controller.signal,
        timeoutMs: 5000,
      }),
    )
    expect(code).toBe('flow.script_aborted')
  })

  it('fails deterministically when the memory limit is exceeded', async () => {
    const code = await rejectCode(
      runtime.evaluate(
        'new Array(10000000).fill(1)',
        createScope(),
        { mode: 'body', memoryLimitMb: 2, timeoutMs: 1000 },
      ),
    )
    expect(code).toBe('flow.script_memory_limit')
  })

  it('maps stack exhaustion to the memory limit code', async () => {
    const code = await rejectCode(
      runtime.evaluate('function dive() { return dive() } return dive()', createScope(), {
        mode: 'body',
        timeoutMs: 1000,
      }),
    )
    expect(code).toBe('flow.script_memory_limit')
  })

  it('rejects function results from conditions', async () => {
    const code = await rejectCode(
      runtime.evaluate('return function () { return 1 }', createScope(), { mode: 'body' }),
    )
    expect(code).toBe('flow.script_evaluation_failed')
  })

  it('does not echo guest error text in failure messages', async () => {
    let message = ''
    try {
      await runtime.evaluate('throw new Error("PRIVATE_MARKER_VALUE")', createScope(), {
        mode: 'body',
      })
    } catch (error) {
      message = (error as Error).message
    }
    expect(message).toBe('flow.script_evaluation_failed')
    expect(message).not.toContain('PRIVATE_MARKER_VALUE')
  })

  it('does not expose host globals', async () => {
    for (const name of ['globalThis', 'document', 'fetch', 'process', 'window']) {
      const audit = runtime.audit(`typeof ${name}`)
      expect(audit.ok, `expected ${name} to be rejected`).toBe(false)
      expect(audit.issues.some((issue) => issue.code === 'script_forbidden_identifier')).toBe(true)
    }
  })

  it('honors Date and RegExp intrinsics', async () => {
    await expect(runtime.evaluate('new Date(0).getTime()', createScope())).resolves.toBe(0)
    await expect(runtime.evaluate('/ab+c/.test("abbbc")', createScope())).resolves.toBe(true)

    const noDate = await createQuickJsWorkflowRuntime({ allowDate: false })
    await expect(noDate.evaluate('typeof Date', createScope())).resolves.toBe('undefined')

    const noRegExp = await createQuickJsWorkflowRuntime({ allowRegExp: false })
    await expect(noRegExp.evaluate('typeof RegExp', createScope())).resolves.toBe('undefined')
  })

  it('audits through the runtime interface', () => {
    expect(runtime.audit('functions.now()', 'expression', ['now']).ok).toBe(true)
    expect(runtime.audit('functions.now()').ok).toBe(false)
    expect(runtime.audit('a'.repeat(10_001)).issues[0]?.code).toBe('script_too_long')
  })

  it('enforces the result size cap', async () => {
    const small = await createQuickJsWorkflowRuntime({ maxResultBytes: 16 })
    const code = await rejectCode(small.evaluate('"x".repeat(1000)', createScope()))
    expect(code).toBe('flow.script_evaluation_failed')
  })

  it('rejects async host functions and non-JSON scope data', async () => {
    const asyncScope = createScope()
    asyncScope.functions = { wait: async () => 1 }
    const asyncCode = await rejectCode(runtime.evaluate('functions.wait()', asyncScope))
    expect(asyncCode).toBe('flow.script_evaluation_failed')

    const bigintScope = createScope()
    bigintScope.inputs = { value: BigInt(1) }
    const bigintCode = await rejectCode(runtime.evaluate('true', bigintScope))
    expect(bigintCode).toBe('flow.script_evaluation_failed')

    const circularScope = createScope()
    const circular: Record<string, unknown> = {}
    circular.self = circular
    circularScope.inputs = circular
    const circularCode = await rejectCode(runtime.evaluate('true', circularScope))
    expect(circularCode).toBe('flow.script_evaluation_failed')
  })

  it('stays reusable across many evaluations', async () => {
    const results: unknown[] = []
    for (let iteration = 0; iteration < 12; iteration += 1) {
      const scope = createScope()
      scope.iteration = iteration
      results.push(await runtime.evaluate('return iteration', scope, { mode: 'body' }))
    }
    expect(results).toEqual(Array.from({ length: 12 }, (_value, index) => index))
  })
})