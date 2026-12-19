<script setup lang="ts">
import { vYdStyle } from '@/directives/ydStyle'
/*
 * Dependency-free SVG charts with a shared token palette and accessible data table.
 * 无依赖 SVG 图表，共享 Token 色板并提供可访问数据表。
 */
import { computed, onBeforeUnmount, ref } from 'vue'
import { useYdI18n } from '../../../config'
import type { YdChartSeries, YdChartType } from '../../../types'
import YdSpinner from '../../primitives/YdSpinner/YdSpinner.vue'

const props = withDefaults(
  defineProps<{
    type?: YdChartType
    categories: string[]
    series: YdChartSeries[]
    height?: number
    showLegend?: boolean
    showGrid?: boolean
    beginAtZero?: boolean
    ariaLabel?: string
    loading?: boolean
    formatValue?: (value: number) => string
  }>(),
  {
    type: 'line',
    height: 240,
    showLegend: true,
    showGrid: true,
    beginAtZero: true,
    ariaLabel: '',
    loading: false,
    formatValue: undefined,
  },
)

const { t, controller } = useYdI18n()
const width = 640
const padding = { top: 16, right: 16, bottom: 28, left: 44 }
const innerWidth = width - padding.left - padding.right
const innerHeight = computed(() => Math.max(40, props.height - padding.top - padding.bottom))
const hoverIndex = ref(-1)
const hoverX = ref(0)
const palette = [
  'var(--color-chart-1)',
  'var(--color-chart-2)',
  'var(--color-chart-3)',
  'var(--color-chart-4)',
  'var(--color-chart-5)',
  'var(--color-chart-6)',
]
const chartType = computed(() => props.type)
const isPie = computed(() => chartType.value === 'pie')
const visibleSeries = computed(() => props.series.filter((item) => item.values.length > 0))
const flatValues = computed(() =>
  visibleSeries.value.flatMap((item) => item.values).filter((value) => Number.isFinite(value)),
)
const hasData = computed(() => flatValues.value.length > 0 && props.categories.length > 0)
const numericExtent = computed(() => {
  let min = Infinity
  let max = -Infinity
  for (const value of flatValues.value) {
    if (value < min) min = value
    if (value > max) max = value
  }
  return Number.isFinite(min) && Number.isFinite(max) ? { min, max } : { min: 0, max: 1 }
})
const dataMax = computed(() => numericExtent.value.max)
const dataMin = computed(() => numericExtent.value.min)
const yMin = computed(() => {
  if (isPie.value) return 0
  const min = props.beginAtZero ? Math.min(0, dataMin.value) : dataMin.value
  return min
})
const yMax = computed(() => {
  const max = Math.max(dataMax.value, yMin.value + 1)
  return max === yMin.value ? max + 1 : max
})
const ticks = computed(() =>
  Array.from({ length: 5 }, (_, index) => yMin.value + ((yMax.value - yMin.value) * index) / 4),
)

function format(value: number): string {
  if (props.formatValue) return props.formatValue(value)
  return controller.formatNumber(value, { maximumFractionDigits: 2 })
}

function xAt(index: number): number {
  if (props.categories.length <= 1) return padding.left + innerWidth / 2
  return padding.left + (index / (props.categories.length - 1)) * innerWidth
}

function yAt(value: number): number {
  const ratio = (value - yMin.value) / (yMax.value - yMin.value || 1)
  return padding.top + innerHeight.value - ratio * innerHeight.value
}

function seriesColor(index: number, series?: YdChartSeries): string {
  return series?.color ?? palette[index % palette.length]
}

function linePath(values: number[]): string {
  return values
    .map((value, index) => `${index === 0 ? 'M' : 'L'} ${xAt(index).toFixed(2)} ${yAt(value).toFixed(2)}`)
    .join(' ')
}

