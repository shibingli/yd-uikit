/*
 * CSP-safe dynamic styles for React components.
 * React 组件的 CSP 安全动态样式。
 *
 * Strict CSP with `style-src-attr 'none'` blocks inline `style` attributes, so
 * dynamic values are written through the CSSOM after mount. Server rendering and
 * the first client render emit no style attribute at all; layout effects apply the
 * values before paint to avoid flicker.
 * 严格 CSP 的 `style-src-attr 'none'` 会拦截内联 `style` 属性，因此动态值在挂载后
 * 通过 CSSOM 写入。服务端渲染与客户端首帧不输出 style 属性；布局副作用在绘制前
 * 应用数值以避免闪烁。
 */
import { useEffect, useLayoutEffect, type RefObject } from 'react'

export type YdStyleValue = string | number | null | undefined

export interface YdStyleMap {
  readonly [property: string]: YdStyleValue
}

/*
 * React 19 no longer warns for useLayoutEffect during server rendering, but the
 * React 18 runtime supported by this package does. Fall back to useEffect on the
 * server so server rendering stays warning-free.
 * React 19 服务端渲染不再对 useLayoutEffect 告警，但本包支持的 React 18 仍会。
 * 服务端退回 useEffect，保证服务端渲染无告警。
 */
export const useYdIsomorphicLayoutEffect =
  typeof window === 'undefined' ? useEffect : useLayoutEffect

/*
 * Track the properties owned by this utility per element, so removed values can be
 * cleared on updates without touching styles set by other code.
 * 按元素记录本工具写入的属性，更新时清理已移除的值，同时不影响其他代码设置的样式。
 */
const appliedProperties = new WeakMap<HTMLElement, Set<string>>()

function toCssPropertyName(property: string): string {
  if (property.startsWith('--')) return property
  return property.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
}

function toCssValue(value: string | number): string {
  return typeof value === 'number' ? String(value) : value
}

/*
 * Apply a style map through CSSOM. Passing null/undefined removes properties
 * previously written by this helper. Numbers are written as unitless CSS values;
 * callers append px when the property requires a length.
 * 通过 CSSOM 应用样式表。传入 null/undefined 会移除本工具此前写入的属性。
 * 数字按无单位值写入；需要长度的属性由调用方追加 px。
 */
export function applyYdStyle(
  element: HTMLElement | null,
  style: YdStyleMap | null | undefined,
): void {
  if (!element) return
  const previous = appliedProperties.get(element)
  const next = new Set<string>()
  for (const [name, raw] of Object.entries(style ?? {})) {
    if (raw === null || raw === undefined) continue
    const property = toCssPropertyName(name)
    const value = toCssValue(raw)
    if (value === '') {
      element.style.removeProperty(property)
      continue
    }
    next.add(property)
    if (element.style.getPropertyValue(property) !== value) {
      element.style.setProperty(property, value)
    }
  }
  if (previous) {
    for (const property of previous) {
      if (!next.has(property)) element.style.removeProperty(property)
    }
  }
  if (next.size > 0) appliedProperties.set(element, next)
  else appliedProperties.delete(element)
}

/*
 * Apply dynamic styles to an element referenced by an object ref. Runs after every
 * commit through a layout effect so the first client frame is already styled.
 * 通过对象 ref 将动态样式写入元素。每次提交后经布局副作用执行，客户端首帧即已生效。
 */
export function useYdDomStyle<T extends HTMLElement>(
  ref: RefObject<T | null>,
  style: YdStyleMap | null | undefined,
): void {
  useYdIsomorphicLayoutEffect(() => {
    applyYdStyle(ref.current, style)
  })
}
