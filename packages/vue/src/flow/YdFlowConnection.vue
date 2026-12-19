<script setup lang="ts">
/*
 * Renders a Baklava connection with configurable arrowheads and animated data-flow ticks.
 * 渲染 Baklava 连线，支持可配置箭头与刻度数据流动画。
 */
import { Components } from 'baklavajs/dist/esm/index.js'
import type { Connection } from 'baklavajs'
import { onBeforeUnmount, onMounted, onUpdated, ref, watch } from 'vue'
import type { YdWorkflowArrowMode } from '@yd-uikit/headless'

const props = withDefaults(
  defineProps<{
    connection: Connection
    arrow?: YdWorkflowArrowMode
    animated?: boolean
    selected?: boolean
    focused?: boolean
    label?: string
    markerPrefix?: string
  }>(),
  {
    arrow: 'end',
    animated: false,
    selected: false,
    focused: false,
    label: undefined,
    markerPrefix: 'yd-flow',
  },
)

const root = ref<SVGGElement | null>(null)
let markerFrame: number | null = null

function applyMarkers(): void {
  const path = root.value?.querySelector<SVGPathElement>('path.baklava-connection')
  if (!path) return
  const suffix = props.animated ? '-active' : ''
  if (props.arrow === 'none') {
    path.removeAttribute('marker-end')
    path.removeAttribute('marker-start')
  } else {
    // Start and end use separate geometry: the start marker points out of the source node,
    // the end marker points into the target node.
    // 起点与终点使用独立几何：起点箭头指向源节点外侧，终点箭头指向目标节点内侧。
    path.setAttribute('marker-end', `url(#${props.markerPrefix}-arrow-end${suffix})`)
    if (props.arrow === 'both') {
      path.setAttribute('marker-start', `url(#${props.markerPrefix}-arrow-start${suffix})`)
    } else {
      path.removeAttribute('marker-start')
    }
  }
  path.classList.toggle('is-animated', props.animated)
  path.dataset.ydArrow = props.arrow
}

function scheduleMarkers(): void {
  // Coalesce bursts of prop changes into one frame; the previous frame is always cancelled.
  // 将连续的属性变更合并为一帧；旧帧始终会被取消。
  if (markerFrame !== null) cancelAnimationFrame(markerFrame)
  markerFrame = requestAnimationFrame(() => {
    markerFrame = null
    applyMarkers()
  })
}

onMounted(applyMarkers)
onUpdated(applyMarkers)
watch(() => [props.arrow, props.animated], scheduleMarkers, { flush: 'post' })

onBeforeUnmount(() => {
  // Never leave a queued frame touching the DOM after the component is gone.
  // 组件卸载后不得留下仍访问 DOM 的排队帧。
  if (markerFrame !== null) {
    cancelAnimationFrame(markerFrame)
    markerFrame = null
  }
})

defineExpose({ applyMarkers })
</script>

<template>
  <g
    ref="root"
    class="yd-flow-connection"
    role="button"
    :aria-label="label"
    :aria-pressed="selected ? 'true' : 'false'"
    :data-arrow="arrow"
    :data-animated="animated ? 'true' : undefined"
    :data-selected="selected ? 'true' : undefined"
    :data-focused="focused ? 'true' : undefined"
    :data-yd-edge-id="connection.id"
  >
    <Components.ConnectionWrapper :connection="connection" />
  </g>
</template>