function areaPath(values: number[]): string {
  if (values.length === 0) return ''
  const baseline = yAt(yMin.value)
  const line = values
    .map((value, index) => `${index === 0 ? 'M' : 'L'} ${xAt(index).toFixed(2)} ${yAt(value).toFixed(2)}`)
    .join(' ')
  return `${line} L ${xAt(values.length - 1).toFixed(2)} ${baseline.toFixed(2)} L ${xAt(0).toFixed(2)} ${baseline.toFixed(2)} Z`
}

const lineSeries = computed(() =>
  visibleSeries.value.map((series, index) => ({
    series,
    color: seriesColor(index, series),
    path: linePath(series.values),
    area: areaPath(series.values),
    points: series.values.map((value, pointIndex) => ({
      value,
      x: xAt(pointIndex),
      y: yAt(value),
      category: props.categories[pointIndex] ?? '',
    })),
  })),
)

const barSeries = computed(() => {
  const count = props.categories.length || 1
  const groupWidth = innerWidth / count
  const barWidth = Math.max(3, (groupWidth * 0.68) / Math.max(1, visibleSeries.value.length))
  return visibleSeries.value.map((series, seriesIndex) => ({
    series,
    color: seriesColor(seriesIndex, series),
    bars: series.values.map((value, index) => ({
      value,
      x: padding.left + index * groupWidth + (groupWidth * 0.16) + seriesIndex * barWidth,
      y: yAt(Math.max(value, yMin.value)),
      width: barWidth - 2,
      height: Math.max(1, yAt(yMin.value) - yAt(value)),
      category: props.categories[index] ?? '',
    })),
  }))
})

const slices = computed(() => {
  const series = visibleSeries.value[0]
  if (!series) return []
  const values = props.categories.map((_, index) => Math.max(0, series.values[index] ?? 0))
  const total = values.reduce((sum, value) => sum + value, 0) || 1
  const cx = padding.left + innerWidth / 2
  const cy = padding.top + innerHeight.value / 2
  const radius = Math.min(innerWidth, innerHeight.value) / 2 - 6
  let angle = -Math.PI / 2
  return values.map((value, index) => {
    const start = angle
    const sweep = (value / total) * Math.PI * 2
    angle += sweep
    const end = angle
    const large = sweep > Math.PI ? 1 : 0
    const x1 = cx + radius * Math.cos(start)
    const y1 = cy + radius * Math.sin(start)
    const x2 = cx + radius * Math.cos(end)
    const y2 = cy + radius * Math.sin(end)
    const full = sweep >= Math.PI * 2 - 1e-6
    const path =
      value === 0
        ? ''
        : full
          ? `M ${cx - radius} ${cy} A ${radius} ${radius} 0 1 1 ${cx + radius} ${cy} A ${radius} ${radius} 0 1 1 ${cx - radius} ${cy} Z`
          : `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${radius} ${radius} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`
    return {
      value,
      path,
      color: palette[index % palette.length],
      label: props.categories[index] ?? '',
      percent: value / total,
    }
  })
})

const legendItems = computed(() =>
  isPie.value
    ? props.categories.map((label, index) => ({
        label,
        color: palette[index % palette.length],
      }))
    : visibleSeries.value.map((series, index) => ({
        label: series.label,
        color: seriesColor(index, series),
      })),
)

const xLabelStep = computed(() => Math.max(1, Math.ceil(props.categories.length / 8)))
const visibleCategoryLabels = computed(() =>
  props.categories
    .map((category, index) => ({ category, index }))
    .filter(({ index }) => index % xLabelStep.value === 0),
)
const hoveredSeriesValues = computed(() =>
  hoverIndex.value < 0
    ? []
    : visibleSeries.value.map((series, index) => ({
        label: series.label,
        color: seriesColor(index, series),
        value: series.values[hoverIndex.value] ?? 0,
      })),
)
const tooltipLabel = computed(() => props.categories[hoverIndex.value] ?? '')
const tooltipStyle = computed(() => {
  const percent = (hoverX.value / width) * 100
  return { left: `${Math.min(88, Math.max(12, percent))}%` }
})

