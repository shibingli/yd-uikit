<script setup lang="ts">
/*
 * Accessible tabs with automatic activation, overflow and panel slots.
 * 可访问标签页，支持自动激活、横向滚动与面板插槽。
 */
import { computed, nextTick, ref, useId, watch } from 'vue'
import type { YdTabItem } from '../../../types'
import { useYdI18n } from '../../../config'
import YdBadge from '../../primitives/YdBadge/YdBadge.vue'
import YdIcon from '../../primitives/YdIcon/YdIcon.vue'

const props = withDefaults(
  defineProps<{
    items: YdTabItem[]
    variant?: 'line' | 'segment'
    orientation?: 'horizontal' | 'vertical'
    ariaLabel?: string
    addable?: boolean
    addLabel?: string
    /** Fall back to the first enabled tab when the model value is empty. | 模型值为空时是否自动选中第一个可用标签。 */
    autoSelect?: boolean
    /** Render the tabpanel wrapper and slot content. | 是否渲染面板容器与插槽内容。 */
    panel?: boolean
  }>(),
  {
    variant: 'line',
    orientation: 'horizontal',
    ariaLabel: undefined,
    addable: false,
    addLabel: '',
    autoSelect: true,
    panel: true,
  },
)

const active = defineModel<string>()
const emit = defineEmits<{
  change: [key: string]
  close: [key: string]
  add: []
}>()
const { t } = useYdI18n()
const autoId = useId()
const tabRefs = ref<Record<string, HTMLElement | null>>({})
const bottomId = `${autoId}-tablist`

const enabledItems = computed(() => props.items.filter((item) => !item.disabled))
const currentKey = computed(() => {
  if (active.value && props.items.some((item) => item.key === active.value && !item.disabled)) {
    return active.value
  }
  return props.autoSelect ? enabledItems.value[0]?.key ?? '' : ''
})
const tabbableKey = computed(() => currentKey.value || enabledItems.value[0]?.key || '')
const activeItem = computed(() => props.items.find((item) => item.key === currentKey.value) ?? null)
const navLabel = computed(() => props.ariaLabel || t('tabs.label'))

// Keep the model in sync when the resolved tab changes (for example an active tab becomes
// disabled in place). Immediate sync initialises the model without emitting a mount event.
// 解析出的标签变化时同步模型（例如活动标签被就地禁用）。首次同步仅初始化，不发送挂载事件。
watch(
  currentKey,
  (key, previous) => {
    if (!props.autoSelect || !key || active.value === key) return
    active.value = key
    if (previous !== undefined) emit('change', key)
  },
  { immediate: true },
)

function tabId(key: string): string {
  return `${autoId}-tab-${key}`
}

function panelId(key: string): string {
  return `${autoId}-panel-${key}`
}

function setTabRef(key: string, element: Element | null): void {
  tabRefs.value[key] = element instanceof HTMLElement ? element : null
}

function select(key: string, focus = false): void {
  const item = props.items.find((entry) => entry.key === key)
  if (!item || item.disabled) return
  active.value = key
  emit('change', key)
  if (focus) void nextTick(() => tabRefs.value[key]?.focus())
}

function move(direction: 1 | -1): void {
  const list = enabledItems.value
  if (list.length === 0) return
  const index = list.findIndex((item) => item.key === currentKey.value)
  const next = list[(index + direction + list.length) % list.length]
  select(next.key, true)
}

function onKeydown(event: KeyboardEvent): void {
  const horizontal = props.orientation === 'horizontal'
  if ((horizontal && event.key === 'ArrowRight') || (!horizontal && event.key === 'ArrowDown')) {
    event.preventDefault()
    move(1)
  } else if ((horizontal && event.key === 'ArrowLeft') || (!horizontal && event.key === 'ArrowUp')) {
    event.preventDefault()
    move(-1)
  } else if (event.key === 'Home') {
    event.preventDefault()
    const first = enabledItems.value[0]
    if (first) select(first.key, true)
  } else if (event.key === 'End') {
    event.preventDefault()
    const last = enabledItems.value.at(-1)
    if (last) select(last.key, true)
  }
}

defineExpose({ select, active: currentKey })
</script>

<template>
  <div
    class="flex min-w-0 flex-col gap-3"
    :class="orientation === 'vertical' ? 'md:flex-row' : undefined"
  >
    <div
      class="flex min-w-0 items-center gap-1"
      :class="orientation === 'vertical' ? 'md:flex-col md:items-stretch' : undefined"
    >
      <div
        :id="bottomId"
        class="yd-tablist min-w-0 flex-1"
        :class="[
          variant === 'segment' ? 'yd-segmented' : undefined,
          orientation === 'vertical' ? 'md:flex-col md:border-b-0' : undefined,
        ]"
        role="tablist"
        :aria-label="navLabel"
        :aria-orientation="orientation"
        @keydown="onKeydown"
      >
        <div
          v-for="item in items"
          :id="tabId(item.key)"
          :key="item.key"
          :ref="(element) => setTabRef(item.key, element as Element | null)"
          class="yd-tab"
          :class="[
            variant === 'segment' ? 'flex-1 justify-center md:flex-none' : undefined,
            orientation === 'vertical' ? 'md:justify-start' : undefined,
          ]"
          role="tab"
          :data-variant="variant === 'segment' ? 'segment' : undefined"
          :aria-selected="currentKey === item.key ? 'true' : 'false'"
          :aria-controls="panel && currentKey === item.key ? panelId(item.key) : undefined"
          :aria-disabled="item.disabled ? 'true' : undefined"
          :tabindex="tabbableKey === item.key ? 0 : -1"
          @click="select(item.key)"
          @keydown.enter.prevent="select(item.key)"
          @keydown.space.prevent="select(item.key)"
          @keydown.delete.prevent="item.closable && emit('close', item.key)"
        >
          <YdIcon v-if="item.icon" :name="item.icon" :size="15" decorative />
          <span class="truncate">{{ item.label }}</span>
          <YdBadge v-if="item.badge !== undefined" :count="Number(item.badge) || undefined" :label="typeof item.badge === 'string' ? item.badge : undefined" tone="primary" variant="soft" />
          <button
            v-if="item.closable"
            type="button"
            class="ml-1 rounded-sm p-0.5 text-subtle"
            :aria-label="t('tabs.close')"
            @click.stop="emit('close', item.key)"
            @keydown.stop
          >
            <YdIcon name="x" :size="12" decorative />
          </button>
        </div>
      </div>
      <button
        v-if="addable"
        type="button"
        class="yd-page-btn shrink-0"
        :aria-label="addLabel || t('common.open')"
        @click="emit('add')"
      >
        <YdIcon name="plus" :size="15" decorative />
      </button>
    </div>
    <div
      v-if="panel && currentKey"
      :id="panelId(currentKey)"
      class="min-w-0 flex-1"
      role="tabpanel"
      :aria-labelledby="tabId(currentKey)"
      tabindex="0"
    >
      <slot :name="`panel-${currentKey}`" :item="activeItem" :active="currentKey">
        <slot :item="activeItem" :active="currentKey" />
      </slot>
    </div>
  </div>
</template>