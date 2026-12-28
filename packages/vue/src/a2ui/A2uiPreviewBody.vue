<script setup lang="ts">
import { vYdStyle } from '@/directives/ydStyle'
/*
 * Shared preview viewport for FilePreview and the Image lightbox.
 * Renders images, PDFs, plain text and explicit degradation states without HTML injection.
 * FilePreview 与图片灯箱共享的预览视口。
 * 渲染图片、PDF、纯文本与显式降级状态，不注入 HTML。
 */
import type { PreviewKind } from '@yd-uikit/headless'
import { computed } from 'vue'
import { useYdI18n } from '../config'
import YdButton from '../components/primitives/YdButton/YdButton.vue'
import YdSpinner from '../components/primitives/YdSpinner/YdSpinner.vue'

const props = withDefaults(
  defineProps<{
    kind: PreviewKind
    url: string
    pdfUrl?: string
    name?: string
    description?: string
    zoom: number
    height?: number
    /** Fill the parent instead of applying the inline height. | 填充父容器，而不是使用内联高度。 */
    fill?: boolean
    loading?: boolean
    error?: boolean
    truncated?: boolean
    text?: string
    pdfLoading?: boolean
    imageFailed?: boolean
  }>(),
  {
    pdfUrl: '',
    name: '',
    description: '',
    height: 320,
    fill: false,
    loading: false,
    error: false,
    truncated: false,
    text: '',
    pdfLoading: false,
    imageFailed: false,
  },
)

const emit = defineEmits<{
  retry: []
  imageLoad: []
  imageError: []
  pdfLoad: []
}>()

const { t } = useYdI18n()
const viewportStyle = computed(() => (props.fill ? undefined : { height: `${props.height}px` }))
const imageStyle = computed(() => ({ width: `${props.zoom * 100}%` }))
const pdfStageStyle = computed(() => ({ width: `${props.zoom * 100}%` }))
// Text zoom changes the font size so glyphs stay crisp and lines reflow inside the viewport.
// 文本缩放调整字号，使字形保持清晰并在视口内重新换行。
const textStyle = computed(() => ({ fontSize: `${0.8125 * props.zoom}rem` }))
</script>

<template>
  <div
    class="yd-file-preview-viewport"
    v-yd-style="viewportStyle"
    :data-preview-kind="kind"
    :data-preview-zoom="zoom"
    :data-preview-truncated="truncated ? 'true' : undefined"
    role="group"
    :tabindex="kind === 'pdf' ? undefined : 0"
    :aria-label="name || t('a2ui.file_preview')"
  >
    <template v-if="kind === 'image'">
      <template v-if="imageFailed">
        <div class="yd-file-preview-state" role="alert">
          <span>{{ t('a2ui.preview_load_failed') }}</span>
          <YdButton variant="outline" tone="neutral" size="xs" @click="emit('retry')">
            {{ t('common.retry') }}
          </YdButton>
        </div>
      </template>
      <img
        v-else
        :src="url"
        :alt="description || name || t('a2ui.image_alt')"
        class="yd-file-preview-image"
        v-yd-style="imageStyle"
        decoding="async"
        @load="emit('imageLoad')"
        @error="emit('imageError')"
      />
    </template>

    <template v-else-if="kind === 'pdf'">
      <div class="yd-file-preview-stage" v-yd-style="pdfStageStyle">
        <iframe
          :src="pdfUrl || url"
          class="yd-file-preview-frame"
          :title="name || t('a2ui.file_preview')"
          referrerpolicy="no-referrer"
          @load="emit('pdfLoad')"
        />
      </div>
      <div v-if="pdfLoading" class="yd-file-preview-overlay" role="status">
        <YdSpinner :size="16" />
        {{ t('a2ui.preview_loading') }}
      </div>
    </template>

    <template v-else-if="kind === 'text'">
      <div v-if="loading" class="yd-file-preview-state" role="status">
        <YdSpinner :size="16" />
        {{ t('a2ui.preview_loading') }}
      </div>
      <div v-else-if="error" class="yd-file-preview-state" role="alert">
        <span>{{ t('a2ui.preview_load_failed') }}</span>
        <YdButton variant="outline" tone="neutral" size="xs" @click="emit('retry')">
          {{ t('common.retry') }}
        </YdButton>
      </div>
      <template v-else>
        <p v-if="truncated" class="yd-file-preview-note">{{ t('a2ui.preview_truncated') }}</p>
        <pre class="yd-file-preview-text" v-yd-style="textStyle">{{ text }}</pre>
      </template>
    </template>

    <div v-else class="yd-file-preview-state" role="status">
      {{ t('a2ui.preview_unsupported') }}
    </div>
  </div>
</template>
