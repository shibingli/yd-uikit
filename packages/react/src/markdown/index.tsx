/*
 * Optional React Markdown entry point.
 * 可选 React Markdown 入口。
 */
import { YdChatPanel, type YdChatPanelProps } from '../chat'
import { YdA2uiRenderer } from '../a2ui'
import type { YdChatMessage } from '../types'
import { YdMarkdownRenderer } from './rendererComponent'

export { renderMarkdown, renderLatex, countMarkdownWords, renderMermaidBlocks } from './renderer'
export { YdMarkdownRenderer } from './rendererComponent'
export { YdMarkdownEditor } from './editor'
export type { YdMarkdownEditorHandle, YdMarkdownEditorMode, YdMarkdownEditorProps } from './editor'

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
      renderReasoning={(message: YdChatMessage) => (
        <YdMarkdownRenderer source={message.reasoning ?? ''} />
      )}
      renderA2ui={(messages) => <YdA2uiRenderer messages={messages} onAction={onA2uiAction} />}
    />
  )
}
