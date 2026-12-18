/*
 * CSP-safe style directive. Dynamic styles are applied through the CSSOM after mount,
 * so SSR output never contains an inline `style` attribute.
 * CSP 安全样式指令。动态样式在挂载后通过 CSSOM 应用，SSR 输出不包含内联 `style` 属性。
 */
import type { CSSProperties, Directive } from 'vue'

type StyleObject = CSSProperties | Record<string, string | number | null | undefined>

const applied = new WeakMap<HTMLElement, Set<string>>()

function propertyName(key: string): string {
  if (key.startsWith('--')) return key
  return key.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`)
}

function applyStyle(element: HTMLElement, value: StyleObject | undefined): void {
  const next = (value ?? {}) as Record<string, string | number | null | undefined>
  const previous = applied.get(element) ?? new Set<string>()
  for (const key of previous) {
    if (!(key in next)) element.style.removeProperty(propertyName(key))
  }
  const active = new Set<string>()
  for (const [key, raw] of Object.entries(next)) {
    if (raw === null || raw === undefined || raw === '') {
      element.style.removeProperty(propertyName(key))
      continue
    }
    element.style.setProperty(propertyName(key), String(raw))
    active.add(key)
  }
  applied.set(element, active)
}

/**
 * Applies style objects via CSSOM; returns no SSR props so server HTML stays CSP-clean.
 * 通过 CSSOM 应用样式对象；不返回 SSR 属性，确保服务端 HTML 不含内联样式。
 */
export const vYdStyle: Directive<HTMLElement, StyleObject | undefined> = {
  mounted(element, binding) {
    applyStyle(element, binding.value)
  },
  updated(element, binding) {
    applyStyle(element, binding.value)
  },
  unmounted(element) {
    applied.delete(element)
  },
  getSSRProps() {
    return {}
  },
}