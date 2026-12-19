<script setup lang="ts">
import { vYdStyle } from '@/directives/ydStyle'
/*
 * Markdown editor with toolbar, split preview, KaTeX formula dialog and full screen.
 * Markdown 编辑器，提供工具栏、分栏预览、KaTeX 公式对话框与全屏。
 */
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue'
import { useYdI18n } from '../config'
import YdButton from '../components/primitives/YdButton/YdButton.vue'
import YdDialog from '../components/overlays/YdDialog/YdDialog.vue'
import YdInput from '../components/primitives/YdInput/YdInput.vue'
import YdSwitch from '../components/primitives/YdSwitch/YdSwitch.vue'
import YdMarkdownRenderer from './YdMarkdownRenderer.vue'
import { countMarkdownWords } from './renderer'

type EditorMode = 'edit' | 'split' | 'preview'

const props = withDefaults(
  defineProps<{
    mode?: EditorMode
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
  }>(),
  {
    mode: 'split',
    placeholder: '',
    height: '24rem',
    minHeight: '12rem',
    readonly: false,
    disabled: false,
    invalid: false,
    name: undefined,
    ariaLabel: undefined,
    showToolbar: true,
    showCount: true,
  },
)

const model = defineModel<string>({ default: '' })
const emit = defineEmits<{
  change: [value: string]
  submit: [value: string]
  'mode-change': [mode: EditorMode]
}>()
const { t } = useYdI18n()
const autoId = useId()
const editorId = `yd-markdown-${autoId}`
const textareaRef = ref<HTMLTextAreaElement | null>(null)
const mode = ref<EditorMode>(props.mode)
const fullscreen = ref(false)
const formulaOpen = ref(false)
const formulaValue = ref('')
const formulaBlock = ref(false)

watch(
  () => props.mode,
  (value) => {
    mode.value = value
  },
)

const resolvedPlaceholder = computed(() => props.placeholder || t('markdown.placeholder'))
const words = computed(() => countMarkdownWords(model.value))
const characters = computed(() => model.value.length)
const formulaPreview = computed(() =>
  formulaValue.value
    ? formulaBlock.value
      ? `$$\n${formulaValue.value}\n$$`
      : `$${formulaValue.value}$`
    : '',
)

const toolbar = computed(() => [
  { action: 'bold', icon: 'bold', label: t('markdown.bold'), shortcut: 'Ctrl+B' },
  { action: 'italic', icon: 'italic', label: t('markdown.italic'), shortcut: 'Ctrl+I' },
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
])

function insertText(before: string, after = '', placeholder = ''): void {
  if (props.disabled || props.readonly) return
  const textarea = textareaRef.value
  if (!textarea) {
    model.value += `${before}${placeholder}${after}`
    emit('change', model.value)
    return
  }
  const start = textarea.selectionStart
  const end = textarea.selectionEnd
  const selected = model.value.slice(start, end) || placeholder
  const next = `${model.value.slice(0, start)}${before}${selected}${after}${model.value.slice(end)}`
  model.value = next
  emit('change', next)
  requestAnimationFrame(() => {
    textarea.focus()
    const selectionStart = start + before.length
    textarea.setSelectionRange(selectionStart, selectionStart + selected.length)
  })
}

function prefixLines(prefix: string): void {
  if (props.disabled || props.readonly) return
  const textarea = textareaRef.value
  if (!textarea) return
  const start = textarea.selectionStart
  const end = textarea.selectionEnd
  const lineStart = model.value.lastIndexOf('\n', start - 1) + 1
  const selection = model.value.slice(lineStart, end)
  const nextSelection = selection
    .split('\n')
    .map((line) => `${prefix}${line}`)
    .join('\n')
  const next = `${model.value.slice(0, lineStart)}${nextSelection}${model.value.slice(end)}`
  model.value = next
  emit('change', next)
  requestAnimationFrame(() => {
    textarea.focus()
    textarea.setSelectionRange(lineStart, lineStart + nextSelection.length)
  })
}

