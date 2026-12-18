<script setup lang="ts">
/*
 * Renders a Baklava connection with configurable arrowheads and animated data-flow ticks.
 * 渲染 Baklava 连线，支持可配置箭头与刻度数据流动画。
 */
import { Components } from 'baklavajs/dist/esm/index.js'
import type { Connection } from 'baklavajs'
import { onMounted, onUpdated, ref, watch } from 'vue'
import type { YdWorkflowArrowMode } from '@yd-uikit/headless'

const props = withDefaults(
  defineProps<{
    connection: Connection
    arrow?: YdWorkflowArrowMode
    animated?: boolean
    selected?: boolean
    markerPrefix?: string
  }>(),
  {
    arrow: 'end',
    animated: false,
    selected: false,
    markerPrefix: 'yd-flow',
  },
)

const root = ref<SVGGElement | null>(null)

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

onMounted(applyMarkers)
onUpdated(applyMarkers)
watch(() => [props.arrow, props.animated], () => {
  requestAnimationFrame(applyMarkers)
}, { flush: 'post' })

defineExpose({ applyMarkers })
</script>

<template>
  <g
    ref="root"
    class="yd-flow-connection"
    :data-arrow="arrow"
    :data-animated="animated ? 'true' : undefined"
    :data-selected="selected ? 'true' : undefined"
  >
    <Components.ConnectionWrapper :connection="connection" />
  </g>
</template>