function categoryAt(clientX: number, clientY: number, target: SVGSVGElement): number {
  const rect = target.getBoundingClientRect()
  const svgX = ((clientX - rect.left) / Math.max(1, rect.width)) * width
  if (isPie.value) {
    const svgY = ((clientY - rect.top) / Math.max(1, rect.height)) * props.height
    const cx = padding.left + innerWidth / 2
    const cy = padding.top + innerHeight.value / 2
    let angle = Math.atan2(svgY - cy, svgX - cx) + Math.PI / 2
    if (angle < 0) angle += Math.PI * 2
    let accumulated = 0
    for (let index = 0; index < slices.value.length; index += 1) {
      accumulated += slices.value[index].percent * Math.PI * 2
      if (angle <= accumulated) return index
    }
    return Math.max(0, slices.value.length - 1)
  }
  const count = props.categories.length
  if (count <= 1) return 0
  const ratio = (svgX - padding.left) / innerWidth
  return Math.max(0, Math.min(count - 1, Math.round(ratio * (count - 1))))
}

let hoverFrame: number | null = null
let pendingHover = { index: -1, x: 0 }

function onPointerMove(event: PointerEvent): void {
  const target = event.currentTarget
  if (!(target instanceof SVGSVGElement)) return
  const index = categoryAt(event.clientX, event.clientY, target)
  pendingHover = {
    index,
    x: isPie.value
      ? padding.left + innerWidth / 2
      : chartType.value === 'bar'
        ? padding.left + ((index + 0.5) / Math.max(1, props.categories.length)) * innerWidth
        : xAt(index),
  }
  if (hoverFrame !== null) return
  hoverFrame = requestAnimationFrame(() => {
    hoverIndex.value = pendingHover.index
    hoverX.value = pendingHover.x
    hoverFrame = null
  })
}

function onPointerLeave(): void {
  if (hoverFrame !== null) {
    cancelAnimationFrame(hoverFrame)
    hoverFrame = null
  }
  hoverIndex.value = -1
}

onBeforeUnmount(() => {
  if (hoverFrame !== null) cancelAnimationFrame(hoverFrame)
})
</script>

