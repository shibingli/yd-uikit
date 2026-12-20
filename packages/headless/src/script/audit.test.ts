import { describe, expect, it } from 'vitest'
import {
  auditWorkflowScript,
  WORKFLOW_SCRIPT_AUDIT_LIMITS,
  WorkflowScriptError,
} from './audit'

describe('workflow script audit', () => {
  it('accepts plain expressions, arrows, bodies and modern syntax', () => {
    expect(auditWorkflowScript('inputs.limit > 2 && !output.done').ok).toBe(true)
    expect(auditWorkflowScript('(scope) => scope.inputs.limit > 1').ok).toBe(true)
    expect(auditWorkflowScript('return inputs.limit > config.threshold', 'body').ok).toBe(true)
    expect(auditWorkflowScript('inputs?.values?.[0] ?? 0').ok).toBe(true)
    expect(auditWorkflowScript('`total:${inputs.limit}`').ok).toBe(true)
    expect(auditWorkflowScript('/\\d+/.test(String(inputs.limit))').ok).toBe(true)
    expect(auditWorkflowScript('class Marker { constructor(value) { const copy = value } } return true', 'body').ok).toBe(
      true,
    )
    expect(auditWorkflowScript('({constructor(){}})', 'expression').ok).toBe(true)
  })

  it('counts visited nodes for accepted scripts', () => {
    const audit = auditWorkflowScript('1 + 2 * 3')
    expect(audit.ok).toBe(true)
    expect(audit.issues).toEqual([])
    expect(audit.nodes).toBeGreaterThan(0)
  })

  it('rejects dynamic import and other forbidden syntax', () => {
    const cases: Array<[string, string?]> = [
      ["import('module')", undefined],
      ['with (inputs) { limit = 1 }', 'body'],
      ['debugger', 'body'],
      ['function f() { return new.target }', 'body'],
      ['function* g() { yield 1 }', 'body'],
      ['async function f() { await 1 }', 'body'],
      ['return this', 'body'],
    ]
    for (const [source, mode] of cases) {
      const audit = auditWorkflowScript(source, mode === 'body' ? 'body' : 'expression')
      expect(audit.ok).toBe(false)
      expect(audit.issues.some((issue) => issue.code === 'script_forbidden_syntax')).toBe(true)
    }
  })

  it('rejects forbidden host identifiers and argument objects', () => {
    for (const name of ['eval', 'Function', 'globalThis', 'document', 'fetch', 'process', 'require']) {
      const audit = auditWorkflowScript(`${name}('x')`)
      expect(audit.ok).toBe(false)
      expect(audit.issues.some((issue) => issue.code === 'script_forbidden_identifier')).toBe(true)
    }
    const argumentsAudit = auditWorkflowScript('function f() { return arguments[0] } return f(1)', 'body')
    expect(argumentsAudit.issues.some((issue) => issue.code === 'script_forbidden_identifier')).toBe(true)
  })

  it('rejects prototype-like member access, including computed strings', () => {
    for (const source of [
      'inputs.constructor',
      'inputs.prototype',
      'inputs.__proto__',
      "inputs['constructor']",
      'inputs[`prototype`]',
    ]) {
      const audit = auditWorkflowScript(source)
      expect(audit.ok).toBe(false)
      expect(audit.issues.some((issue) => issue.code === 'script_forbidden_member')).toBe(true)
    }
  })

  it('allows safe constructors and rejects every other constructor', () => {
    const safe = [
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
    ]
    for (const name of safe) {
      const audit = auditWorkflowScript(`new ${name}()`)
      expect(audit.ok, `expected ${name} to be allowed`).toBe(true)
    }
    for (const source of ['new Proxy({}, {})', 'new Function("return 1")', 'new XMLHttpRequest()']) {
      const audit = auditWorkflowScript(source)
      expect(audit.ok).toBe(false)
      expect(audit.issues.some((issue) => issue.code === 'script_forbidden_new')).toBe(true)
    }
  })

  it('enforces the host function allowlist', () => {
    const rejected = auditWorkflowScript('functions.missing()')
    expect(rejected.ok).toBe(false)
    expect(rejected.issues.some((issue) => issue.code === 'script_forbidden_function')).toBe(true)

    const accepted = auditWorkflowScript('functions.now()', 'expression', ['now'])
    expect(accepted.ok).toBe(true)

    expect(auditWorkflowScript('scope.functions.now()', 'expression', ['now']).ok).toBe(true)
    expect(auditWorkflowScript('scope.functions.missing()', 'expression', ['now']).ok).toBe(false)
    expect(auditWorkflowScript('now()', 'expression', ['now']).ok).toBe(false)

    const optional = auditWorkflowScript('functions?.now?.()', 'expression', ['now'])
    expect(optional.ok).toBe(true)
  })

  it('enforces source length, node and nesting caps', () => {
    const tooLong = auditWorkflowScript('a'.repeat(WORKFLOW_SCRIPT_AUDIT_LIMITS.sourceLength + 1))
    expect(tooLong.ok).toBe(false)
    expect(tooLong.issues[0]?.code).toBe('script_too_long')

    const tooManyNodes = auditWorkflowScript('0;'.repeat(2500), 'body')
    expect(tooManyNodes.ok).toBe(false)
    expect(tooManyNodes.issues.some((issue) => issue.code === 'script_too_complex')).toBe(true)

    const tooDeep = auditWorkflowScript(`${'!'.repeat(80)}true`)
    expect(tooDeep.ok).toBe(false)
    expect(tooDeep.issues.some((issue) => issue.code === 'script_too_complex')).toBe(true)
  })

  it('reports parse errors with a location and a fixed message', () => {
    const audit = auditWorkflowScript('1 +')
    expect(audit.ok).toBe(false)
    expect(audit.issues[0]?.code).toBe('script_parse_error')
    expect(audit.issues[0]?.line).toBe(1)
    expect(typeof audit.issues[0]?.column).toBe('number')

    const trailing = auditWorkflowScript('1; 2')
    expect(trailing.ok).toBe(false)
    expect(trailing.issues[0]?.code).toBe('script_parse_error')
  })

  it('reports issue line and column without echoing source text', () => {
    const source = 'const PRIVATE_MARKER_VALUE = 1;\neval(PRIVATE_MARKER_VALUE)'
    const audit = auditWorkflowScript(source, 'body')
    expect(audit.ok).toBe(false)
    const identifierIssue = audit.issues.find((issue) => issue.code === 'script_forbidden_identifier')
    expect(identifierIssue?.line).toBe(2)
    expect(typeof identifierIssue?.column).toBe('number')
    expect(JSON.stringify(audit.issues)).not.toContain('PRIVATE_MARKER_VALUE')
    expect(JSON.stringify(audit.issues)).not.toContain('eval(')
  })

  it('exposes a typed error with code and issues', () => {
    const error = new WorkflowScriptError('flow.script_audit_failed', [
      { code: 'script_parse_error', message: 'Workflow script could not be parsed.' },
    ])
    expect(error).toBeInstanceOf(Error)
    expect(error.name).toBe('WorkflowScriptError')
    expect(error.code).toBe('flow.script_audit_failed')
    expect(error.issues?.[0]?.code).toBe('script_parse_error')
  })
})