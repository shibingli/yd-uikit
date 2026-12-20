<script setup lang="ts">
/*
 * Wires i18n, theme, density, control size and teleport target into the component tree.
 * 将 i18n、主题、密度、控件尺寸与传送目标接入组件树。
 */
import {
  createI18nController,
  createThemeController,
  type I18nController,
  type ThemeController,
  type YdDensity,
  type YdLocaleMessages,
  type YdThemeMode,
} from '@yd-uikit/headless'
import type { YdControlSize } from '@yd-uikit/tokens'
import { onBeforeUnmount, onMounted, provide, watch } from 'vue'
import {
  buildConfigContext,
  provideYdConfig,
  type YdConfigContext,
  type YdLocaleOption,
} from '../../../config'
import YdToastViewport from '../../feedback/YdToastViewport/YdToastViewport.vue'

const props = withDefaults(
  defineProps<{
    i18n?: I18nController
    theme?: ThemeController
    locale?: string
    fallbackLocale?: string
    messages?: YdLocaleMessages
    detect?: boolean
    themeMode?: YdThemeMode
    density?: YdDensity
    size?: YdControlSize
    localeOptions?: YdLocaleOption[]
    teleportTo?: string | HTMLElement
    persist?: boolean
    withToasts?: boolean
  }>(),
  {
    i18n: undefined,
    theme: undefined,
    locale: undefined,
    fallbackLocale: undefined,
    messages: undefined,
    detect: false,
    themeMode: undefined,
    density: undefined,
    size: 'md',
    localeOptions: undefined,
    teleportTo: undefined,
    persist: true,
    withToasts: true,
  },
)

const ownsI18n = !props.i18n
const ownsTheme = !props.theme
const i18n =
  props.i18n ??
  createI18nController({
    locale: props.locale,
    fallbackLocale: props.fallbackLocale,
    messages: props.messages,
    persist: props.persist,
    // Detection is opt-in so SSR and hydration both start from the documented zh-CN default.
    // 语言检测需显式开启，确保 SSR 与客户端水合都从文档约定的默认 zh-CN 开始。
    detect: props.detect,
  })
const theme =
  props.theme ??
  createThemeController({
    // Only pass explicit overrides so persisted mode/density remain authoritative.
    // 仅传递显式覆盖值，使持久化的主题/密度保持最高优先级。
    ...(props.themeMode !== undefined ? { mode: props.themeMode } : {}),
    ...(props.density !== undefined ? { density: props.density } : {}),
    persist: props.persist,
  })

const built: { context: YdConfigContext; dispose: () => void } = buildConfigContext(i18n, theme, {
  size: props.size,
  localeOptions: props.localeOptions,
  teleportTo: props.teleportTo,
})
provideYdConfig(built.context)
// Keep an explicit provide for tools that inspect the key directly. | 为直接检查键的工具显式提供。
provide(Symbol.for('yd-uikit-config'), built.context)

watch(
  () => props.locale,
  (value) => {
    if (value) i18n.setLocale(value)
  },
  { immediate: true },
)
watch(
  () => props.messages,
  (value) => {
    if (!value) return
    for (const [locale, dictionary] of Object.entries(value)) {
      i18n.addMessages(locale, dictionary)
    }
  },
  { deep: true, immediate: true },
)
watch(
  () => props.fallbackLocale,
  (value) => {
    if (value) i18n.setFallbackLocale(value)
  },
  { immediate: true },
)
watch(
  () => props.themeMode,
  (value) => {
    if (value) theme.setMode(value)
  },
  { immediate: true },
)
watch(
  () => props.density,
  (value) => {
    if (value) theme.setDensity(value)
  },
  { immediate: true },
)
watch(
  () => props.size,
  (value) => {
    built.context.size.value = value
  },
)
watch(
  () => props.localeOptions,
  (value) => {
    if (value) built.context.localeOptions.value = value
  },
  { deep: true },
)
watch(
  () => props.teleportTo,
  (value) => {
    built.context.teleportTo.value = value
  },
)

onMounted(() => {
  // Hydrate only after mount so SSR and the first client render share deterministic defaults;
  // explicit props were applied during setup, so they stay ahead of persisted values.
  // 仅在挂载后采纳持久化状态，使 SSR 与客户端首帧共享确定默认值；
  // 显式 props 已在 setup 阶段生效，因此始终优先于持久化值。
  i18n.revive()
  if (ownsI18n) i18n.hydrate()
  i18n.syncDocumentLang()
  theme.revive()
  if (ownsTheme) theme.hydrate()
})

onBeforeUnmount(() => {
  built.dispose()
  if (ownsI18n) i18n.destroy()
  if (ownsTheme) theme.destroy()
})

defineExpose({ i18n, theme, config: built.context })
</script>

<template>
  <slot />
  <YdToastViewport v-if="withToasts" />
</template>