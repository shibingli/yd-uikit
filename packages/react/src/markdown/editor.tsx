/*
 * React Markdown editor with toolbar, split preview, KaTeX formula dialog and full screen.
 * React Markdown 编辑器，提供工具栏、分栏预览、KaTeX 公式对话框与全屏。
 */
import { cx } from '@yd-uikit/headless'
import {
  forwardRef,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react'
import { YdDialog } from '../overlays'
import { YdButton, YdInput, YdSwitch } from '../primitives'
import { useYdI18n } from '../provider'
import { useYdDomStyle } from '../style'
import { countMarkdownWords } from './renderer'
import { YdMarkdownRenderer } from './rendererComponent'

export type YdMarkdownEditorMode = 'edit' | 'split' | 'preview'

export interface YdMarkdownEditorProps {
  value?: string
  defaultValue?: string
  onChange?: (value: string) => void
  onSubmit?: (value: string) => void
  mode?: YdMarkdownEditorMode
  onModeChange?: (mode: YdMarkdownEditorMode) => void
  placeholder?: string
  height?: string
  minHeight?: string
  readonly?: boolean
  disabled?: boolean
  invalid?: boolean
  name?: string
  ariaLabel?: string
  showToolbar?: boolean
  showCount?: boolean
  toolbarExtra?: ReactNode
  className?: string
  id?: string
}

export interface YdMarkdownEditorHandle {
  focus: () => void
}

type EditorAction =
  | 'bold'
  | 'italic'
  | 'strike'
  | 'h1'
  | 'h2'
  | 'quote'
  | 'code'
  | 'codeblock'
  | 'link'
  | 'image'
  | 'list'
  | 'ordered'
  | 'table'
  | 'formula'
  | 'hr'

interface EditorHistory {
  past: string[]
  future: string[]
}

const HISTORY_LIMIT = 100
// Consecutive typing within this window collapses into one undo step.
// 该时间窗内的连续输入合并为一次撤销步骤。
const TYPING_BURST_MS = 700

export const YdMarkdownEditor = forwardRef<YdMarkdownEditorHandle, YdMarkdownEditorProps>(
  function YdMarkdownEditor(
    {
      value,
      defaultValue = '',
      onChange,
      onSubmit,
      mode: modeProp,
      onModeChange,
      placeholder = '',
      height = '24rem',
      minHeight = '12rem',
      readonly = false,
      disabled = false,
      invalid = false,
      name,
      ariaLabel,
      showToolbar = true,
      showCount = true,
      toolbarExtra,
      className,
      id,
    },
    ref,
  ) {
    const { t } = useYdI18n()
    const autoId = useId()
    const editorId = id ?? `yd-markdown-${autoId}`
    const formulaInputId = `${editorId}-formula`
    const rootRef = useRef<HTMLDivElement | null>(null)
    const textareaRef = useRef<HTMLTextAreaElement | null>(null)

    // `value` switches the editor to controlled mode; otherwise internal state owns the text.
    // `value` 存在时进入受控模式；否则由内部状态持有文本。
    const controlled = value !== undefined
    const [internalValue, setInternalValue] = useState(defaultValue)
    const currentValue = controlled ? value : internalValue
    const currentValueRef = useRef(currentValue)
    currentValueRef.current = currentValue

    const [modeState, setModeState] = useState<YdMarkdownEditorMode>(modeProp ?? 'split')
    useEffect(() => {
      if (modeProp !== undefined) setModeState(modeProp)
    }, [modeProp])

    const [fullscreen, setFullscreen] = useState(false)
    const [formulaOpen, setFormulaOpen] = useState(false)
    const [formulaValue, setFormulaValue] = useState('')
    const [formulaBlock, setFormulaBlock] = useState(false)
    const [history, setHistory] = useState<EditorHistory>({ past: [], future: [] })
    const lastTypingAt = useRef(0)
    // Tab inserts indentation until Escape releases it, so keyboard users can leave the editor.
    // Tab 默认插入缩进，按 Escape 释放后键盘用户可移出编辑器。
    const tabReleased = useRef(false)

    useYdDomStyle(rootRef, fullscreen ? null : { height, minHeight })

    useEffect(() => {
      if (!fullscreen || typeof document === 'undefined') return
      document.documentElement.style.overflow = 'hidden'
      return () => {
        document.documentElement.style.overflow = ''
      }
    }, [fullscreen])

    useImperativeHandle(
      ref,
      () => ({
        focus: () => textareaRef.current?.focus(),
      }),
      [],
    )

    const resolvedPlaceholder = placeholder || t('markdown.placeholder')
    const words = countMarkdownWords(currentValue)
    const characters = currentValue.length
    const formulaPreview = formulaValue
      ? formulaBlock
        ? `$$\n${formulaValue}\n$$`
        : `$${formulaValue}$`
      : ''

    function recordHistory(origin: 'typing' | 'action'): void {
      const previous = currentValueRef.current
      const now = Date.now()
      const shouldRecord = origin === 'action' || now - lastTypingAt.current > TYPING_BURST_MS
      lastTypingAt.current = origin === 'typing' ? now : 0
      setHistory((state) => {
        const past = shouldRecord ? [...state.past, previous].slice(-HISTORY_LIMIT) : state.past
        if (past === state.past && state.future.length === 0) return state
        return { past, future: [] }
      })
    }

    function commitValue(next: string, origin: 'typing' | 'action'): void {
      recordHistory(origin)
      if (!controlled) setInternalValue(next)
      onChange?.(next)
    }

    function undo(): void {
      if (disabled || readonly || history.past.length === 0) return
      const previous = history.past[history.past.length - 1]
      const current = currentValueRef.current
      setHistory((state) => ({
        past: state.past.slice(0, -1),
        future: [...state.future, current].slice(-HISTORY_LIMIT),
      }))
      lastTypingAt.current = 0
      if (!controlled) setInternalValue(previous)
      onChange?.(previous)
    }

    function redo(): void {
      if (disabled || readonly || history.future.length === 0) return
      const next = history.future[history.future.length - 1]
      // Capture the pre-redo value now; reading the ref inside the updater would see
      // the value of the render triggered by this same update.
      // 先保存重做前的值；在更新函数中读取 ref 会拿到本次更新触发渲染后的新值。
      const current = currentValueRef.current
      setHistory((state) => ({
        past: [...state.past, current].slice(-HISTORY_LIMIT),
        future: state.future.slice(0, -1),
      }))
      lastTypingAt.current = 0
      if (!controlled) setInternalValue(next)
      onChange?.(next)
    }

    function insertText(before: string, after = '', selectedPlaceholder = ''): void {
      if (disabled || readonly) return
      const textarea = textareaRef.current
      const source = currentValueRef.current
      if (!textarea) {
        commitValue(`${source}${before}${selectedPlaceholder}${after}`, 'action')
        return
      }
      const start = textarea.selectionStart
      const end = textarea.selectionEnd
      const selected = source.slice(start, end) || selectedPlaceholder
      const next = `${source.slice(0, start)}${before}${selected}${after}${source.slice(end)}`
      commitValue(next, 'action')
      requestAnimationFrame(() => {
        if (!textareaRef.current) return
        textareaRef.current.focus()
        const selectionStart = start + before.length
        textareaRef.current.setSelectionRange(selectionStart, selectionStart + selected.length)
      })
    }

    function prefixLines(prefix: string): void {
      if (disabled || readonly) return
      const textarea = textareaRef.current
      if (!textarea) return
      const source = currentValueRef.current
      const start = textarea.selectionStart
      const end = textarea.selectionEnd
      const lineStart = source.lastIndexOf('\n', start - 1) + 1
      const selection = source.slice(lineStart, end)
      const nextSelection = selection
        .split('\n')
        .map((line) => `${prefix}${line}`)
        .join('\n')
      const next = `${source.slice(0, lineStart)}${nextSelection}${source.slice(end)}`
      commitValue(next, 'action')
      requestAnimationFrame(() => {
        if (!textareaRef.current) return
        textareaRef.current.focus()
        textareaRef.current.setSelectionRange(lineStart, lineStart + nextSelection.length)
      })
    }

    function insertBlock(text: string): void {
      if (disabled || readonly) return
      const textarea = textareaRef.current
      if (!textarea) return
      const source = currentValueRef.current
      const start = textarea.selectionStart
      const before = source.slice(0, start)
      const needsLeading = before.length > 0 && !before.endsWith('\n') ? '\n' : ''
      const next = `${before}${needsLeading}${text}\n${source.slice(start)}`
      commitValue(next, 'action')
      requestAnimationFrame(() => {
        if (!textareaRef.current) return
        textareaRef.current.focus()
        const cursor = start + needsLeading.length + text.length + 1
        textareaRef.current.setSelectionRange(cursor, cursor)
      })
    }

    function runAction(action: EditorAction): void {
      switch (action) {
        case 'bold':
          insertText('**', '**', t('markdown.insert_text'))
          break
        case 'italic':
          insertText('*', '*', t('markdown.insert_text'))
          break
        case 'strike':
          insertText('~~', '~~', t('markdown.insert_text'))
          break
        case 'h1':
          prefixLines('# ')
          break
        case 'h2':
          prefixLines('## ')
          break
        case 'quote':
          prefixLines('> ')
          break
        case 'code':
          insertText('`', '`', t('markdown.insert_code'))
          break
        case 'codeblock':
          insertBlock('```ts\n\n```')
          break
        case 'link':
          insertText('[', '](https://)', t('markdown.insert_link'))
          break
        case 'image':
          insertText('![', '](https://)', t('markdown.insert_image'))
          break
        case 'list':
          prefixLines('- ')
          break
        case 'ordered':
          prefixLines('1. ')
          break
        case 'table':
          insertBlock('| Column | Column |\n| --- | --- |\n| Cell | Cell |')
          break
        case 'formula':
          setFormulaOpen(true)
          setFormulaValue('')
          setFormulaBlock(false)
          break
        case 'hr':
          insertBlock('---')
          break
      }
    }

    function applyFormula(): void {
      const latex = formulaValue.trim()
      if (!latex) return
      if (formulaBlock) insertBlock(`$$\n${latex}\n$$`)
      else insertText('$', '$', latex)
      setFormulaOpen(false)
    }

    function setMode(next: YdMarkdownEditorMode): void {
      setModeState(next)
      onModeChange?.(next)
    }

    function toggleFullscreen(): void {
      setFullscreen((current) => !current)
    }

    function onKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>): void {
      const modifier = event.ctrlKey || event.metaKey
      const key = event.key.toLowerCase()
      if (modifier && key === 'z') {
        event.preventDefault()
        if (event.shiftKey) redo()
        else undo()
      } else if (modifier && key === 'y') {
        event.preventDefault()
        redo()
      } else if (modifier && key === 'b') {
        event.preventDefault()
        runAction('bold')
      } else if (modifier && key === 'i') {
        event.preventDefault()
        runAction('italic')
      } else if (modifier && key === 'k') {
        event.preventDefault()
        runAction('link')
      } else if (modifier && event.key === 'Enter') {
        event.preventDefault()
        onSubmit?.(currentValueRef.current)
      } else if (event.key === 'Escape') {
        if (fullscreen) {
          event.preventDefault()
          setFullscreen(false)
        } else {
          tabReleased.current = true
        }
      } else if (event.key === 'Tab') {
        if (tabReleased.current) {
          tabReleased.current = false
          return
        }
        if (!event.shiftKey && !readonly && !disabled) {
          event.preventDefault()
          insertText('  ')
        }
      } else {
        tabReleased.current = false
      }
    }

    function onRootKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
      // Escape outside the textarea (for example on the toolbar) leaves full screen.
      // 焦点在文本框之外（例如工具栏）时，Escape 退出全屏。
      if (event.key !== 'Escape' || !fullscreen) return
      if (event.target === textareaRef.current) return
      setFullscreen(false)
    }

    function onInput(event: ChangeEvent<HTMLTextAreaElement>): void {
      if (disabled || readonly) return
      commitValue(event.target.value, 'typing')
    }

    const toolbarItems: Array<{ action: EditorAction; icon: string; label: string }> = [
      { action: 'bold', icon: 'bold', label: t('markdown.bold') },
      { action: 'italic', icon: 'italic', label: t('markdown.italic') },
      { action: 'strike', icon: 'strikethrough', label: t('markdown.strikethrough') },
      { action: 'h1', icon: 'heading-1', label: t('markdown.heading') },
      { action: 'h2', icon: 'heading-2', label: t('markdown.heading') },
      { action: 'quote', icon: 'text-quote', label: t('markdown.quote') },
      { action: 'code', icon: 'code', label: t('markdown.code') },
      { action: 'codeblock', icon: 'square-function', label: t('markdown.code_block') },
      { action: 'link', icon: 'link', label: t('markdown.link') },
      { action: 'image', icon: 'image', label: t('markdown.image') },
      { action: 'list', icon: 'list', label: t('markdown.list') },
      { action: 'ordered', icon: 'list-ordered', label: t('markdown.ordered_list') },
      { action: 'table', icon: 'table-2', label: t('markdown.table') },
      { action: 'formula', icon: 'sigma', label: t('markdown.formula') },
      { action: 'hr', icon: 'minus', label: t('markdown.horizontal_rule') },
    ]

    const formatDisabled = disabled || readonly

    return (
      <div
        ref={rootRef}
        className={cx('yd-md-editor', className)}
        data-mode={modeState}
        data-fullscreen={fullscreen ? 'true' : undefined}
        data-invalid={invalid ? 'true' : undefined}
        onKeyDown={onRootKeyDown}
      >
        {showToolbar && (
          <div className="yd-md-toolbar" role="toolbar" aria-label={t('markdown.toolbar')}>
            {toolbarItems.map((item) => (
              <YdButton
                key={item.action}
                variant="ghost"
                tone="neutral"
                size="sm"
                icon={item.icon}
                iconOnly
                title={item.label}
                aria-label={item.label}
                disabled={formatDisabled}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => runAction(item.action)}
              />
            ))}
            <YdButton
              variant="ghost"
              tone="neutral"
              size="sm"
              icon="undo-2"
              iconOnly
              title={t('markdown.undo')}
              aria-label={t('markdown.undo')}
              disabled={formatDisabled || history.past.length === 0}
              onMouseDown={(event) => event.preventDefault()}
              onClick={undo}
            />
            <YdButton
              variant="ghost"
              tone="neutral"
              size="sm"
              icon="redo-2"
              iconOnly
              title={t('markdown.redo')}
              aria-label={t('markdown.redo')}
              disabled={formatDisabled || history.future.length === 0}
              onMouseDown={(event) => event.preventDefault()}
              onClick={redo}
            />
            <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" />
            <YdButton
              variant="ghost"
              tone={modeState === 'edit' ? 'primary' : 'neutral'}
              size="sm"
              icon="pencil"
              iconOnly
              title={t('markdown.edit')}
              aria-label={t('markdown.edit')}
              aria-pressed={modeState === 'edit'}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => setMode('edit')}
            />
            <YdButton
              variant="ghost"
              tone={modeState === 'split' ? 'primary' : 'neutral'}
              size="sm"
              icon="columns-3"
              iconOnly
              title={t('markdown.split')}
              aria-label={t('markdown.split')}
              aria-pressed={modeState === 'split'}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => setMode('split')}
            />
            <YdButton
              variant="ghost"
              tone={modeState === 'preview' ? 'primary' : 'neutral'}
              size="sm"
              icon="eye"
              iconOnly
              title={t('markdown.preview')}
              aria-label={t('markdown.preview')}
              aria-pressed={modeState === 'preview'}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => setMode('preview')}
            />
            <span className="ml-auto" />
            {toolbarExtra}
            <YdButton
              variant="ghost"
              tone="neutral"
              size="sm"
              icon={fullscreen ? 'minimize-2' : 'maximize-2'}
              iconOnly
              title={fullscreen ? t('markdown.exit_fullscreen') : t('markdown.fullscreen')}
              aria-label={fullscreen ? t('markdown.exit_fullscreen') : t('markdown.fullscreen')}
              aria-pressed={fullscreen}
              onMouseDown={(event) => event.preventDefault()}
              onClick={toggleFullscreen}
            />
          </div>
        )}

        <div className="yd-md-panes">
          <textarea
            ref={textareaRef}
            id={editorId}
            className="yd-md-input"
            value={currentValue}
            name={name}
            placeholder={resolvedPlaceholder}
            readOnly={readonly}
            disabled={disabled}
            aria-label={ariaLabel || t('markdown.editor')}
            aria-invalid={invalid ? true : undefined}
            spellCheck={false}
            hidden={modeState === 'preview'}
            onChange={onInput}
            onKeyDown={onKeyDown}
          />
          {modeState !== 'edit' && (
            <div className="yd-md-preview" role="region" aria-label={t('markdown.preview_aria')}>
              {currentValue ? (
                <YdMarkdownRenderer source={currentValue} />
              ) : (
                <p className="text-sm text-subtle">{t('markdown.empty_preview')}</p>
              )}
            </div>
          )}
        </div>

        {showCount && (
          <footer className="yd-md-footer">
            <span>{t('markdown.words', { count: words })}</span>
            <span aria-hidden="true">·</span>
            <span>{t('markdown.characters', { count: characters })}</span>
            <span className="ml-auto text-subtle">{t('markdown.tab_hint')}</span>
          </footer>
        )}

        <YdDialog
          open={formulaOpen}
          onOpenChange={setFormulaOpen}
          title={t('markdown.formula')}
          size="sm"
          footer={
            <>
              <YdButton variant="outline" tone="neutral" onClick={() => setFormulaOpen(false)}>
                {t('common.cancel')}
              </YdButton>
              <YdButton disabled={!formulaValue.trim()} onClick={applyFormula}>
                {t('common.apply')}
              </YdButton>
            </>
          }
        >
          <div className="flex flex-col gap-3">
            <label className="yd-label" htmlFor={formulaInputId}>
              {t('markdown.formula')}
            </label>
            <YdInput
              id={formulaInputId}
              value={formulaValue}
              onChange={setFormulaValue}
              placeholder={t('markdown.formula_placeholder')}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  applyFormula()
                }
              }}
            />
            <YdSwitch
              checked={formulaBlock}
              onChange={setFormulaBlock}
              label={t('markdown.formula_block')}
            />
            {formulaPreview && (
              <div className="rounded-control border border-border bg-surface-2 p-2">
                <YdMarkdownRenderer source={formulaPreview} />
              </div>
            )}
          </div>
        </YdDialog>
      </div>
    )
  },
)
