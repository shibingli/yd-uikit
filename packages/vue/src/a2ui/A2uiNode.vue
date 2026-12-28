<script setup lang="ts">
import { vYdStyle } from '@/directives/ydStyle'
/*
 * Recursive A2UI basic-catalog renderer. Unknown components fail visibly instead of silently.
 * 递归 A2UI 基础目录渲染器。未知组件显式失败，而不是静默丢弃。
 */
import {
  A2UI_WARNING_CODES,
  collectA2uiValueWarnings,
  joinA2uiPath,
  mapA2uiIcon,
  resolveA2uiBoolean,
  resolveA2uiNumber,
  resolveA2uiText,
  resolveA2uiValue,
  resolveA2uiPath,
  safeMediaUrl,
  type A2uiChildRef,
  type A2uiComponent,
  type A2uiComponentContext,
  type A2uiSurface,
} from '@yd-uikit/headless'
import {
  computed,
  defineComponent,
  inject,
  provide,
  ref,
  type Component,
  type PropType,
  type VNode,
} from 'vue'
import { useYdI18n } from '../config'
import YdAlert from '../components/feedback/YdAlert/YdAlert.vue'
import YdButton from '../components/primitives/YdButton/YdButton.vue'
import YdCheckbox from '../components/primitives/YdCheckbox/YdCheckbox.vue'
import YdCheckboxGroup from '../components/primitives/YdCheckboxGroup/YdCheckboxGroup.vue'
import YdRadioGroup from '../components/primitives/YdRadioGroup/YdRadioGroup.vue'
import YdChart from '../components/data/YdChart/YdChart.vue'
import YdDatePicker from '../components/forms/YdDatePicker/YdDatePicker.vue'
import YdTimePicker from '../components/forms/YdTimePicker/YdTimePicker.vue'
import YdDialog from '../components/overlays/YdDialog/YdDialog.vue'
import YdFormField from '../components/primitives/YdFormField/YdFormField.vue'
import YdIcon from '../components/primitives/YdIcon/YdIcon.vue'
import YdInput from '../components/primitives/YdInput/YdInput.vue'
import YdSlider from '../components/forms/YdSlider/YdSlider.vue'
import YdTextarea from '../components/primitives/YdTextarea/YdTextarea.vue'
import A2uiCatalogBoundary from './A2uiCatalogBoundary.vue'
import A2uiFilePreview from './A2uiFilePreview.vue'
import A2uiImagePreview from './A2uiImagePreview.vue'
import {
  A2UI_MAX_DEPTH,
  A2UI_RECURSION,
  A2UI_RUNTIME,
  type A2uiRecursionContext,
  type A2uiRuntime,
} from './runtime'

const props = defineProps<{ nodeId: string; scope: string }>()
const injectedRuntime = inject(A2UI_RUNTIME)
if (!injectedRuntime) throw new Error('A2uiNode must be rendered inside YdA2uiSurface. | A2uiNode 必须在 YdA2uiSurface 内渲染。')
const runtime: A2uiRuntime = injectedRuntime
// Cyclic or excessively deep component graphs degrade to a visible warning instead of recursing.
// 循环或过深的组件图降级为可见警告，而不是继续递归。
const parentRecursion = inject<A2uiRecursionContext>(A2UI_RECURSION, { ids: [], depth: 0 })
provide(A2UI_RECURSION, {
  ids: [...parentRecursion.ids, props.nodeId],
  depth: parentRecursion.depth + 1,
})
const recursionBlocked = computed(
  () => parentRecursion.depth >= A2UI_MAX_DEPTH || parentRecursion.ids.includes(props.nodeId),
)
const { t } = useYdI18n()
const query = ref('')

