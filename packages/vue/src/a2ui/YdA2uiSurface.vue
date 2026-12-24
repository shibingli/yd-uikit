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
import YdAlert from '../components/feedback/YdAlert/YdAlert.vue'
import A2uiNode from './A2uiNode.vue'
import {
  A2UI_RUNTIME,
  type A2uiCatalogs,
  type A2uiRenderText,
  type A2uiRuntime,
} from './runtime'

const props = withDefaults(
  defineProps<{
    store?: A2uiStore
    surfaceId: string
    readonly?: boolean
    ariaLabel?: string
    /** Host catalogs keyed by catalog id, then component type. | 宿主目录：目录 ID → 组件类型 → 组件。 */
    catalogs?: A2uiCatalogs
    /** Optional renderer for basic Text content. | 基础 Text 内容的可选渲染器。 */
    renderText?: A2uiRenderText
  }>(),
  {
    store: undefined,
    readonly: false,
    ariaLabel: undefined,
    catalogs: undefined,
    renderText: undefined,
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
// Action failures are visible in place; protocol details stay in the store warning log.
// 动作失败在界面上就地可见；协议细节保留在 store 警告日志中。
const actionWarning = ref(false)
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

type RgbColor = readonly [number, number, number]

function parseHexColor(value: unknown): { css: string; rgb: RgbColor } | null {
  if (typeof value !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(value)) return null
  return {
    css: value.toLowerCase(),
    rgb: [
      Number.parseInt(value.slice(1, 3), 16),
      Number.parseInt(value.slice(3, 5), 16),
      Number.parseInt(value.slice(5, 7), 16),
    ],
  }
}

function channelLuminance(channel: number): number {
  const value = channel / 255
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

function relativeLuminance([red, green, blue]: RgbColor): number {
  return (
    0.2126 * channelLuminance(red) +
    0.7152 * channelLuminance(green) +
    0.0722 * channelLuminance(blue)
  )
}

function contrastRatio(left: RgbColor, right: RgbColor): number {
  const high = Math.max(relativeLuminance(left), relativeLuminance(right))
  const low = Math.min(relativeLuminance(left), relativeLuminance(right))
  return (high + 0.05) / (low + 0.05)
}

// Only override a pair when both values are valid and reach AA together.
// 仅当两个值都合法且组合达到 AA 时才覆盖，否则回退默认 Token。
function accessiblePair(
  background: { css: string; rgb: RgbColor } | null,
  foreground: { css: string; rgb: RgbColor } | null,
): { background: string; foreground: string } | null {
  if (!background || !foreground) return null
  if (contrastRatio(background.rgb, foreground.rgb) < 4.5) return null
  return { background: background.css, foreground: foreground.css }
}

// Pick the neutral text colour with the stronger contrast; refuse mid-tones below AA.
// 选择对比度更高的中性文字色；低于 AA 的中间色不覆盖默认 Token。
function readableOnPrimary(primary: RgbColor): string | null {
  const black: RgbColor = [0, 0, 0]
  const white: RgbColor = [255, 255, 255]
  const blackRatio = contrastRatio(primary, black)
  const whiteRatio = contrastRatio(primary, white)
  if (Math.max(blackRatio, whiteRatio) < 4.5) return null
  return whiteRatio >= blackRatio ? 'white' : 'black'
}

const surfaceStyle = computed(() => {
  const style: Record<string, string> = {}
  const theme = surface.value?.theme
  const primary = parseHexColor(theme?.primaryColor)
  const onPrimary = primary ? readableOnPrimary(primary.rgb) : null
  if (primary && onPrimary) {
    style['--color-primary'] = primary.css
    style['--color-on-primary'] = onPrimary
  }
  const pair = accessiblePair(
    parseHexColor(theme?.backgroundColor),
    parseHexColor(theme?.foregroundColor),
  )
  if (pair) {
    style['--color-background'] = pair.background
    style['--color-foreground'] = pair.foreground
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
  get catalogs() {
    return props.catalogs
  },
  get renderText() {
    return props.renderText
  },
  version,
  localValues: reactive({}),
  activeTabs: reactive({}),
  modals: reactive({}),
  dispatch(sourceId, action, scope) {
    if (props.readonly) return null
    const payload = store.value.buildAction(props.surfaceId, sourceId, action, scope)
    if (payload) {
      actionWarning.value = false
      emit('action', payload)
      if ('functionCall' in payload) emit('function-call', payload)
    } else if (action !== undefined && action !== null) {
      // An action was supplied but could not be normalized or dispatched.
      // 已提供动作但无法归一化或派发时显式提示。
      actionWarning.value = true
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
    <YdAlert
      v-if="actionWarning"
      tone="warning"
      :title="t('a2ui.action_failed')"
      class="mb-2"
    />
    <A2uiNode v-if="surface && hasRoot" :key="`${surface.id}:${rootId}`" :node-id="rootId" scope="" />
    <div v-else class="yd-empty" role="status">
      <p class="text-sm text-subtle">{{ t('a2ui.empty') }}</p>
    </div>
  </div>
</template>