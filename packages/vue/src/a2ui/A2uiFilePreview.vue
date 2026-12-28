<script setup lang="ts">
/*
 * A2UI FilePreview extension. Previews images, PDFs and plain text inline, with zoom and a
 * near-fullscreen dialog. PDFs use the browser's embedded viewer; no PDF runtime is bundled.
 * A2UI FilePreview 扩展。在消息内预览图片、PDF 与纯文本，支持缩放与近全屏对话框。
 * PDF 使用浏览器内置查看器，不打包任何 PDF 运行时。
 */
import {
  PREVIEW_ZOOM_MAX,
  PREVIEW_ZOOM_MIN,
  clampPreviewZoom,
  formatPreviewZoom,
  isSafeLinkUrl,
  previewFileName,
  previewPdfUrl,
  readPreviewText,
  resolvePreviewKind,
  safeMediaUrl,
  stepPreviewZoom,
  type PreviewKind,
} from '@yd-uikit/headless'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useYdI18n } from '../config'
import YdDialog from '../components/overlays/YdDialog/YdDialog.vue'
import YdButton from '../components/primitives/YdButton/YdButton.vue'
import YdIcon from '../components/primitives/YdIcon/YdIcon.vue'
import A2uiPreviewBody from './A2uiPreviewBody.vue'

const props = withDefaults(
  defineProps<{
    url: string
    name?: string
    /** Explicit MIME type; otherwise inferred from the name or URL. | 显式 MIME 类型；缺省时从名称或 URL 推断。 */
    mimeType?: string
    description?: string
    /** Inline preview height in pixels. | 消息内预览高度（像素）。 */
    height?: number
  }>(),
  {
    name: '',
    mimeType: '',
    description: '',
    height: 320,
  },
)

const { t } = useYdI18n()
const safeUrl = computed(() => safeMediaUrl(props.url))
const kind = computed<PreviewKind>(() => {
  if (!safeUrl.value) return 'unsupported'
  return resolvePreviewKind({ url: props.url, mimeType: props.mimeType, name: props.name })
})
const displayName = computed(() => previewFileName({ name: props.name, url: props.url }))
const openable = computed(() => isSafeLinkUrl(props.url))
const zoomable = computed(() => kind.value !== 'unsupported' && Boolean(safeUrl.value))
// Fit the page to the (width-scaled) frame and keep the native viewer's outline closed.
// 让页面适应（已按宽度缩放的）框架，并保持原生查看器目录默认收起。
const pdfUrl = computed(() => previewPdfUrl(safeUrl.value))
const inlineHeight = computed(() => {
  const value = Math.floor(props.height)
  return Number.isFinite(value) ? Math.min(800, Math.max(160, value)) : 320
})

const zoom = ref(1)
const maximized = ref(false)
const imageFailed = ref(false)
const pdfLoading = ref(false)
const textLoading = ref(false)
const textFailed = ref(false)
const textTruncated = ref(false)
const text = ref('')
let textController: AbortController | null = null
let textRequest = 0
let pdfTimer: ReturnType<typeof setTimeout> | null = null

const canZoomOut = computed(() => zoom.value > PREVIEW_ZOOM_MIN)
const canZoomIn = computed(() => zoom.value < PREVIEW_ZOOM_MAX)

function clearPdfTimer(): void {
  if (pdfTimer) clearTimeout(pdfTimer)
  pdfTimer = null
}

function schedulePdfLoading(): void {
  clearPdfTimer()
  pdfLoading.value = kind.value === 'pdf'
  if (!pdfLoading.value) return
  // A viewer that never fires `load` must not leave an endless spinner.
  // 永不触发 `load` 的查看器不应留下永久加载状态。
  pdfTimer = setTimeout(() => {
    pdfLoading.value = false
    pdfTimer = null
  }, 2500)
}

async function loadText(): Promise<void> {
  const url = safeUrl.value
  if (kind.value !== 'text' || !url) return
  textController?.abort()
  const controller = new AbortController()
  textController = controller
  textRequest += 1
  const request = textRequest
  textLoading.value = true
  textFailed.value = false
  textTruncated.value = false
  text.value = ''
  try {
    const result = await readPreviewText(url, { signal: controller.signal })
    if (request !== textRequest) return
    text.value = result.text
    textTruncated.value = result.truncated
  } catch (error) {
    if (request !== textRequest || (error as { name?: string }).name === 'AbortError') return
    textFailed.value = true
  } finally {
    if (request === textRequest) textLoading.value = false
  }
}

function resetText(): void {
  textRequest += 1
  textController?.abort()
  textController = null
  textLoading.value = false
  textFailed.value = false
  textTruncated.value = false
  text.value = ''
}

watch(
  () => [props.url, props.mimeType, props.name] as const,
  () => {
    zoom.value = 1
    imageFailed.value = false
    maximized.value = false
    resetText()
    schedulePdfLoading()
    // Server rendering must not start network work. | 服务端渲染不得发起网络请求。
    if (typeof window !== 'undefined' && kind.value === 'text') void loadText()
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  resetText()
  clearPdfTimer()
})

function zoomBy(direction: 1 | -1): void {
  zoom.value = stepPreviewZoom(zoom.value, direction)
}

function resetZoom(): void {
  zoom.value = clampPreviewZoom(1)
}

function retry(): void {
  if (kind.value === 'image') {
    imageFailed.value = false
    return
  }
  if (kind.value === 'text') void loadText()
}
</script>

