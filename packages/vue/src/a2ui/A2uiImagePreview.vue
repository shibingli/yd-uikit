<script setup lang="ts">
/*
 * Optional preview for A2UI Image: keeps the inline image and opens a zoomable lightbox.
 * A2UI Image 的可选预览：保留消息内图片，并打开可缩放的灯箱。
 */
import {
  PREVIEW_ZOOM_MAX,
  PREVIEW_ZOOM_MIN,
  formatPreviewZoom,
  stepPreviewZoom,
} from '@yd-uikit/headless'
import { computed, ref } from 'vue'
import { useYdI18n } from '../config'
import YdDialog from '../components/overlays/YdDialog/YdDialog.vue'
import YdButton from '../components/primitives/YdButton/YdButton.vue'
import YdIcon from '../components/primitives/YdIcon/YdIcon.vue'
import A2uiPreviewBody from './A2uiPreviewBody.vue'

const props = withDefaults(
  defineProps<{
    url: string
    name?: string
    alt?: string
  }>(),
  {
    name: '',
    alt: '',
  },
)

const { t } = useYdI18n()
const open = ref(false)
const zoom = ref(1)
const imageFailed = ref(false)
const label = computed(() => props.name || props.alt || t('a2ui.preview_image'))
const canZoomOut = computed(() => zoom.value > PREVIEW_ZOOM_MIN)
const canZoomIn = computed(() => zoom.value < PREVIEW_ZOOM_MAX)

function zoomBy(direction: 1 | -1): void {
  zoom.value = stepPreviewZoom(zoom.value, direction)
}

function resetZoom(): void {
  zoom.value = 1
}
</script>

<template>
  <button
    type="button"
    class="yd-a2ui-image-trigger"
    :aria-label="t('a2ui.preview_image')"
    :title="t('a2ui.preview_image')"
    @click="open = true"
  >
    <slot />
    <span class="yd-a2ui-image-badge" aria-hidden="true">
      <YdIcon name="maximize-2" :size="12" decorative />
    </span>
  </button>

  <YdDialog v-model="open" :title="label" size="xl" panel-class="yd-file-preview-dialog">
    <div
      class="yd-file-preview-dialog-toolbar"
      role="toolbar"
      :aria-label="t('a2ui.preview_image')"
    >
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
      <span class="flex-1" />
      <YdButton
        variant="ghost"
        tone="neutral"
        size="xs"
        icon-only
        icon="minimize-2"
        :aria-label="t('a2ui.preview_restore')"
        :title="t('a2ui.preview_restore')"
        @click="open = false"
      />
    </div>
    <A2uiPreviewBody
      fill
      kind="image"
      :url="url"
      :name="name"
      :description="alt"
      :zoom="zoom"
      :image-failed="imageFailed"
      @retry="imageFailed = false"
      @image-load="imageFailed = false"
      @image-error="imageFailed = true"
    />
    <span class="sr-only" aria-live="polite">
      {{ t('a2ui.preview_zoom_level', { percent: formatPreviewZoom(zoom) }) }}
    </span>
  </YdDialog>
</template>
