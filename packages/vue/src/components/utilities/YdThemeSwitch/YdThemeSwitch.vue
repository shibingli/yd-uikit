<script setup lang="ts">
/*
 * Theme switch as a single toggle or a three-mode dropdown (light/dark/system).
 * 单按钮切换或明/暗/跟随系统三种模式下拉的主题切换。
 */
import { computed } from 'vue'
import type { YdThemeMode } from '@yd-uikit/headless'
import { useYdI18n, useYdTheme } from '../../../config'
import type { YdSize } from '../../../types'
import YdButton from '../../primitives/YdButton/YdButton.vue'
import YdIcon from '../../primitives/YdIcon/YdIcon.vue'
import YdPopover from '../../overlays/YdPopover/YdPopover.vue'

withDefaults(
  defineProps<{
    variant?: 'button' | 'dropdown'
    size?: YdSize
    showLabel?: boolean
    ariaLabel?: string
  }>(),
  {
    variant: 'button',
    size: 'sm',
    showLabel: false,
    ariaLabel: undefined,
  },
)

const emit = defineEmits<{ change: [mode: YdThemeMode] }>()
const { t } = useYdI18n()
const { mode, resolved, setMode, toggle } = useYdTheme()

const modes = computed<Array<{ value: YdThemeMode; icon: string; label: string }>>(() => [
  { value: 'light', icon: 'sun', label: t('theme.light') },
  { value: 'dark', icon: 'moon', label: t('theme.dark') },
  { value: 'system', icon: 'monitor', label: t('theme.system') },
])
const currentModeLabel = computed(() => modes.value.find((item) => item.value === mode.value)?.label ?? '')
const icon = computed(() => (resolved.value === 'dark' ? 'moon' : 'sun'))

function choose(next: YdThemeMode): void {
  setMode(next)
  emit('change', next)
}

function onToggle(): void {
  const next = toggle()
  emit('change', next)
}
</script>

<template>
  <YdButton
    v-if="variant === 'button'"
    variant="outline"
    tone="neutral"
    :size="size"
    :icon="icon"
    :aria-label="ariaLabel || t('theme.switch')"
    :title="t('theme.current', { theme: currentModeLabel })"
    @click="onToggle"
  >
    <span v-if="showLabel">{{ currentModeLabel }}</span>
  </YdButton>

  <YdPopover v-else placement="bottom-end" :title="t('theme.switch')">
    <template #trigger="{ attrs, open }">
      <YdButton
        variant="outline"
        tone="neutral"
        :size="size"
        :icon="mode === 'system' ? 'monitor' : icon"
        v-bind="attrs"
        :aria-label="ariaLabel || t('theme.switch')"
        :title="t('theme.current', { theme: currentModeLabel })"
      >
        <span v-if="showLabel">{{ currentModeLabel }}</span>
        <YdIcon name="chevron-down" :size="12" decorative :class="open ? 'rotate-180' : undefined" />
      </YdButton>
    </template>
    <template #default="{ close }">
      <div role="menu" :aria-label="t('theme.label')" class="flex flex-col gap-0.5">
        <button
          v-for="item in modes"
          :key="item.value"
          type="button"
          class="yd-menu-item"
          role="menuitemradio"
          :aria-checked="mode === item.value ? 'true' : 'false'"
          @click="choose(item.value); close()"
        >
          <YdIcon :name="item.icon" :size="15" decorative />
          <span class="flex-1">{{ item.label }}</span>
          <YdIcon v-if="mode === item.value" name="check" :size="14" decorative class="text-primary" />
        </button>
      </div>
    </template>
  </YdPopover>
</template>