<script setup lang="ts">
/*
 * Playground entry: wires the shared i18n dictionary, persisted locale and theme provider.
 * 演练场入口：接入共享 i18n 词典、持久化语言与主题配置提供者。
 */
import { YdConfigProvider } from '@yd-uikit/vue'
import PlaygroundShell from './PlaygroundShell.vue'
import { playgroundMessages, resolveInitialPlaygroundLocale } from './i18n'

const initialLocale = resolveInitialPlaygroundLocale()
</script>

<template>
  <YdConfigProvider
    :locale="initialLocale"
    fallback-locale="zh-CN"
    :messages="playgroundMessages"
    :persist="true"
  >
    <PlaygroundShell />
  </YdConfigProvider>
</template>