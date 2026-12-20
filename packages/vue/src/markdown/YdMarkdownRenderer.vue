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
import {
  adoptInlineStyleElements,
  enhanceMarkdownActions,
  prepareInlineStyleHtml,
  releaseInlineStyleElements,
  restoreInlineStyles,
} from '@yd-uikit/headless'
import { useYdI18n } from '../config'
import {
  createMarkdownRenderThrottle,
  renderMarkdown,
  renderMarkdownPlaceholder,
  renderMermaidBlocks,
  subscribeThemeChange,
} from './renderer'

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
    // SSR and the first client render share the placeholder; hydration then upgrades to sanitised HTML.
    // 服务端与客户端首次渲染共用占位输出，hydration 完成后再切换为净化后的 HTML。
    const hydrated = ref(false)
    // Rapid prop updates mark the message as streaming so snapshots bypass the cache.
    // 属性快速更新说明消息仍在流式输出，快照不进入缓存。
    let streaming = false
    let lastSourceChangeAt = 0
    const prepared = computed(() => {
      if (!hydrated.value) {
        // SSR and the first client render share the placeholder, which has no inline styles.
        // 服务端与客户端首次渲染共用占位输出，其中不含内联样式。
        return { html: renderMarkdownPlaceholder(displaySource.value), css: '' }
      }
      // Strip CSP-blocked style attributes and <style> blocks before the browser parses them.
      // 在浏览器解析前剥离会被 CSP 拦截的 style 属性与 <style> 块。
      return prepareInlineStyleHtml(renderMarkdown(displaySource.value, { partial: streaming }))
    })
    const container = ref<HTMLElement | null>(null)
    const { t } = useYdI18n()
    let unsubscribeTheme: (() => void) | null = null
    let diagramGeneration = 0

    // Throttle streaming updates and skip snapshots that match the rendered source.
    // 对流式更新节流，并跳过与当前渲染一致的快照。
    const renderThrottle = createMarkdownRenderThrottle(props.source, (value) => {
      displaySource.value = value
    })
    watch(
      () => props.source,
      (value) => {
        const now = Date.now()
        streaming = now - lastSourceChangeAt < 1000
        lastSourceChangeAt = now
        renderThrottle.push(value)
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
      // Avoid clearing adopted diagram CSS on unrelated updates that leave no placeholders.
      // 无关更新没有待处理占位符时，避免清空已采纳的图表 CSS。
      const pending = container.value.querySelector('.yd-mermaid:not([data-processed])')
      if (!pending) {
        // The sanitised subtree replaced diagrams with plain content; drop stale sheets.
        // 净化后的子树已用普通内容替换图表；释放过期样式表。
        if (!container.value.querySelector('.yd-mermaid')) {
          releaseInlineStyleElements(container.value)
        }
        return
      }
      const generation = ++diagramGeneration
      await renderMermaidBlocks(container.value)
      // The component may have unmounted or a newer render may supersede this one.
      // 组件可能已卸载，或已有更新的渲染取代本次渲染。
      if (!container.value || generation !== diagramGeneration) return
      enhance()
    }

    onMounted(() => {
      hydrated.value = true
      void nextTick(() => {
        // The sanitised HTML replaced the placeholder in this flush; restore KaTeX styles.
        // 本次刷新已用净化后的 HTML 替换占位输出；恢复 KaTeX 样式。
        if (container.value) {
          restoreInlineStyles(container.value)
          if (prepared.value.css) adoptInlineStyleElements(container.value, prepared.value.css)
        }
        // Enhance the fallback even when sanitisation is unavailable; diagrams appear on update.
        // 即使净化不可用也要增强降级输出；图表随更新出现，由 onUpdated 处理。
        enhance()
      })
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
        // The innerHTML binding rewrote the subtree; restore KaTeX styles before enhancing.
        // innerHTML 绑定重写了子树；先恢复 KaTeX 样式再做增强。
        if (container.value) {
          restoreInlineStyles(container.value)
          if (prepared.value.css) adoptInlineStyleElements(container.value, prepared.value.css)
        }
        enhance()
        void renderDiagrams()
      })
    })
    onBeforeUnmount(() => {
      renderThrottle.cancel()
      unsubscribeTheme?.()
      // Constructed stylesheets adopted for diagrams must leave the document with the component.
      // 为图表采纳的构造样式表必须随组件一起从文档移除。
      if (container.value) releaseInlineStyleElements(container.value)
    })

    return () =>
      h(props.as, {
        ...attrs,
        ref: container,
        class: ['yd-markdown', attrs.class],
        ...(props.ariaLabel ? { 'aria-label': props.ariaLabel } : {}),
        innerHTML: prepared.value.html,
      })
  },
})
</script>
