<script setup lang="ts">
/*
 * Metric card for dashboards: title, value, trend and supporting description.
 * 仪表盘指标卡片：标题、数值、趋势与辅助说明。
 */
import type { YdTone } from '../../../types'
import { useYdI18n } from '../../../config'
import YdIcon from '../../primitives/YdIcon/YdIcon.vue'
import YdSkeleton from '../../primitives/YdSkeleton/YdSkeleton.vue'

const props = withDefaults(
  defineProps<{
    title: string
    value?: string | number
    description?: string
    icon?: string
    tone?: YdTone
    trend?: 'up' | 'down' | 'flat'
    delta?: string
    loading?: boolean
    clickable?: boolean
  }>(),
  {
    value: '',
    description: '',
    icon: undefined,
    tone: 'primary',
    trend: 'flat',
    delta: '',
    loading: false,
    clickable: false,
  },
)

const { t } = useYdI18n()
const emit = defineEmits<{ click: [event: MouseEvent | KeyboardEvent] }>()

function activate(event: MouseEvent | KeyboardEvent): void {
  emit('click', event)
}

function onKeydown(event: KeyboardEvent): void {
  if (!props.clickable) return
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    activate(event)
  }
}
</script>

<template>
  <div
    class="yd-card flex min-w-0 flex-col gap-2 p-4"
    :class="clickable ? 'cursor-pointer focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2' : undefined"
    :role="clickable ? 'button' : undefined"
    :tabindex="clickable ? 0 : undefined"
    @click="clickable && activate($event)"
    @keydown="onKeydown"
  >
    <div class="flex items-start justify-between gap-2">
      <p class="text-xs font-medium text-muted">{{ title }}</p>
      <span
        v-if="icon"
        class="grid size-8 place-items-center rounded-full"
        :class="{
          'bg-primary-soft text-primary': tone === 'primary',
          'bg-danger-soft text-danger': tone === 'danger',
          'bg-success-soft text-success': tone === 'success',
          'bg-warning-soft text-warning': tone === 'warning',
          'bg-surface-2 text-muted': tone === 'neutral',
          'bg-info-soft text-info': tone === 'info',
        }"
        aria-hidden="true"
      >
        <YdIcon :name="icon" :size="16" decorative />
      </span>
    </div>
    <div v-if="loading" class="py-1">
      <YdSkeleton width="55%" :height="24" />
    </div>
    <p v-else class="yd-numeric text-2xl font-semibold leading-tight text-foreground">
      {{ value }}
    </p>
    <div class="flex flex-wrap items-center gap-1.5 text-xs">
      <span
        v-if="delta"
        class="inline-flex items-center gap-0.5 font-medium"
        :class="
          trend === 'up'
            ? 'text-success'
            : trend === 'down'
              ? 'text-danger'
              : 'text-muted'
        "
      >
        <YdIcon
          :name="trend === 'up' ? 'trending-up' : trend === 'down' ? 'trending-down' : 'minus'"
          :size="13"
          decorative
        />
        {{ delta }}
      </span>
      <span v-if="description" class="text-subtle">{{ description }}</span>
    </div>
    <div v-if="$slots.footer" class="mt-auto border-t border-border pt-2 text-xs text-muted">
      <slot name="footer" />
    </div>
    <span class="sr-only">{{ t('chart.tooltip_value', { label: title, value: String(value) }) }}</span>
  </div>
</template>