<template>
  <figure class="yd-chart m-0" :aria-label="ariaLabel || t('chart.label')" role="group">
    <div v-if="loading" class="flex items-center justify-center gap-2 py-10 text-xs text-muted">
      <YdSpinner :size="15" />
      {{ t('chart.loading') }}
    </div>
    <div v-else-if="!hasData" class="yd-empty py-10" role="status">
      <p class="text-sm text-subtle">{{ t('chart.no_data') }}</p>
    </div>
    <div v-else class="relative">
      <svg
        :viewBox="`0 0 ${width} ${height}`"
        v-yd-style="{ height: `${height}px` }"
        role="img"
        :aria-label="ariaLabel || t('chart.label')"
        @pointermove="onPointerMove"
        @pointerleave="onPointerLeave"
      >
        <g v-if="showGrid && chartType !== 'sparkline'">
          <line
            v-for="tick in ticks"
            :key="`grid-${tick}`"
            class="yd-chart-grid"
            :x1="padding.left"
            :x2="width - padding.right"
            :y1="yAt(tick)"
            :y2="yAt(tick)"
          />
          <text
            v-for="tick in ticks"
            :key="`tick-${tick}`"
            class="yd-chart-label"
            :x="padding.left - 6"
            :y="yAt(tick) + 4"
            text-anchor="end"
          >
            {{ format(tick) }}
          </text>
        </g>
        <line
          v-if="chartType !== 'sparkline' && !isPie"
          class="yd-chart-axis"
          :x1="padding.left"
          :x2="width - padding.right"
          :y1="yAt(yMin)"
          :y2="yAt(yMin)"
        />
        <g v-if="chartType !== 'sparkline' && !isPie">
          <text
            v-for="entry in visibleCategoryLabels"
            :key="`x-${entry.index}`"
            class="yd-chart-label"
            :x="xAt(entry.index)"
            :y="height - 8"
            text-anchor="middle"
          >
            {{ entry.category }}
          </text>
        </g>

        <g v-if="chartType === 'bar'">
          <g v-for="group in barSeries" :key="group.series.key">
            <rect
              v-for="(bar, index) in group.bars"
              :key="`${group.series.key}-${index}`"
              :x="bar.x"
              :y="bar.y"
              :width="bar.width"
              :height="bar.height"
              :fill="group.color"
              rx="3"
              :opacity="hoverIndex < 0 || hoverIndex === index ? 1 : 0.45"
            >
              <title>{{ t('chart.tooltip_value', { label: bar.category, value: format(bar.value) }) }}</title>
            </rect>
          </g>
        </g>

        <g v-else-if="chartType === 'line' || chartType === 'area' || chartType === 'sparkline'">
          <g v-for="line in lineSeries" :key="line.series.key">
            <path
              v-if="chartType === 'area'"
              :d="line.area"
              :fill="line.color"
              opacity="0.14"
            />
            <path
              :d="line.path"
              fill="none"
              :stroke="line.color"
              :stroke-width="chartType === 'sparkline' ? 2 : 2.25"
              stroke-linejoin="round"
              stroke-linecap="round"
            />
            <g v-if="chartType !== 'sparkline'">
              <circle
                v-for="(point, index) in line.points"
                :key="`${line.series.key}-point-${index}`"
                :cx="point.x"
                :cy="point.y"
                r="3"
                :fill="line.color"
                stroke="var(--color-surface)"
                stroke-width="1.5"
              >
                <title>{{ t('chart.tooltip_value', { label: point.category, value: format(point.value) }) }}</title>
              </circle>
            </g>
          </g>
        </g>

        <g v-else-if="isPie">
          <path
            v-for="(slice, index) in slices"
            :key="`slice-${index}`"
            :d="slice.path"
            :fill="slice.color"
            :opacity="hoverIndex < 0 || hoverIndex === index ? 1 : 0.5"
            stroke="var(--color-surface)"
            stroke-width="2"
          >
            <title>{{ t('chart.tooltip_value', { label: slice.label, value: format(slice.value) }) }} ({{ t('progress.percent', { percent: Math.round(slice.percent * 100) }) }})</title>
          </path>
        </g>

        <line
          v-if="hoverIndex >= 0 && !isPie && chartType !== 'sparkline'"
          class="yd-chart-axis"
          :x1="hoverX"
          :x2="hoverX"
          :y1="padding.top"
          :y2="height - padding.bottom"
          stroke-dasharray="3 3"
        />
      </svg>
      <div v-if="hoverIndex >= 0" class="yd-chart-tooltip" v-yd-style="tooltipStyle">
        <p class="font-medium text-foreground">{{ tooltipLabel }}</p>
        <p v-for="(item, index) in hoveredSeriesValues" :key="`${item.label}-${index}`" class="flex items-center gap-1.5">
          <span class="inline-block size-2 rounded-full" v-yd-style="{ background: item.color }" />
          <span class="text-muted">{{ item.label }}</span>
          <span class="yd-numeric ml-auto text-foreground">{{ format(item.value) }}</span>
        </p>
      </div>
    </div>
    <figcaption v-if="showLegend && legendItems.length > 0" class="mt-2 flex flex-wrap gap-x-4 gap-y-1">
      <span v-for="(item, index) in legendItems" :key="`${item.label}-${index}`" class="inline-flex items-center gap-1.5 text-xs text-muted">
        <span class="inline-block size-2 rounded-full" v-yd-style="{ background: item.color }" />
        {{ item.label }}
      </span>
    </figcaption>
    <table class="sr-only">
      <caption>{{ ariaLabel || t('chart.label') }}</caption>
      <thead>
        <tr>
          <th scope="col">{{ t('chart.axis_x') }}</th>
          <th v-for="seriesItem in series" :key="seriesItem.key" scope="col">{{ seriesItem.label }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(category, index) in categories" :key="`${category}-${index}`">
          <th scope="row">{{ category }}</th>
          <td v-for="seriesItem in series" :key="seriesItem.key">{{ format(seriesItem.values[index] ?? 0) }}</td>
        </tr>
      </tbody>
    </table>
  </figure>
</template>