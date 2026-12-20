import { describe, expect, it } from 'vitest'
import {
  compileWorkflowExpression,
  evaluateWorkflowExpression,
  WORKFLOW_EXPRESSION_LIMITS,
  type WorkflowExpressionScope,
} from './workflowExpression'

const scope: WorkflowExpressionScope = {
  iteration: 2,
  output: {
    count: 4,
    done: false,
    name: '  Completed  ',
    items: ['alpha', 'beta'],
    nested: { value: 7 },
  },
  previousOutput: { count: 3 },
  inputs: { limit: 5, values: [1, 2, 3], label: 'job' },
  config: { threshold: 2 },
}

describe('workflow expression engine', () => {
  it('reads scope roots and unqualified inputs', () => {
    expect(evaluateWorkflowExpression('iteration', scope)).toBe(2)
    expect(evaluateWorkflowExpression('limit', scope)).toBe(5)
    expect(evaluateWorkflowExpression('output.count', scope)).toBe(4)
    expect(evaluateWorkflowExpression('previousOutput.count', scope)).toBe(3)
    expect(evaluateWorkflowExpression('config.threshold', scope)).toBe(2)
  })

  it('evaluates arithmetic with standard precedence', () => {
    expect(evaluateWorkflowExpression('1 + 2 * 3', scope)).toBe(7)
    expect(evaluateWorkflowExpression('(1 + 2) * 3', scope)).toBe(9)
    expect(evaluateWorkflowExpression('iteration * 2 + 1', scope)).toBe(5)
    expect(evaluateWorkflowExpression('10 % 4', scope)).toBe(2)
    expect(evaluateWorkflowExpression('-iteration + 4', scope)).toBe(2)
    expect(evaluateWorkflowExpression('5 / 2', scope)).toBe(2.5)
  })

  it('coerces numeric strings for arithmetic but not for concatenation', () => {
    expect(evaluateWorkflowExpression("'3' - 1", scope)).toBe(2)
    expect(evaluateWorkflowExpression("output.name + '!'", scope)).toBe('  Completed  !')
  })

  it('supports comparisons, boolean logic and ternary', () => {
    expect(evaluateWorkflowExpression('iteration < 3 && output.count >= 4', scope)).toBe(true)
    expect(evaluateWorkflowExpression('iteration > 3 || output.done', scope)).toBe(false)
    expect(evaluateWorkflowExpression('!output.done', scope)).toBe(true)
    expect(evaluateWorkflowExpression('iteration === 2 ? "yes" : "no"', scope)).toBe('yes')
  })

  it('short-circuits so the unused branch cannot raise', () => {
    expect(evaluateWorkflowExpression("false && (1 / 'x')", scope)).toBe(false)
    expect(evaluateWorkflowExpression("true || (1 / 'x')", scope)).toBe(true)
    expect(evaluateWorkflowExpression("null ?? 'fallback'", scope)).toBe('fallback')
  })

  it('supports array and string indexing, length and safe methods', () => {
    expect(evaluateWorkflowExpression('inputs.values[0]', scope)).toBe(1)
    expect(evaluateWorkflowExpression('inputs.values.length', scope)).toBe(3)
    expect(evaluateWorkflowExpression("output.items.includes('beta')", scope)).toBe(true)
    expect(evaluateWorkflowExpression('output.items.indexOf("missing")', scope)).toBe(-1)
    expect(evaluateWorkflowExpression("output.items.join('-')", scope)).toBe('alpha-beta')
    expect(
      evaluateWorkflowExpression("output.name.trim().toLowerCase() === 'completed'", scope),
    ).toBe(true)
    expect(evaluateWorkflowExpression("output.name.trim().startsWith('Comp')", scope)).toBe(true)
    expect(evaluateWorkflowExpression("output['count']", scope)).toBe(4)
  })

  it('supports nullable paths and optional calls', () => {
    expect(evaluateWorkflowExpression('output.missing.deep', scope)).toBeUndefined()
    expect(evaluateWorkflowExpression('output?.missing?.value ?? 0', scope)).toBe(0)
    expect(evaluateWorkflowExpression('output?.name?.trim()', scope)).toBe('Completed')
  })

  it('propagates optional-chain short circuits through calls and nesting', () => {
    const nullishOutput: WorkflowExpressionScope = { ...scope, output: null }
    // A nullish link short-circuits every later member, index and call link.
    // 空链会短路其后的成员、索引与调用链路。
    expect(evaluateWorkflowExpression('output?.a.b.c', { ...scope, output: {} })).toBeUndefined()
    expect(evaluateWorkflowExpression('output?.items.at(0)', nullishOutput)).toBeUndefined()
    expect(evaluateWorkflowExpression('output?.items[0].toString()', nullishOutput)).toBeUndefined()
    expect(
      evaluateWorkflowExpression('output?.items[0].toLowerCase().length', nullishOutput),
    ).toBeUndefined()
    expect(
      evaluateWorkflowExpression('output.items?.[0].toLowerCase()', {
        ...scope,
        output: { items: null },
      }),
    ).toBeUndefined()
    // A short-circuited chain must also skip argument evaluation. | 短路的链同样跳过参数求值。
    expect(
      evaluateWorkflowExpression('output?.items.at(Number(Math))', nullishOutput),
    ).toBeUndefined()
    // Live optional chains still dispatch whitelisted methods. | 未短路时仍调用白名单方法。
    expect(evaluateWorkflowExpression('output?.items.at(0)', scope)).toBe('alpha')
  })

  it('keeps non-optional calls on undefined invalid', () => {
    expect(() => evaluateWorkflowExpression('output.missing.trim()', scope)).toThrow(
      'flow.loop_condition_invalid',
    )
    // Parentheses end the optional chain, so the following call is unguarded.
    // 括号终止可选链，其后的调用不再受保护。
    expect(() =>
      evaluateWorkflowExpression('(output?.name).trim()', { ...scope, output: null }),
    ).toThrow('flow.loop_condition_invalid')
  })

  it('normalizes native runtime failures to the invalid-expression error', () => {
    expect(() => evaluateWorkflowExpression('Number(Math)', scope)).toThrow(
      'flow.loop_condition_invalid',
    )
    expect(() => evaluateWorkflowExpression('(1.5).toFixed(101)', scope)).toThrow(
      'flow.loop_condition_invalid',
    )
    expect(() =>
      evaluateWorkflowExpression("output.items.join('-')", {
        ...scope,
        output: { items: [Symbol('item')] },
      }),
    ).toThrow('flow.loop_condition_invalid')
  })

  it('supports a small pure Math namespace', () => {
    expect(evaluateWorkflowExpression('Math.ceil(iteration / 2)', scope)).toBe(1)
    expect(evaluateWorkflowExpression('Math.max(iteration, output.count)', scope)).toBe(4)
    expect(evaluateWorkflowExpression('Math.min(1, 2, 3)', scope)).toBe(1)
  })

  it('rejects arbitrary code, unknown calls and prototype access', () => {
    expect(() => evaluateWorkflowExpression("eval('1 + 1')", scope)).toThrow(
      'flow.loop_condition_invalid',
    )
    expect(() => evaluateWorkflowExpression('output.constructor', scope)).not.toThrow()
    expect(evaluateWorkflowExpression('output.constructor', scope)).toBeUndefined()
    expect(evaluateWorkflowExpression('output.__proto__', scope)).toBeUndefined()
    expect(() => evaluateWorkflowExpression('output.execute()', scope)).toThrow(
      'flow.loop_condition_invalid',
    )
    expect(() => evaluateWorkflowExpression('(output.name)()', scope)).toThrow(
      'flow.loop_condition_invalid',
    )
  })

  it('rejects malformed and oversized expressions', () => {
    expect(() => evaluateWorkflowExpression('iteration <', scope)).toThrow(
      'flow.loop_condition_invalid',
    )
    expect(() => evaluateWorkflowExpression('iteration = = 1', scope)).toThrow(
      'flow.loop_condition_invalid',
    )
    expect(() =>
      evaluateWorkflowExpression(`1${' + 1'.repeat(WORKFLOW_EXPRESSION_LIMITS.tokens)}`, scope),
    ).toThrow('flow.loop_condition_invalid')
    expect(() => evaluateWorkflowExpression(`${'('.repeat(60)}1${')'.repeat(60)}`, scope)).toThrow(
      'flow.loop_condition_invalid',
    )
    expect(() => evaluateWorkflowExpression(`'${'a'.repeat(3000)}'`, scope)).toThrow(
      'flow.loop_condition_invalid',
    )
  })

  it('compiles once for repeated loop evaluation', () => {
    const compiled = compileWorkflowExpression('iteration < inputs.limit')
    expect(compiled(scope)).toBe(true)
    expect(compiled({ ...scope, iteration: 5 })).toBe(false)
  })
})
