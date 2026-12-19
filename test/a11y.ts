/*
 * Shared axe-core helpers for jsdom component accessibility tests.
 * 用于 jsdom 组件可访问性测试的共享 axe-core 辅助函数。
 *
 * jsdom has no layout or paint engine, so rules that need computed geometry or
 * rendered colors are disabled. The remaining checks still cover structure,
 * roles, names and ARIA relationships, which is what these tests assert.
 * jsdom 没有布局或绘制引擎，因此禁用依赖几何与渲染颜色的规则。
 * 其余检查仍覆盖结构、角色、名称与 ARIA 关系，即本测试关注的内容。
 */
import axe from 'axe-core'

/**
 * Rules disabled because jsdom cannot evaluate them reliably.
 * 因 jsdom 无法可靠评估而禁用的规则。
 */
const JSDOM_DISABLED_RULES = {
  // No layout/paint: every element computes to transparent, so contrast is meaningless.
  // 无布局与绘制：所有元素颜色都会退化为透明，对比度没有意义。
  'color-contrast': { enabled: false },
  'color-contrast-enhanced': { enabled: false },
} as const

export interface A11yAudit {
  violations: number
  seriousOrCritical: string[]
}

function formatViolation(violation: {
  id: string
  impact?: string | null
  help: string
  nodes: Array<{ target: Array<string | string[]>; failureSummary?: string }>
}): string {
  const targets = violation.nodes
    .map((node) => {
      const selector = node.target
        .map((part) => (Array.isArray(part) ? part.join(' >>> ') : part))
        .join(' ')
      const summary = node.failureSummary?.split('\n')[0] ?? ''
      return summary ? `${selector} (${summary})` : selector
    })
    .join(', ')
  return `${violation.id} [${violation.impact ?? 'unknown'}]: ${violation.help} -> ${targets}`
}

/**
 * Runs axe on the given container and returns only blocking (serious/critical) violations.
 * 在给定容器上运行 axe，只返回阻断级（serious/critical）违规。
 */
export async function auditA11y(container: Element | Document): Promise<A11yAudit> {
  const results = await axe.run(container, { rules: JSDOM_DISABLED_RULES })
  const blocking = results.violations.filter(
    (violation) => violation.impact === 'serious' || violation.impact === 'critical',
  )
  return {
    violations: results.violations.length,
    seriousOrCritical: blocking.map(formatViolation),
  }
}

/**
 * Fails when axe reports a serious or critical violation for the container.
 * 当 axe 对容器报告 serious 或 critical 违规时失败。
 */
export async function expectNoSeriousA11yViolations(container: Element | Document): Promise<void> {
  const audit = await auditA11y(container)
  if (audit.seriousOrCritical.length > 0) {
    throw new Error(
      `Blocking accessibility violations (${audit.seriousOrCritical.length}):\n${audit.seriousOrCritical.join('\n')}`,
    )
  }
}