function insertBlock(text: string): void {
  if (props.disabled || props.readonly) return
  const textarea = textareaRef.value
  if (!textarea) return
  const start = textarea.selectionStart
  const before = model.value.slice(0, start)
  const needsLeading = before.length > 0 && !before.endsWith('\n') ? '\n' : ''
  const next = `${before}${needsLeading}${text}\n${model.value.slice(start)}`
  model.value = next
  emit('change', next)
  requestAnimationFrame(() => {
    textarea.focus()
    const cursor = start + needsLeading.length + text.length + 1
    textarea.setSelectionRange(cursor, cursor)
  })
}

function runAction(action: string): void {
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
      formulaOpen.value = true
      formulaValue.value = ''
      formulaBlock.value = false
      break
    case 'hr':
      insertBlock('---')
      break
  }
}

function insertFormula(): void {
  if (!formulaValue.value.trim()) return
  if (formulaBlock.value) insertBlock(`$$\n${formulaValue.value.trim()}\n$$`)
  else insertText('$', '$', formulaValue.value.trim())
  formulaOpen.value = false
}

function setMode(next: EditorMode): void {
  mode.value = next
  emit('mode-change', next)
}

function toggleFullscreen(): void {
  fullscreen.value = !fullscreen.value
}

// Tab inserts indentation by default; pressing Escape once releases it so keyboard users
// can leave the editor without a pointer (WCAG 2.1.2).
// Tab 默认插入缩进；先按 Escape 释放，键盘用户即可移出编辑器（WCAG 2.1.2）。
let tabReleased = false

function onKeydown(event: KeyboardEvent): void {
  const mod = event.ctrlKey || event.metaKey
  if (mod && event.key.toLowerCase() === 'b') {
    event.preventDefault()
    runAction('bold')
  } else if (mod && event.key.toLowerCase() === 'i') {
    event.preventDefault()
    runAction('italic')
  } else if (mod && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    runAction('link')
  } else if (mod && event.key === 'Enter') {
    event.preventDefault()
    emit('submit', model.value)
  } else if (event.key === 'Escape') {
    if (fullscreen.value) {
      event.preventDefault()
      fullscreen.value = false
    } else {
      tabReleased = true
    }
  } else if (event.key === 'Tab') {
    if (tabReleased) {
      tabReleased = false
      return
    }
    if (!event.shiftKey && !props.readonly && !props.disabled) {
      event.preventDefault()
      insertText('  ')
    }
  } else {
    tabReleased = false
  }
}

function onInput(event: Event): void {
  const value = (event.target as HTMLTextAreaElement).value
  model.value = value
  emit('change', value)
}

function onEscapeDialog(event: Event): void {
  if (event instanceof KeyboardEvent && event.key === 'Escape' && fullscreen.value) {
    fullscreen.value = false
  }
}

watch(fullscreen, (value) => {
  document.documentElement.style.overflow = value ? 'hidden' : ''
})

onBeforeUnmount(() => {
  document.documentElement.style.overflow = ''
})

defineExpose({ focus: () => textareaRef.value?.focus() })
</script>