const surface = computed<A2uiSurface | undefined>(() => {
  void runtime.version.value
  return runtime.store.getSurface(runtime.surfaceId)
})
const component = computed<A2uiComponent | undefined>(() =>
  surface.value?.components.get(props.nodeId),
)
const nodeType = computed(() => component.value?.type ?? '')
const nodeProps = computed<Record<string, unknown>>(() => component.value?.props ?? {})
const data = computed(() => surface.value?.data)
const childRefs = computed<A2uiChildRef[]>(() =>
  surface.value ? runtime.store.childRefs(surface.value, nodeProps.value.children, props.scope) : [],
)
const required = computed(() =>
  JSON.stringify(nodeProps.value['@checks'] ?? '').includes('required'),
)
const accessibility = computed<Record<string, unknown>>(() => {
  const value = nodeProps.value.accessibility
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
})
// Unsupported @call values never execute; surface one visible degradation notice instead
// of silently rendering an empty value.
// 不支持的 @call 值永不执行；渲染一条可见降级提示，而不是静默渲染空值。
const unresolvedCall = computed(() =>
  collectA2uiValueWarnings(nodeProps.value).includes(A2UI_WARNING_CODES.unresolvedCall),
)
const accessLabel = computed(() =>
  typeof accessibility.value.label === 'string' ? accessibility.value.label : undefined,
)
const weight = computed(() => {
  const value = resolveA2uiNumber(nodeProps.value.weight, data.value, props.scope, 0)
  return value > 0 ? value : 0
})
const weightStyle = computed(() =>
  weight.value > 0 ? { flexGrow: String(weight.value), flexBasis: '0%' } : undefined,
)
// Host catalogs are consulted before the built-in basic catalog, so hosts can override types.
// 先查宿主目录再回退基础目录，因此宿主可以覆盖基础组件类型。
const customComponent = computed<Component | null>(() => {
  const current = surface.value
  const catalogs = runtime.catalogs
  if (!current || !catalogs) return null
  const active = catalogs[current.catalogId]
  return active?.[nodeType.value] ?? catalogs.basic?.[nodeType.value] ?? null
})
// The context never exposes the mutable store: writes go through setData and are
// ignored while read-only. Custom components render as leaves.
// 上下文不暴露可变 store：写入经 setData，只读时被忽略；自定义组件按叶子渲染。
const customContext = computed<A2uiComponentContext | null>(() => {
  const node = component.value
  const current = surface.value
  if (!node || !current) return null
  const nodeScope = props.scope
  return {
    node,
    data: data.value,
    scope: nodeScope,
    surfaceId: current.id,
    catalogId: current.catalogId,
    readonly: runtime.readonly,
    resolveText: (value, scope = nodeScope) => resolveA2uiText(value, data.value, scope),
    resolveValue: (value, scope = nodeScope) => resolveA2uiValue(value, data.value, scope),
    dispatch: (action = nodeProps.value.action, scope = nodeScope) =>
      runtime.readonly ? null : runtime.dispatch(props.nodeId, action, scope),
    setData: (path, value) => {
      if (runtime.readonly) return
      runtime.setData(joinA2uiPath(nodeScope, path), value)
    },
  }
})
// Basic Text can be customised by the host without exposing HTML rendering.
// 宿主可定制基础 Text 展示，但不会引入 HTML 渲染。
const renderedText = computed<string | VNode | null>(() => {
  const resolver = runtime.renderText
  const node = component.value
  if (!resolver || !node) return null
  return resolver(textValue.value, node) ?? null
})
// Renders the optional Text result (plain string or host VNode). | 渲染可选 Text 结果（字符串或宿主 VNode）。
const A2uiRenderedText = defineComponent({
  name: 'YdA2uiRenderedText',
  props: {
    content: {
      type: [String, Object] as PropType<string | VNode | null>,
      default: null,
    },
  },
  setup(renderProps) {
    return () => renderProps.content
  },
})

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function childId(value: unknown): string {
  if (typeof value === 'string') return value
  if (isRecord(value) && typeof value.id === 'string') return value.id
  return ''
}

function singleChild(key: string): A2uiChildRef | null {
  return surface.value ? runtime.store.singleChildRef(surface.value, nodeProps.value[key], props.scope) : null
}

function text(value: unknown): string {
  return resolveA2uiText(value, data.value, props.scope)
}