<template>
  <div
    class="yd-file-preview"
    :data-preview-kind="kind"
    :data-preview-zoom="zoom"
    role="group"
    :aria-label="displayName || t('a2ui.file_preview')"
  >
    <div class="yd-file-preview-toolbar" role="toolbar" :aria-label="t('a2ui.file_preview')">
      <span class="yd-file-preview-name" :title="displayName || t('a2ui.file_preview')">
        {{ displayName || t('a2ui.file_preview') }}
      </span>
      <template v-if="zoomable">
        <YdButton
          variant="ghost"
          tone="neutral"
          size="xs"
          icon-only
          icon="zoom-out"
          :disabled="!canZoomOut"
          :aria-label="t('a2ui.preview_zoom_out')"
          :title="t('a2ui.preview_zoom_out')"
          @click="zoomBy(-1)"
        />
        <YdButton
          variant="ghost"
          tone="neutral"
          size="xs"
          :aria-label="t('a2ui.preview_zoom_reset')"
          :title="t('a2ui.preview_zoom_reset')"
          @click="resetZoom"
        >
          {{ formatPreviewZoom(zoom) }}
        </YdButton>
        <YdButton
          variant="ghost"
          tone="neutral"
          size="xs"
          icon-only
          icon="zoom-in"
          :disabled="!canZoomIn"
          :aria-label="t('a2ui.preview_zoom_in')"
          :title="t('a2ui.preview_zoom_in')"
          @click="zoomBy(1)"
        />
      </template>
      <YdButton
        variant="ghost"
        tone="neutral"
        size="xs"
        icon-only
        icon="maximize-2"
        :aria-label="t('a2ui.preview_maximize')"
        :title="t('a2ui.preview_maximize')"
        :aria-expanded="maximized ? 'true' : 'false'"
        @click="maximized = true"
      />
      <a
        v-if="openable"
        class="yd-btn"
        data-variant="ghost"
        data-tone="neutral"
        data-size="xs"
        data-icon-only="true"
        :href="safeUrl"
        target="_blank"
        rel="noopener noreferrer"
        :aria-label="t('a2ui.preview_open')"
        :title="t('a2ui.preview_open')"
      >
        <YdIcon name="external-link" :size="14" decorative />
      </a>
    </div>

    <A2uiPreviewBody
      v-if="!maximized"
      :kind="kind"
      :url="safeUrl"
      :pdf-url="pdfUrl"
      :name="displayName"
      :description="description"
      :zoom="zoom"
      :height="inlineHeight"
      :loading="textLoading"
      :error="textFailed"
      :truncated="textTruncated"
      :text="text"
      :pdf-loading="pdfLoading"
      :image-failed="imageFailed"
      @retry="retry"
      @image-load="imageFailed = false"
      @image-error="imageFailed = true"
      @pdf-load="pdfLoading = false"
    />
    <span class="sr-only" aria-live="polite">
      {{ t('a2ui.preview_zoom_level', { percent: formatPreviewZoom(zoom) }) }}
    </span>

    <YdDialog
      v-model="maximized"
      :title="displayName || t('a2ui.file_preview')"
      size="xl"
      panel-class="yd-file-preview-dialog"
    >
      <div
        class="yd-file-preview-dialog-toolbar"
        role="toolbar"
        :aria-label="t('a2ui.file_preview')"
      >
        <template v-if="zoomable">
          <YdButton
            variant="ghost"
            tone="neutral"
            size="xs"
            icon-only
            icon="zoom-out"
            :disabled="!canZoomOut"
            :aria-label="t('a2ui.preview_zoom_out')"
            :title="t('a2ui.preview_zoom_out')"
            @click="zoomBy(-1)"
          />
          <YdButton
            variant="ghost"
            tone="neutral"
            size="xs"
            :aria-label="t('a2ui.preview_zoom_reset')"
            :title="t('a2ui.preview_zoom_reset')"
            @click="resetZoom"
          >
            {{ formatPreviewZoom(zoom) }}
          </YdButton>
          <YdButton
            variant="ghost"
            tone="neutral"
            size="xs"
            icon-only
            icon="zoom-in"
            :disabled="!canZoomIn"
            :aria-label="t('a2ui.preview_zoom_in')"
            :title="t('a2ui.preview_zoom_in')"
            @click="zoomBy(1)"
          />
        </template>
        <span class="flex-1" />
        <YdButton
          variant="ghost"
          tone="neutral"
          size="xs"
          icon-only
          icon="minimize-2"
          :aria-label="t('a2ui.preview_restore')"
          :title="t('a2ui.preview_restore')"
          @click="maximized = false"
        />
        <a
          v-if="openable"
          class="yd-btn"
          data-variant="ghost"
          data-tone="neutral"
          data-size="xs"
          data-icon-only="true"
          :href="safeUrl"
          target="_blank"
          rel="noopener noreferrer"
          :aria-label="t('a2ui.preview_open')"
          :title="t('a2ui.preview_open')"
        >
          <YdIcon name="external-link" :size="14" decorative />
        </a>
      </div>
      <A2uiPreviewBody
        fill
        :kind="kind"
        :url="safeUrl"
        :pdf-url="pdfUrl"
        :name="displayName"
        :description="description"
        :zoom="zoom"
        :loading="textLoading"
        :error="textFailed"
        :truncated="textTruncated"
        :text="text"
        :pdf-loading="pdfLoading"
        :image-failed="imageFailed"
        @retry="retry"
        @image-load="imageFailed = false"
        @image-error="imageFailed = true"
        @pdf-load="pdfLoading = false"
      />
    </YdDialog>
  </div>
</template>