<template>
  <div
    class="yd-md-editor"
    :data-mode="mode"
    :data-fullscreen="fullscreen ? 'true' : undefined"
    :data-invalid="invalid ? 'true' : undefined"
    v-yd-style="fullscreen ? undefined : { height, minHeight }"
    @keydown="onEscapeDialog"
  >
    <div v-if="showToolbar" class="yd-md-toolbar" role="toolbar" :aria-label="t('markdown.toolbar')">
      <YdButton
        v-for="item in toolbar"
        :key="item.action"
        variant="ghost"
        tone="neutral"
        size="sm"
        :icon-size="16"
        icon-only
        :icon="item.icon"
        :title="item.label"
        :aria-label="item.label"
        :disabled="disabled || readonly"
        @click="runAction(item.action)"
      />
      <span class="mx-1 h-5 w-px bg-border" aria-hidden="true" />
      <YdButton
        variant="ghost"
        :tone="mode === 'edit' ? 'primary' : 'neutral'"
        size="sm"
        :icon-size="16"
        icon-only
        icon="pencil"
        :title="t('markdown.edit')"
        :aria-label="t('markdown.edit')"
        @click="setMode('edit')"
      />
      <YdButton
        variant="ghost"
        :tone="mode === 'split' ? 'primary' : 'neutral'"
        size="sm"
        :icon-size="16"
        icon-only
        icon="columns-3"
        :title="t('markdown.split')"
        :aria-label="t('markdown.split')"
        @click="setMode('split')"
      />
      <YdButton
        variant="ghost"
        :tone="mode === 'preview' ? 'primary' : 'neutral'"
        size="sm"
        :icon-size="16"
        icon-only
        icon="eye"
        :title="t('markdown.preview')"
        :aria-label="t('markdown.preview')"
        @click="setMode('preview')"
      />
      <span class="ml-auto" />
      <slot name="toolbar-extra" />
      <YdButton
        variant="ghost"
        tone="neutral"
        size="sm"
        :icon-size="16"
        icon-only
        :icon="fullscreen ? 'minimize-2' : 'maximize-2'"
        :title="fullscreen ? t('markdown.exit_fullscreen') : t('markdown.fullscreen')"
        :aria-label="fullscreen ? t('markdown.exit_fullscreen') : t('markdown.fullscreen')"
        @click="toggleFullscreen"
      />
    </div>

    <div class="yd-md-panes">
      <textarea
        v-show="mode !== 'preview'"
        :id="editorId"
        ref="textareaRef"
        class="yd-md-input"
        :value="model"
        :name="name"
        :placeholder="resolvedPlaceholder"
        :readonly="readonly"
        :disabled="disabled"
        :aria-label="ariaLabel || t('markdown.editor')"
        :aria-invalid="invalid ? 'true' : undefined"
        spellcheck="false"
        @input="onInput"
        @keydown="onKeydown"
      />
      <div v-if="mode !== 'edit'" class="yd-md-preview" :aria-label="t('markdown.preview_aria')" role="region">
        <YdMarkdownRenderer v-if="model" :source="model" />
        <p v-else class="text-sm text-subtle">{{ t('markdown.empty_preview') }}</p>
      </div>
    </div>

    <footer v-if="showCount" class="yd-md-footer">
      <span>{{ t('markdown.words', { count: words }) }}</span>
      <span>·</span>
      <span>{{ t('markdown.characters', { count: characters }) }}</span>
      <span class="ml-auto text-subtle">{{ t('markdown.tab_hint') }}</span>
    </footer>

    <YdDialog v-model="formulaOpen" :title="t('markdown.formula')" size="sm">
      <div class="flex flex-col gap-3">
        <label class="yd-label" :for="`${editorId}-formula`">{{ t('markdown.formula') }}</label>
        <YdInput
          :id="`${editorId}-formula`"
          v-model="formulaValue"
          :placeholder="t('markdown.formula_placeholder')"
          @enter="insertFormula"
        />
        <YdSwitch v-model="formulaBlock" :label="t('markdown.formula_block')" />
        <div v-if="formulaPreview" class="rounded-control border border-border bg-surface-2 p-2">
          <YdMarkdownRenderer :source="formulaPreview" />
        </div>
      </div>
      <template #footer>
        <YdButton variant="outline" tone="neutral" @click="formulaOpen = false">
          {{ t('common.cancel') }}
        </YdButton>
        <YdButton :disabled="!formulaValue.trim()" @click="insertFormula">
          {{ t('common.apply') }}
        </YdButton>
      </template>
    </YdDialog>
  </div>
</template>