const textValue = computed(() => text(nodeProps.value.text))
const textVariant = computed(() => String(nodeProps.value.variant ?? 'body'))
const iconRaw = computed(() => nodeProps.value.name)
const iconSvgPath = computed(() => {
  const raw = iconRaw.value
  return isRecord(raw) && 'svgPath' in raw ? text(raw.svgPath) : ''
})
const iconName = computed(() => {
  const raw = iconRaw.value
  if (isRecord(raw) && 'svgPath' in raw) return ''
  return mapA2uiIcon(resolveA2uiValue(raw, data.value, props.scope))
})
const imageUrl = computed(() => safeMediaUrl(text(nodeProps.value.url)))
const imageDescription = computed(() => text(nodeProps.value.description))
type ObjectFit = 'fill' | 'contain' | 'cover' | 'none' | 'scale-down'
const imageStyle = computed(() => {
  const variant = String(nodeProps.value.variant ?? 'mediumFeature')
  const sizes: Record<string, { width: string; height: string; borderRadius: string }> = {
    icon: { width: '1.5rem', height: '1.5rem', borderRadius: '4px' },
    avatar: { width: '2.5rem', height: '2.5rem', borderRadius: '999px' },
    smallFeature: { width: '7.5rem', height: '5rem', borderRadius: '8px' },
    mediumFeature: { width: '12.5rem', height: '8rem', borderRadius: '10px' },
    largeFeature: { width: '20rem', height: '12rem', borderRadius: '10px' },
    header: { width: '100%', height: '12rem', borderRadius: '10px' },
  }
  const size = sizes[variant] ?? sizes.mediumFeature
  const rawFit = String(nodeProps.value.fit ?? 'fill')
  const objectFit: ObjectFit =
    rawFit === 'scaleDown'
      ? 'scale-down'
      : rawFit === 'cover' || rawFit === 'contain' || rawFit === 'none'
        ? rawFit
        : 'fill'
  return { ...size, objectFit, maxWidth: '100%' }
})
const videoUrl = computed(() => safeMediaUrl(text(nodeProps.value.url)))
const videoPoster = computed(() => safeMediaUrl(text(nodeProps.value.posterUrl)))
const audioUrl = computed(() => safeMediaUrl(text(nodeProps.value.url)))
const audioDescription = computed(() => text(nodeProps.value.description))
// Image preview is opt-in per node; FilePreview is the dedicated extension for documents.
// 图片预览按节点显式开启；文档由专用扩展 FilePreview 处理。
const imagePreview = computed(() =>
  resolveA2uiBoolean(nodeProps.value.preview, data.value, props.scope),
)
const filePreviewUrl = computed(() => text(nodeProps.value.url))
const filePreviewName = computed(() => text(nodeProps.value.name ?? nodeProps.value.fileName))
const filePreviewMimeType = computed(() =>
  text(nodeProps.value.mimeType ?? nodeProps.value.mediaType),
)
const filePreviewDescription = computed(() => text(nodeProps.value.description))
const filePreviewHeight = computed(() =>
  resolveA2uiNumber(nodeProps.value.height, data.value, props.scope, 320),
)

const justifyMap: Record<string, string> = {
  start: 'flex-start',
  center: 'center',
  end: 'flex-end',
  spaceAround: 'space-around',
  spaceBetween: 'space-between',
  spaceEvenly: 'space-evenly',
  stretch: 'stretch',
}
const alignMap: Record<string, string> = {
  start: 'flex-start',
  center: 'center',
  end: 'flex-end',
  stretch: 'stretch',
}
const layoutStyle = computed(() => ({
  justifyContent: justifyMap[String(nodeProps.value.justify ?? 'start')] ?? 'flex-start',
  alignItems: alignMap[String(nodeProps.value.align ?? 'stretch')] ?? 'stretch',
}))
const rowStyle = computed(() => ({ ...layoutStyle.value, flexDirection: 'row' as const }))
const columnStyle = computed(() => ({ ...layoutStyle.value, flexDirection: 'column' as const }))
const listStyle = computed(() => ({
  ...layoutStyle.value,
  flexDirection: nodeProps.value.direction === 'horizontal' ? ('row' as const) : ('column' as const),
}))

