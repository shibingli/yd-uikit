/*
 * React Markdown renderer component with deferred hydration, safe HTML and local diagrams.
 * React Markdown 渲染组件，提供延迟水合、安全 HTML 与本地图表。
 */
import {
  adoptInlineStyleElements,
  enhanceMarkdownActions,
  prepareInlineStyleHtml,
  releaseInlineStyleElements,
  restoreInlineStyles,
} from '@yd-uikit/headless'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { useYdI18n } from '../provider'
import { useYdIsomorphicLayoutEffect } from '../style'
import {
  createMarkdownRenderThrottle,
  renderMarkdown,
  renderMarkdownPlaceholder,
  renderMermaidBlocks,
  type MarkdownRenderThrottle,
} from './renderer'

type ThemeListener = () => void
const themeListeners = new Set<ThemeListener>()
let themeObserver: MutationObserver | null = null

function subscribeThemeChange(listener: ThemeListener): () => void {
  if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
    return () => undefined
  }
  themeListeners.add(listener)
  if (!themeObserver) {
    themeObserver = new MutationObserver(() => {
      for (const callback of themeListeners) callback()
    })
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    })
  }
  return () => {
    themeListeners.delete(listener)
    if (themeListeners.size === 0) {
      themeObserver?.disconnect()
      themeObserver = null
    }
  }
}

export const YdMarkdownRenderer = memo(function YdMarkdownRenderer({
  source,
  className,
  ariaLabel,
}: {
  source: string
  className?: string
  ariaLabel?: string
}) {
  const [displaySource, setDisplaySource] = useState(source)
  // SSR and the first client render share the placeholder; effects then upgrade to sanitised HTML.
  // 服务端与客户端首次渲染共用占位输出，effect 执行后再切换为净化后的 HTML。
  const [hydrated, setHydrated] = useState(false)
  useEffect(() => {
    setHydrated(true)
  }, [])
  // Rapid changes mark the message as streaming so snapshots bypass the cache.
  // 快速变更说明消息仍在流式输出，快照不进入缓存。
  const streamingRef = useRef(false)
  const lastSourceChangeAtRef = useRef(0)
  const previousSourceRef = useRef(source)
  const throttleRef = useRef<MarkdownRenderThrottle | null>(null)
  if (!throttleRef.current) {
    throttleRef.current = createMarkdownRenderThrottle(source, (value) => {
      setDisplaySource(value)
    })
  }
  useEffect(() => {
    if (source === previousSourceRef.current) return
    const now = Date.now()
    streamingRef.current = now - lastSourceChangeAtRef.current < 1000
    lastSourceChangeAtRef.current = now
    previousSourceRef.current = source
    // Throttled updates and unchanged snapshots never force a full re-parse.
    // 节流更新与未变更快照不会触发完整重新解析。
    throttleRef.current?.push(source)
  }, [source])
  useEffect(() => () => throttleRef.current?.cancel(), [])
  const prepared = useMemo(() => {
    if (!hydrated) {
      // SSR and the first client render share the placeholder, which has no inline styles.
      // 服务端与客户端首次渲染共用占位输出，其中不含内联样式。
      return { html: renderMarkdownPlaceholder(displaySource), css: '' }
    }
    // Strip CSP-blocked style attributes and <style> blocks before the browser parses them.
    // 在浏览器解析前剥离会被 CSP 拦截的 style 属性与 <style> 块。
    return prepareInlineStyleHtml(renderMarkdown(displaySource, { partial: streamingRef.current }))
  }, [displaySource, hydrated])
  const container = useRef<HTMLDivElement | null>(null)
  const diagramGeneration = useRef(0)
  const { t } = useYdI18n()
  const labels = {
    copyCode: t('markdown.copy_code'),
    copyDiagram: t('markdown.copy_diagram'),
    exportDiagram: t('markdown.export_diagram'),
    copied: t('markdown.copied'),
    exportFailed: t('markdown.export_failed'),
  }
  const labelsRef = useRef(labels)
  labelsRef.current = labels
  // Layout-time restoration runs before paint, so KaTeX keeps its metrics without
  // waiting for the passive effect. The attribute text stays reflected by CSSOM.
  // 布局阶段恢复在绘制前执行，KaTeX 无需等待被动副作用即可保持尺寸；
  // 属性文本仍由 CSSOM 反射，符合严格 CSP 下仅拦截属性解析的约束。
  useYdIsomorphicLayoutEffect(() => {
    const element = container.current
    if (!hydrated || !element) return
    restoreInlineStyles(element)
    if (prepared.css) adoptInlineStyleElements(element, prepared.css)
  }, [prepared, hydrated])
  useEffect(() => {
    const element = container.current
    if (!hydrated || !element) return
    // Invalidate any theme-triggered render that started before this HTML commit.
    // 使本次 HTML 提交前启动的主题渲染失效。
    diagramGeneration.current += 1
    enhanceMarkdownActions(element, labelsRef.current)
    // renderMermaidBlocks restores and adopts Mermaid styles itself after every SVG.
    // renderMermaidBlocks 会在每个 SVG 渲染后自行恢复并采纳 Mermaid 样式。
    void renderMermaidBlocks(element)
    return () => {
      // Constructed stylesheets adopted for diagrams must leave the document with the component.
      // 为图表采纳的构造样式表必须随组件一起从文档移除。
      releaseInlineStyleElements(element)
    }
  }, [prepared, hydrated])
  useEffect(() => {
    if (!hydrated) return
    return subscribeThemeChange(() => {
      const element = container.current
      if (!element) return
      element.querySelectorAll<HTMLElement>('.yd-mermaid[data-processed]').forEach((node) => {
        node.removeAttribute('data-processed')
        node.removeAttribute('data-yd-action-ready')
        node.innerHTML = ''
      })
      const generation = ++diagramGeneration.current
      void renderMermaidBlocks(element).then(() => {
        // Skip stale or unmounted renders before refreshing diagram actions.
        // 刷新图表操作前跳过已过期或已卸载的渲染。
        if (container.current !== element || diagramGeneration.current !== generation) return
        enhanceMarkdownActions(element, labelsRef.current)
      })
    })
  }, [hydrated])
  return (
    <div
      ref={container}
      className={['yd-markdown', className].filter(Boolean).join(' ')}
      aria-label={ariaLabel}
      dangerouslySetInnerHTML={{ __html: prepared.html }}
    />
  )
})
