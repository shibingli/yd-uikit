<script setup lang="ts">
/*
 * Locale switch as a single cycling button or a dropdown menu.
 * 单按钮循环或下拉菜单形式的语言切换。
 */
import { computed } from 'vue'
import { useYdConfig, useYdI18n } from '../../../config'
import type { YdLocaleOption, YdSize } from '../../../types'
import YdButton from '../../primitives/YdButton/YdButton.vue'
import YdIcon from '../../primitives/YdIcon/YdIcon.vue'
import YdPopover from '../../overlays/YdPopover/YdPopover.vue'

const props = withDefaults(
  defineProps<{
    variant?: 'button' | 'dropdown'
    size?: YdSize
    locales?: YdLocaleOption[]
    showIcon?: boolean
    showLabel?: boolean
    ariaLabel?: string
  }>(),
  {
    variant: 'button',
    size: 'sm',
    locales: undefined,
    showIcon: true,
    showLabel: false,
    ariaLabel: undefined,
  },
)

const emit = defineEmits<{ change: [locale: string] }>()
const { locale, controller, t } = useYdI18n()
const config = useYdConfig()
const options = computed(() => props.locales ?? config.localeOptions.value)

function optionLabel(option: YdLocaleOption): string {
  if (option.label) return option.label
  if (option.labelKey) return t(option.labelKey)
  if (option.value === 'zh-CN') return t('locale.zh_cn')
  if (option.value === 'en-US') return t('locale.en_us')
  return option.value
}

const currentLabel = computed(() => {
  const option = options.value.find((item) => item.value === locale.value)
  return option ? optionLabel(option) : locale.value
})
const shortLabel = computed(() => {
  if (locale.value.startsWith('zh')) return t('locale.short_zh')
  if (locale.value.startsWith('en')) return t('locale.short_en')
  return locale.value.slice(0, 2).toUpperCase()
})

function setLocale(value: string): void {
  controller.setLocale(value)
  emit('change', value)
}

function cycle(): void {
  const values = options.value.map((option) => option.value)
  const index = values.indexOf(locale.value)
  const next = values[(index + 1) % Math.max(1, values.length)]
  if (next) setLocale(next)
}
</script>

<template>
  <YdButton
    v-if="variant === 'button'"
    variant="outline"
    tone="neutral"
    :size="size"
    :icon="showIcon ? 'languages' : undefined"
    :aria-label="ariaLabel || t('locale.switch')"
    :title="t('locale.current', { locale: currentLabel })"
    @click="cycle"
  >
    <span v-if="showLabel">{{ currentLabel }}</span>
    <span v-else class="yd-numeric text-xs">{{ shortLabel }}</span>
  </YdButton>

  <YdPopover v-else placement="bottom-end" :title="t('locale.switch')">
    <template #trigger="{ attrs, open }">
      <YdButton
        variant="outline"
        tone="neutral"
        :size="size"
        icon="languages"
        v-bind="attrs"
        :aria-label="ariaLabel || t('locale.switch')"
      >
        <span>{{ showLabel ? currentLabel : shortLabel }}</span>
        <YdIcon name="chevron-down" :size="12" decorative :class="open ? 'rotate-180' : undefined" />
      </YdButton>
    </template>
    <template #default="{ close }">
      <div role="menu" :aria-label="t('locale.label')" class="flex flex-col gap-0.5">
        <button
          v-for="option in options"
          :key="option.value"
          type="button"
          class="yd-menu-item"
          role="menuitemradio"
          :aria-checked="option.value === locale ? 'true' : 'false'"
          @click="setLocale(option.value); close()"
        >
          <span class="flex-1">{{ optionLabel(option) }}</span>
          <YdIcon v-if="option.value === locale" name="check" :size="14" decorative class="text-primary" />
        </button>
      </div>
    </template>
  </YdPopover>
</template>