const buttonVariant = computed(() => {
  const variant = String(nodeProps.value.variant ?? 'default')
  if (variant === 'primary') return 'solid'
  if (variant === 'borderless') return 'ghost'
  return 'outline'
})
const buttonTone = computed(() => (nodeProps.value.variant === 'primary' ? 'primary' : 'neutral'))
const buttonChild = computed(() => singleChild('child'))
const cardChild = computed(() => singleChild('child'))

function dispatch(): void {
  if (runtime.readonly) return
  runtime.dispatch(props.nodeId, nodeProps.value.action, props.scope)
}

function bindingOf(value: unknown): { path: string } | null {
  if (!isRecord(value)) return null
  const atPath = value['@path']
  const plainPath = value.path
  if (typeof atPath === 'string') return { path: atPath }
  if (typeof plainPath === 'string') return { path: plainPath }
  return null
}

function localKey(name: string): string {
  return `${runtime.surfaceId}:${props.scope}:${props.nodeId}:${name}`
}

function boundValue(value: unknown, name: string): unknown {
  const binding = bindingOf(value)
  if (binding) return resolveA2uiPath(data.value, binding.path, props.scope)
  const key = localKey(name)
  if (key in runtime.localValues) return runtime.localValues[key]
  return resolveA2uiValue(value, data.value, props.scope)
}

function setBound(value: unknown, name: string, next: unknown): void {
  if (runtime.readonly) return
  const binding = bindingOf(value)
  if (binding) {
    runtime.setData(joinA2uiPath(props.scope, binding.path), next)
  } else {
    runtime.localValues[localKey(name)] = next
  }
}

const fieldVariant = computed(() => String(nodeProps.value.variant ?? 'shortText'))
const fieldValue = computed(() => String(boundValue(nodeProps.value.value, 'value') ?? ''))
function updateField(value: string | number | null | undefined): void {
  setBound(
    nodeProps.value.value,
    'value',
    fieldVariant.value === 'number'
      ? value === '' || value === null || value === undefined
        ? ''
        : Number(value)
      : (value ?? ''),
  )
}
const checkboxValue = computed(() =>
  Boolean(boundValue(nodeProps.value.value, 'value')),
)
function updateCheckbox(value: boolean): void {
  setBound(nodeProps.value.value, 'value', value)
}

const choiceOptions = computed(() => {
  const options = Array.isArray(nodeProps.value.options) ? nodeProps.value.options : []
  return options
    .filter(isRecord)
    .map((option) => ({
      value: String(option.value ?? ''),
      label: text(option.label),
    }))
})
const filteredChoices = computed(() => {
  const needle = query.value.trim().toLowerCase()
  if (!needle) return choiceOptions.value
  return choiceOptions.value.filter((option) => option.label.toLowerCase().includes(needle))
})
const choiceValue = computed(() => {
  const bound = boundValue(nodeProps.value.value, 'value')
  return Array.isArray(bound) ? bound.map((item) => String(item)) : []
})
const choiceMultiple = computed(() => nodeProps.value.variant === 'multipleSelection')
const choiceChips = computed(() => nodeProps.value.displayStyle === 'chips')
const choiceFilterable = computed(() =>
  resolveA2uiBoolean(nodeProps.value.filterable, data.value, props.scope),
)

function setChoices(values: string[]): void {
  setBound(nodeProps.value.value, 'value', values)
}

function toggleChoice(value: string): void {
  if (choiceMultiple.value) {
    const next = new Set(choiceValue.value)
    if (next.has(value)) next.delete(value)
    else next.add(value)
    setChoices([...next])
  } else {
    setChoices([value])
  }
}

