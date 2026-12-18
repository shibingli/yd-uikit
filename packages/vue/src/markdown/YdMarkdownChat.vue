<script setup lang="ts">
/*
 * AI chat with sanitised Markdown message bodies; all other behaviour is YdChatPanel.
 * 使用净化 Markdown 消息主体的 AI 会话；其余行为由 YdChatPanel 提供。
 */
import { computed } from 'vue'
import YdChatPanel from '../components/data/YdChatPanel/YdChatPanel.vue'
import YdA2uiRenderer from '../a2ui/YdA2uiRenderer.vue'
import YdMarkdownRenderer from './YdMarkdownRenderer.vue'

defineOptions({ inheritAttrs: false })
const emit = defineEmits<{ 'a2ui-action': [payload: unknown]; 'a2ui-function-call': [payload: unknown] }>()
const slots = defineSlots<Record<string, (props: Record<string, unknown>) => unknown>>()
const forwardedSlots = computed(() =>
  Object.entries(slots)
    .filter(([name]) => name !== 'message' && name !== 'a2ui' && name !== 'reasoning')
    .map(([name]) => name),
)
</script>

<template>
  <YdChatPanel v-bind="$attrs">
    <template #message="{ message }">
      <YdMarkdownRenderer :source="message.content" />
    </template>
    <template #reasoning="{ message }">
      <YdMarkdownRenderer :source="message.reasoning ?? ''" />
    </template>
    <template #a2ui="{ message }">
      <YdA2uiRenderer
        v-if="message.a2ui?.length"
        :messages="message.a2ui"
        @action="emit('a2ui-action', $event)"
        @function-call="emit('a2ui-function-call', $event)"
      />
    </template>
    <template v-for="name in forwardedSlots" #[name]="scope">
      <slot :name="name" v-bind="scope" />
    </template>
  </YdChatPanel>
</template>