<script lang="ts">
/*
 * Sanitised Markdown output with lazy Mermaid diagram rendering.
 * 净化后的 Markdown 输出，并按需渲染 Mermaid 图表。
 */
import {
  computed,
  defineComponent,
  h,
  nextTick,
  onBeforeUnmount,
  onMounted,
  onUpdated,
  ref,
  watch,
} from 'vue'
import { enhanceMarkdownActions } from '@yd-uikit/headless'
import { useYdI18n } from '../config'
import { renderMarkdown, renderMermaidBlocks, subscribeThemeChange } from './renderer'

export default defineComponent({
  name: 'YdMarkdownRenderer',
  inheritAttrs: false,
  props: {
    source: { type: String, default: '' },
    ariaLabel: { type: String, default: undefined },
    as: { type: String, default: 'div' },
  },
  setup(props, { attrs }) {
    const displaySource = ref(props.source)
    const html = computed(() => renderMarkdown(displaySource.value))
    const container = ref<HTMLElement | null>(null)
    const { t } = useYdI18n()
    let unsubscribeTheme: (() => void) | null = null
    let sourceTimer: ReturnType<typeof setTimeout> | null = null

    // Coalesce rapid streaming updates before re-parsing the whole document.
    // 流式高频更新时先合并，再整段解析，降低 Markdown/KaTeX/高亮开销。
    watch(
      () => props.source,
      (value) => {
        if (sourceTimer) clearTimeout(sourceTimer)
        sourceTimer = setTimeout(() => {
          displaySource.value = value
          sourceTimer = null
        }, 48)
      },
    )

    const enhance = (): void => {
      if (!container.value) return
      enhanceMarkdownActions(container.value, {
        copyCode: t('markdown.copy_code'),
        copyDiagram: t('markdown.copy_diagram'),
        exportDiagram: t('markdown.export_diagram'),
        copied: t('markdown.copied'),
        exportFailed: t('markdown.export_failed'),
      })
    }

    const renderDiagrams = async (): Promise<void> => {
      if (!container.value) return
      await renderMermaidBlocks(container.value)
      enhance()
    }

    onMounted(() => {
      enhance()
      void renderDiagrams()
      unsubscribeTheme = subscribeThemeChange(() => {
        if (!container.value) return
        container.value
          .querySelectorAll<HTMLElement>('.yd-mermaid[data-processed]')
          .forEach((node) => {
            node.removeAttribute('data-processed')
            node.removeAttribute('data-yd-action-ready')
            node.innerHTML = ''
          })
        void renderDiagrams()
      })
    })
    onUpdated(() => {
      void nextTick(() => {
        enhance()
        void renderDiagrams()
      })
    })
    onBeforeUnmount(() => {
      if (sourceTimer) clearTimeout(sourceTimer)
      unsubscribeTheme?.()
    })

    return () =>
      h(props.as, {
        ...attrs,
        ref: container,
        class: ['yd-markdown', attrs.class],
        ...(props.ariaLabel ? { 'aria-label': props.ariaLabel } : {}),
        innerHTML: html.value,
      })
  },
})
</script>