const sliderMin = computed(() => resolveA2uiNumber(nodeProps.value.min, data.value, props.scope, 0))
const sliderMax = computed(() => resolveA2uiNumber(nodeProps.value.max, data.value, props.scope, 100))
const sliderSteps = computed(() => resolveA2uiNumber(nodeProps.value.steps, data.value, props.scope, 0))
const sliderStep = computed(() =>
  sliderSteps.value > 1 ? (sliderMax.value - sliderMin.value) / (sliderSteps.value - 1) : 1,
)
const sliderValue = computed(() => {
  const value = Number(boundValue(nodeProps.value.value, 'value'))
  return Number.isFinite(value) ? value : sliderMin.value
})
function updateSlider(value: number): void {
  setBound(nodeProps.value.value, 'value', value)
}

const dateTimeValue = computed(() => String(boundValue(nodeProps.value.value, 'value') ?? ''))
const enableDate = computed(() =>
  resolveA2uiBoolean(nodeProps.value.enableDate, data.value, props.scope),
)
const enableTime = computed(() =>
  resolveA2uiBoolean(nodeProps.value.enableTime, data.value, props.scope),
)
const showDate = computed(() => enableDate.value || (!enableDate.value && !enableTime.value))
const showTime = computed(() => enableTime.value || (!enableDate.value && !enableTime.value))
const dateValue = computed(() => {
  const value = dateTimeValue.value
  return /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : ''
})
const timeValue = computed(() => {
  const value = dateTimeValue.value
  if (value.includes('T')) return value.slice(11, 19)
  return /^\d{2}:\d{2}/.test(value) ? value.slice(0, 8) : ''
})
function updateDate(value: string | undefined): void {
  if (showTime.value) setBound(nodeProps.value.value, 'value', `${value ?? ''}T${timeValue.value || '00:00:00'}`)
  else setBound(nodeProps.value.value, 'value', value ?? '')
}
function updateTime(value: string | undefined): void {
  if (showDate.value) {
    const date = dateValue.value || new Date().toISOString().slice(0, 10)
    setBound(nodeProps.value.value, 'value', `${date}T${value || '00:00:00'}`)
  } else {
    setBound(nodeProps.value.value, 'value', value ?? '')
  }
}

const tabItems = computed(() => {
  const raw = Array.isArray(nodeProps.value.tabs)
    ? nodeProps.value.tabs
    : Array.isArray(nodeProps.value.tabItems)
      ? nodeProps.value.tabItems
      : []
  return raw.filter(isRecord).map((tab) => ({
    title: text(tab.title),
    child: childId(tab.child),
  }))
})
const tabKey = computed(() => `${runtime.surfaceId}:${props.nodeId}:${props.scope}:tabs`)
const activeTabId = computed(() => {
  const stored = runtime.activeTabs[tabKey.value]
  const ids = tabItems.value.map((tab) => tab.child)
  return stored && ids.includes(stored) ? stored : ids[0] ?? ''
})
const activeTab = computed(() => tabItems.value.find((tab) => tab.child === activeTabId.value) ?? null)
function setTab(id: string): void {
  runtime.activeTabs[tabKey.value] = id
}

const modalKey = computed(() => `${runtime.surfaceId}:${props.nodeId}:${props.scope}:modal`)
const modalOpen = computed({
  get: () => Boolean(runtime.modals[modalKey.value]),
  set: (value: boolean) => {
    runtime.modals[modalKey.value] = value
  },
})
const modalTrigger = computed(() => singleChild('trigger'))
const modalContent = computed(() => singleChild('content'))

function openModal(): void {
  if (runtime.readonly) return
  modalOpen.value = true
}

