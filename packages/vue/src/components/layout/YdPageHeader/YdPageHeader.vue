<script setup lang="ts">
/*
 * Page-level header with breadcrumbs, back action, description and actions.
 * 页面级页眉，包含面包屑、返回、描述与操作区。
 */
import { useYdI18n } from '../../../config'
import YdIcon from '../../primitives/YdIcon/YdIcon.vue'

withDefaults(
  defineProps<{
    title?: string
    description?: string
    showBack?: boolean
    backLabel?: string
    /** Renders the back control as a real link, preserving middle-click/new-tab. | 返回控件渲染为真实链接，支持中键与新标签打开。 */
    backHref?: string
    sticky?: boolean
  }>(),
  {
    title: '',
    description: '',
    showBack: false,
    backLabel: '',
    backHref: undefined,
    sticky: false,
  },
)

const emit = defineEmits<{ back: [event: MouseEvent] }>()
const { t } = useYdI18n()
</script>

<template>
  <header
    class="yd-page-header"
    :class="sticky ? 'sticky top-0 z-10 backdrop-blur' : undefined"
  >
    <div v-if="$slots.breadcrumb" class="mb-2">
      <slot name="breadcrumb" />
    </div>
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="flex min-w-0 flex-1 items-start gap-2">
        <slot name="back" :label="backLabel || t('common.back')" :href="backHref">
          <a
            v-if="showBack && backHref"
            :href="backHref"
            class="yd-page-btn mt-0.5 shrink-0"
            :aria-label="backLabel || t('common.back')"
            :title="backLabel || t('common.back')"
            @click="emit('back', $event)"
          >
            <YdIcon name="arrow-left" :size="16" decorative />
          </a>
          <button
            v-else-if="showBack"
            type="button"
            class="yd-page-btn mt-0.5 shrink-0"
            :aria-label="backLabel || t('common.back')"
            :title="backLabel || t('common.back')"
            @click="emit('back', $event)"
          >
            <YdIcon name="arrow-left" :size="16" decorative />
          </button>
        </slot>
        <div class="min-w-0">
          <h1 class="truncate text-lg font-semibold leading-tight text-foreground">
            <slot name="title">{{ title }}</slot>
          </h1>
          <p v-if="description || $slots.description" class="mt-1 break-words text-sm text-muted">
            <slot name="description">{{ description }}</slot>
          </p>
          <div v-if="$slots.meta" class="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-subtle">
            <slot name="meta" />
          </div>
        </div>
      </div>
      <div v-if="$slots.actions" class="flex w-full flex-wrap items-center gap-2 sm:w-auto">
        <slot name="actions" />
      </div>
    </div>
    <div v-if="$slots.tabs" class="mt-3">
      <slot name="tabs" />
    </div>
  </header>
</template>