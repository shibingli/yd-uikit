<script setup lang="ts">
import { vYdStyle } from '@/directives/ydStyle'
/*
 * Renders one A2UI surface from a protocol store. All state is resolved through the shared
 * runtime; no protocol data is evaluated as code.
 * 从协议存储渲染单个 A2UI 表面。所有状态经共享运行时解析；协议数据不会被当作代码执行。
 */
import { createA2uiStore, type A2uiStore } from '@yd-uikit/headless'
import { computed, onBeforeUnmount, onMounted, provide, reactive, ref, watch } from 'vue'
import { useYdI18n } from '../config'
import A2uiNode from './A2uiNode.vue'
import { A2UI_RUNTIME, type A2uiRuntime } from './runtime'

const props = withDefaults(
  defineProps<{
    store?: A2uiStore
    surfaceId: string
    readonly?: boolean
    ariaLabel?: string
  }>(),
  {
    store: undefined,
    readonly: false,
    ariaLabel: undefined,
  },
)

const emit = defineEmits<{
  action: [payload: unknown]
  'function-call': [payload: unknown]
}>()
const { t } = useYdI18n()
const fallbackStore = createA2uiStore()
const store = computed(() => props.store ?? fallbackStore)
const version = ref(store.value.getSurfaceVersion(props.surfaceId))
let unsubscribe: (() => void) | null = null

function subscribe(): void {
  unsubscribe?.()
  const current = store.value
  version.value = current.getSurfaceVersion(props.surfaceId)
  unsubscribe = current.subscribe(() => {
    version.value = current.getSurfaceVersion(props.surfaceId)
  })
}

onMounted(subscribe)
watch([store, () => props.surfaceId], subscribe)
onBeforeUnmount(() => {
  unsubscribe?.()
  unsubscribe = null
})

const surface = computed(() => {
  void version.value
  return store.value.getSurface(props.surfaceId)
})
const rootId = computed(() => surface.value?.rootId ?? 'root')
const hasRoot = computed(() => Boolean(surface.value?.components.has(rootId.value)))
const label = computed(
  () =>
    props.ariaLabel ||
    (typeof surface.value?.theme.agentDisplayName === 'string'
      ? `${t('a2ui.surface')} · ${surface.value.theme.agentDisplayName}`
      : t('a2ui.surface')),
)
const surfaceStyle = computed(() => {
  const style: Record<string, string> = {}
  const primary = surface.value?.theme.primaryColor
  if (typeof primary === 'string' && /^#[0-9a-fA-F]{6}$/.test(primary)) {
    style['--color-primary'] = primary
    const r = Number.parseInt(primary.slice(1, 3), 16)
    const g = Number.parseInt(primary.slice(3, 5), 16)
    const b = Number.parseInt(primary.slice(5, 7), 16)
    const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
    style['--color-on-primary'] = luminance > 0.6 ? '#111827' : '#ffffff'
  }
  const background = surface.value?.theme.backgroundColor
  if (typeof background === 'string' && /^#[0-9a-fA-F]{6}$/.test(background)) {
    style['--color-background'] = background
  }
  const foreground = surface.value?.theme.foregroundColor
  if (typeof foreground === 'string' && /^#[0-9a-fA-F]{6}$/.test(foreground)) {
    style['--color-foreground'] = foreground
  }
  return style
})

const runtime: A2uiRuntime = {
  get store() {
    return store.value
  },
  get surfaceId() {
    return props.surfaceId
  },
  get readonly() {
    return props.readonly
  },
  version,
  localValues: reactive({}),
  activeTabs: reactive({}),
  modals: reactive({}),
  dispatch(sourceId, action, scope) {
    const payload = store.value.buildAction(props.surfaceId, sourceId, action, scope)
    if (payload) {
      emit('action', payload)
      if ('functionCall' in payload) emit('function-call', payload)
    }
    return payload
  },
  setData(path, value) {
    if (props.readonly) return
    store.value.setData(props.surfaceId, path, value)
  },
}

provide(A2UI_RUNTIME, runtime)

defineExpose({ store, surface, version })
</script>

<template>
  <div class="yd-a2ui-surface" v-yd-style="surfaceStyle" role="group" :aria-label="label">
    <A2uiNode v-if="surface && hasRoot" :key="`${surface.id}:${rootId}`" :node-id="rootId" scope="" />
    <div v-else class="yd-empty" role="status">
      <p class="text-sm text-subtle">{{ t('a2ui.empty') }}</p>
    </div>
  </div>
</template>