const chartCategories = computed(() =>
  (Array.isArray(nodeProps.value.categories) ? nodeProps.value.categories : []).map((category) =>
    text(category),
  ),
)
const chartSeries = computed(() => {
  const raw = Array.isArray(nodeProps.value.series) ? nodeProps.value.series : []
  return raw.filter(isRecord).map((series, index) => ({
    key: String(series.key ?? index),
    label: text(series.label ?? t('a2ui.series', { index: index + 1 })),
    ...(typeof series.color === 'string' ? { color: series.color } : {}),
    values: (Array.isArray(series.values) ? series.values : []).map((value) =>
      resolveA2uiNumber(value, data.value, props.scope, 0),
    ),
  }))
})
const chartType = computed<'line' | 'bar' | 'area' | 'pie' | 'sparkline'>(() => {
  const type = String(nodeProps.value.chartType ?? nodeProps.value.type ?? 'line')
  return type === 'bar' || type === 'area' || type === 'pie' || type === 'sparkline'
    ? type
    : 'line'
})
</script>

<template>
  <div
    v-if="component"
    class="min-w-0"
    v-yd-style="weightStyle"
    :data-a2ui-type="nodeType"
    :data-a2ui-id="nodeId"
  >
    <div v-if="unresolvedCall" data-a2ui-warning="unresolved_call" class="mb-2">
      <YdAlert tone="warning" :title="t('a2ui.unresolved_call')" />
    </div>
    <template v-if="recursionBlocked">
      <YdAlert tone="warning" :title="t('a2ui.recursion_blocked')" />
    </template>
    <template v-else-if="customComponent && customContext">
      <A2uiCatalogBoundary
        :component="customComponent"
        :context="customContext"
        :type="nodeType"
      />
    </template>
    <template v-else-if="nodeType === 'Text'">
      <span
        class="yd-a2ui-text block whitespace-pre-wrap"
        :class="textVariant === 'caption' ? 'text-xs text-muted' : 'text-sm text-foreground'"
      >
        <A2uiRenderedText v-if="renderedText !== null" :content="renderedText" />
        <template v-else>{{ textValue }}</template>
      </span>
    </template>

    <template v-else-if="nodeType === 'Image'">
      <A2uiImagePreview
        v-if="imageUrl && imagePreview"
        :url="imageUrl"
        :name="imageDescription"
        :alt="imageDescription || t('a2ui.image_alt')"
      >
        <img
          :src="imageUrl"
          :alt="imageDescription || t('a2ui.image_alt')"
          v-yd-style="imageStyle"
          loading="lazy"
          decoding="async"
          class="block"
        />
      </A2uiImagePreview>
      <img
        v-else-if="imageUrl"
        :src="imageUrl"
        :alt="imageDescription || t('a2ui.image_alt')"
        v-yd-style="imageStyle"
        loading="lazy"
        decoding="async"
        class="block"
      />
      <div v-else class="yd-empty py-4" role="status">{{ t('a2ui.image_alt') }}</div>
    </template>

    <template v-else-if="nodeType === 'FilePreview'">
      <A2uiFilePreview
        :url="filePreviewUrl"
        :name="filePreviewName"
        :mime-type="filePreviewMimeType"
        :description="filePreviewDescription"
        :height="filePreviewHeight"
      />
    </template>

    <template v-else-if="nodeType === 'Icon'">
      <svg
        v-if="iconSvgPath"
        viewBox="0 0 24 24"
        width="20"
        height="20"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        :aria-label="accessLabel"
        :aria-hidden="accessLabel ? undefined : 'true'"
      >
        <path :d="iconSvgPath" />
      </svg>
      <YdIcon
        v-else
        :name="iconName || 'circle'"
        :size="20"
        :title="accessLabel"
        :decorative="!accessLabel"
      />
    </template>

    <template v-else-if="nodeType === 'Video'">
      <video
        v-if="videoUrl"
        :src="videoUrl"
        :poster="videoPoster || undefined"
        controls
        preload="metadata"
        class="max-h-80 w-full rounded-card bg-black"
      >
        <track kind="captions" />
      </video>
    </template>

    <template v-else-if="nodeType === 'AudioPlayer'">
      <div class="flex flex-col gap-1">
        <p v-if="audioDescription" class="text-xs text-muted">{{ audioDescription }}</p>
        <audio v-if="audioUrl" :src="audioUrl" controls preload="metadata" class="w-full" />
      </div>
    </template>

    <template v-else-if="nodeType === 'Row'">
      <div class="yd-a2ui-row flex min-w-0 flex-wrap gap-3" v-yd-style="rowStyle">
        <A2uiNode
          v-for="child in childRefs"
          :key="child.key"
          :node-id="child.id"
          :scope="child.scope"
        />
      </div>
    </template>

    <template v-else-if="nodeType === 'Column'">
      <div class="yd-a2ui-column flex min-w-0 flex-col gap-3" v-yd-style="columnStyle">
        <A2uiNode
          v-for="child in childRefs"
          :key="child.key"
          :node-id="child.id"
          :scope="child.scope"
        />
      </div>
    </template>

    <template v-else-if="nodeType === 'List'">
      <div class="yd-a2ui-list flex min-w-0 gap-2" v-yd-style="listStyle">
        <A2uiNode
          v-for="child in childRefs"
          :key="child.key"
          :node-id="child.id"
          :scope="child.scope"
        />
      </div>
    </template>

    <template v-else-if="nodeType === 'Card'">
      <div class="yd-card p-3">
        <A2uiNode
          v-if="cardChild"
          :node-id="cardChild.id"
          :scope="cardChild.scope"
        />
      </div>
    </template>

    <template v-else-if="nodeType === 'Tabs'">
      <div class="flex flex-col gap-3">
        <div class="yd-tablist" role="tablist" :aria-label="accessLabel || t('a2ui.tabs')">
          <button
            v-for="tab in tabItems"
            :key="tab.child"
            type="button"
            class="yd-tab"
            role="tab"
            :aria-selected="tab.child === activeTabId ? 'true' : 'false'"
            @click="setTab(tab.child)"
          >
            {{ tab.title }}
          </button>
        </div>
        <A2uiNode
          v-if="activeTab"
          :key="activeTab.child"
          :node-id="activeTab.child"
          :scope="scope"
        />
      </div>
    </template>

    <template v-else-if="nodeType === 'Modal'">
      <div @click="openModal">
        <A2uiNode
          v-if="modalTrigger"
          :node-id="modalTrigger.id"
          :scope="modalTrigger.scope"
        />
      </div>
      <YdDialog v-model="modalOpen" :title="accessLabel || t('a2ui.surface')" size="md">
        <A2uiNode
          v-if="modalContent"
          :node-id="modalContent.id"
          :scope="modalContent.scope"
        />
      </YdDialog>
    </template>

    <template v-else-if="nodeType === 'Divider'">
      <hr
        v-if="nodeProps.axis !== 'vertical'"
        class="yd-divider my-1"
      />
      <span v-else class="inline-block h-5 w-px bg-border" aria-hidden="true" />
    </template>

    <template v-else-if="nodeType === 'Button'">
      <YdButton
        :variant="buttonVariant"
        :tone="buttonTone"
        size="sm"
        :disabled="runtime.readonly"
        :aria-label="accessLabel"
        @click="dispatch"
      >
        <A2uiNode
          v-if="buttonChild"
          :node-id="buttonChild.id"
          :scope="buttonChild.scope"
        />
      </YdButton>
    </template>

    <template v-else-if="nodeType === 'TextField'">
      <YdFormField :label="text(nodeProps.label)" :required="required">
        <template #default="{ id, describedby, invalid }">
          <YdTextarea
            v-if="fieldVariant === 'longText'"
            :id="id"
            :model-value="fieldValue"
            :rows="4"
            :invalid="invalid"
            :disabled="runtime.readonly"
            :aria-label="accessLabel"
            :aria-describedby="describedby"
            @update:model-value="updateField"
          />
          <YdInput
            v-else
            :id="id"
            :model-value="fieldValue"
            :type="fieldVariant === 'obscured' ? 'password' : fieldVariant === 'number' ? 'number' : 'text'"
            :invalid="invalid"
            :disabled="runtime.readonly"
            :aria-label="accessLabel"
            :aria-describedby="describedby"
            @update:model-value="updateField"
          />
        </template>
      </YdFormField>
    </template>

    <template v-else-if="nodeType === 'CheckBox'">
      <YdCheckbox
        :model-value="checkboxValue"
        :label="text(nodeProps.label)"
        :disabled="runtime.readonly"
        :aria-label="accessLabel"
        @update:model-value="updateCheckbox"
      />
    </template>

    <template v-else-if="nodeType === 'ChoicePicker'">
      <YdFormField :label="text(nodeProps.label)" :required="required">
        <template #default="{ id, describedby, invalid }">
          <div class="flex flex-col gap-2">
            <YdInput
              v-if="choiceFilterable"
              v-model="query"
              size="sm"
              prefix-icon="search"
              :disabled="runtime.readonly"
              :placeholder="t('a2ui.search')"
              :aria-label="t('a2ui.search')"
            />
            <div v-if="choiceChips" class="flex flex-wrap gap-1.5" role="group" :aria-label="text(nodeProps.label) || t('a2ui.choice')">
              <button
                v-for="option in filteredChoices"
                :key="option.value"
                type="button"
                class="yd-a2ui-choice"
                :disabled="runtime.readonly"
                :data-selected="choiceValue.includes(option.value) ? 'true' : undefined"
                :aria-pressed="choiceValue.includes(option.value) ? 'true' : 'false'"
                @click="toggleChoice(option.value)"
              >
                {{ option.label }}
              </button>
            </div>
            <YdCheckboxGroup
              v-else-if="choiceMultiple"
              :id="id"
              :options="filteredChoices"
              :model-value="choiceValue"
              :label="text(nodeProps.label)"
              hide-label
              :disabled="runtime.readonly"
              :aria-label="accessLabel || text(nodeProps.label)"
              :aria-describedby="describedby"
              :aria-invalid="invalid ? 'true' : undefined"
              @update:model-value="setChoices"
            />
            <YdRadioGroup
              v-else
              :id="id"
              :options="filteredChoices"
              :model-value="choiceValue[0]"
              :label="text(nodeProps.label)"
              hide-label
              :disabled="runtime.readonly"
              :aria-label="accessLabel || text(nodeProps.label)"
              :aria-describedby="describedby"
              :aria-invalid="invalid ? 'true' : undefined"
              @update:model-value="(value) => setChoices([String(value)])"
            />
          </div>
        </template>
      </YdFormField>
    </template>

    <template v-else-if="nodeType === 'Slider'">
      <YdSlider
        :model-value="sliderValue"
        :min="sliderMin"
        :max="sliderMax"
        :step="sliderStep"
        :label="text(nodeProps.label)"
        :disabled="runtime.readonly"
        :aria-label="accessLabel"
        @update:model-value="updateSlider"
      />
    </template>

    <template v-else-if="nodeType === 'DateTimeInput'">
      <YdFormField :label="text(nodeProps.label)" :required="required">
        <template #default="{ describedby }">
          <div class="flex flex-wrap gap-2">
            <YdDatePicker
              v-if="showDate"
              :model-value="dateValue"
              :disabled="runtime.readonly"
              :aria-describedby="describedby"
              :clearable="false"
              class="min-w-40 flex-1"
              @update:model-value="updateDate"
            />
            <YdTimePicker
              v-if="showTime"
              :model-value="timeValue"
              :disabled="runtime.readonly"
              :with-seconds="true"
              :aria-describedby="describedby"
              :clearable="false"
              class="min-w-32 flex-1"
              @update:model-value="updateTime"
            />
          </div>
        </template>
      </YdFormField>
    </template>

    <template v-else-if="nodeType === 'Chart'">
      <YdChart
        :type="chartType"
        :categories="chartCategories"
        :series="chartSeries"
        :height="Number(nodeProps.height ?? 240)"
        :aria-label="accessLabel || text(nodeProps.title)"
      />
    </template>

    <template v-else>
      <YdAlert tone="warning" :title="t('a2ui.unsupported_component', { type: nodeType })" />
    </template>
  </div>
</template>