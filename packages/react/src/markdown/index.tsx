/*
 * Optional React Markdown entry point.
 * 可选 React Markdown 入口。
 */
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { enhanceMarkdownActions } from '@yd-uikit/headless'
import { YdChatPanel, type YdChatPanelProps } from '../chat'
import { YdA2uiRenderer } from '../a2ui'
import { useYdI18n } from '../provider'
import type { YdChatMessage } from '../types'
import { renderMarkdown, renderMermaidBlocks } from './renderer'

export { renderMarkdown, renderLatex, countMarkdownWords, renderMermaidBlocks } from './renderer'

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
  useEffect(() => {
    const timer = setTimeout(() => setDisplaySource(source), 48)
    return () => clearTimeout(timer)
  }, [source])
  const html = useMemo(() => renderMarkdown(displaySource), [displaySource])
  const container = useRef<HTMLDivElement | null>(null)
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
  useEffect(() => {
    const element = container.current
    if (!element) return
    enhanceMarkdownActions(element, labelsRef.current)
    void renderMermaidBlocks(element)
  }, [html])
  useEffect(() => {
    return subscribeThemeChange(() => {
      const element = container.current
      if (!element) return
      element.querySelectorAll<HTMLElement>('.yd-mermaid[data-processed]').forEach((node) => {
        node.removeAttribute('data-processed')
        node.removeAttribute('data-yd-action-ready')
        node.innerHTML = ''
      })
      void renderMermaidBlocks(element).then(() => enhanceMarkdownActions(element, labelsRef.current))
    })
  }, [])
  return (
    <div
      ref={container}
      className={['yd-markdown', className].filter(Boolean).join(' ')}
      aria-label={ariaLabel}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
})

export function YdMarkdownChat({
  onA2uiAction,
  ...props
}: Omit<YdChatPanelProps, 'renderMessage' | 'renderA2ui'> & {
  onA2uiAction?: (payload: unknown) => void
}) {
  return (
    <YdChatPanel
      {...props}
      renderMessage={(message: YdChatMessage) => <YdMarkdownRenderer source={message.content} />}
      renderReasoning={(message: YdChatMessage) => <YdMarkdownRenderer source={message.reasoning ?? ''} />}
      renderA2ui={(messages) => <YdA2uiRenderer messages={messages} onAction={onA2uiAction} />}
    />
  )
}