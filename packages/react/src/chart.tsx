/*
 * Dependency-free SVG charts sharing the token palette and an accessible data table.
 * 无依赖 SVG 图表，共享 Token 色板并提供可访问数据表。
 */
import { useRef } from 'react'
import { YdEmptyState } from './feedback'
import { YdSkeleton, YdSpinner } from './primitives'
import { useYdI18n } from './provider'
import { useYdDomStyle } from './style'

export type YdChartType = 'line' | 'bar' | 'area' | 'pie' | 'sparkline'

export interface YdChartSeries {
  key: string
  label: string
  color?: string
  /** Values aligned with categories. | 与分类对齐的值。 */
  values: number[]
}

export interface YdChartProps {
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
}

interface ChartPoint {
  value: number
  x: number
  y: number
  category: string
}

interface ChartBar {
  value: number
  x: number
  y: number
  width: number
  height: number
  category: string
}

interface LineSeriesGeometry {
  key: string
  color: string
  path: string
  area: string
  points: ChartPoint[]
}

interface BarSeriesGeometry {
  key: string
  color: string
  bars: ChartBar[]
}

interface ChartSlice {
  value: number
  path: string
  color: string
  label: string
  percent: number
}

interface LegendItem {
  label: string
  color: string
}

const CHART_WIDTH = 640
const CHART_PADDING = { top: 16, right: 16, bottom: 28, left: 44 } as const
const TICK_COUNT = 5
const CHART_PALETTE = [
  'var(--color-chart-1)',
  'var(--color-chart-2)',
  'var(--color-chart-3)',
  'var(--color-chart-4)',
  'var(--color-chart-5)',
  'var(--color-chart-6)',
] as const

function finiteValue(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function finiteValues(values: readonly number[]): number[] {
  return values.map((value) => finiteValue(value))
}

function ChartSwatch({ color }: { color: string }) {
  const swatchRef = useRef<HTMLSpanElement>(null)
  // Write the color through CSSOM to stay compatible with strict CSP. | 通过 CSSOM 写入颜色以兼容严格 CSP。
  useYdDomStyle(swatchRef, { background: color })
  return <span ref={swatchRef} className="inline-block size-2 shrink-0 rounded-full" aria-hidden="true" />
}

function ChartLoading({ height }: { height: number }) {
  const { t } = useYdI18n()
  return (
    <div className="flex flex-col gap-2" role="status" aria-live="polite">
      <div className="flex items-center justify-center gap-2 py-4 text-xs text-muted">
        <YdSpinner size={15} decorative />
        {t('chart.loading')}
      </div>
      <YdSkeleton height={Math.max(40, height - 32)} />
    </div>
  )
}

export function YdChart({
  type = 'line',
  categories,
  series,
  height = 240,
  showLegend = true,
  showGrid = true,
  beginAtZero = true,
  ariaLabel = '',
  loading = false,
  formatValue,
}: YdChartProps) {
  const { t, controller } = useYdI18n()
  const label = ariaLabel || t('chart.label')
  const format = (value: number): string =>
    formatValue ? formatValue(value) : controller.formatNumber(value, { maximumFractionDigits: 2 })
  const chartType = type
  const isPie = chartType === 'pie'
  const innerWidth = CHART_WIDTH - CHART_PADDING.left - CHART_PADDING.right
  const innerHeight = Math.max(40, height - CHART_PADDING.top - CHART_PADDING.bottom)
  const visibleSeries = series.filter((item) => item.values.length > 0)
  const flatValues = visibleSeries
    .flatMap((item) => item.values)
    .filter((value) => Number.isFinite(value))
  const hasData = flatValues.length > 0 && categories.length > 0

  let dataMin = Number.POSITIVE_INFINITY
  let dataMax = Number.NEGATIVE_INFINITY
  for (const value of flatValues) {
    if (value < dataMin) dataMin = value
    if (value > dataMax) dataMax = value
  }
  if (!Number.isFinite(dataMin) || !Number.isFinite(dataMax)) {
    dataMin = 0
    dataMax = 1
  }
  // Pie charts always start at zero regardless of beginAtZero. | 饼图无论 beginAtZero 都从零开始。
  const yMin = isPie ? 0 : beginAtZero ? Math.min(0, dataMin) : dataMin
  const rawYMax = Math.max(dataMax, yMin + 1)
  const yMax = rawYMax === yMin ? rawYMax + 1 : rawYMax
  const ticks = Array.from(
    { length: TICK_COUNT },
    (_, index) => yMin + ((yMax - yMin) * index) / (TICK_COUNT - 1),
  )

  const xAt = (index: number): number => {
    if (categories.length <= 1) return CHART_PADDING.left + innerWidth / 2
    return CHART_PADDING.left + (index / (categories.length - 1)) * innerWidth
  }
  const yAt = (value: number): number => {
    const ratio = (value - yMin) / (yMax - yMin || 1)
    return CHART_PADDING.top + innerHeight - ratio * innerHeight
  }
  const seriesColor = (index: number, item?: YdChartSeries): string =>
    item?.color ?? CHART_PALETTE[index % CHART_PALETTE.length]

  const linePath = (values: readonly number[]): string =>
    values
      .map(
        (value, index) =>
          `${index === 0 ? 'M' : 'L'} ${xAt(index).toFixed(2)} ${yAt(value).toFixed(2)}`,
      )
      .join(' ')

  const areaPath = (values: readonly number[]): string => {
    if (values.length === 0) return ''
    const baseline = yAt(yMin)
    const line = values
      .map(
        (value, index) =>
          `${index === 0 ? 'M' : 'L'} ${xAt(index).toFixed(2)} ${yAt(value).toFixed(2)}`,
      )
      .join(' ')
    return `${line} L ${xAt(values.length - 1).toFixed(2)} ${baseline.toFixed(2)} L ${xAt(0).toFixed(2)} ${baseline.toFixed(2)} Z`
  }

  const lineSeries: LineSeriesGeometry[] = visibleSeries.map((item, index) => {
    const values = finiteValues(item.values)
    return {
      key: item.key,
      color: seriesColor(index, item),
      path: linePath(values),
      area: areaPath(values),
      points: values.map((value, pointIndex) => ({
        value,
        x: xAt(pointIndex),
        y: yAt(value),
        category: categories[pointIndex] ?? '',
      })),
    }
  })

  const barSeries: BarSeriesGeometry[] = (() => {
    const count = categories.length || 1
    const groupWidth = innerWidth / count
    const barWidth = Math.max(3, (groupWidth * 0.68) / Math.max(1, visibleSeries.length))
    return visibleSeries.map((item, seriesIndex) => ({
      key: item.key,
      color: seriesColor(seriesIndex, item),
      bars: finiteValues(item.values).map((value, index) => ({
        value,
        x:
          CHART_PADDING.left +
          index * groupWidth +
          groupWidth * 0.16 +
          seriesIndex * barWidth,
        y: yAt(Math.max(value, yMin)),
        width: barWidth - 2,
        height: Math.max(1, yAt(yMin) - yAt(value)),
        category: categories[index] ?? '',
      })),
    }))
  })()

  const slices: ChartSlice[] = (() => {
    const first = visibleSeries[0]
    if (!first) return []
    const values = categories.map((_, index) => Math.max(0, finiteValue(first.values[index])))
    const total = values.reduce((sum, value) => sum + value, 0) || 1
    const cx = CHART_PADDING.left + innerWidth / 2
    const cy = CHART_PADDING.top + innerHeight / 2
    const radius = Math.min(innerWidth, innerHeight) / 2 - 6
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
        color: CHART_PALETTE[index % CHART_PALETTE.length],
        label: categories[index] ?? '',
        percent: value / total,
      }
    })
  })()

  const legendItems: LegendItem[] = isPie
    ? categories.map((category, index) => ({
        label: category,
        color: CHART_PALETTE[index % CHART_PALETTE.length],
      }))
    : visibleSeries.map((item, index) => ({
        label: item.label,
        color: seriesColor(index, item),
      }))
  const xLabelStep = Math.max(1, Math.ceil(categories.length / 8))
  const visibleCategoryLabels = categories
    .map((category, index) => ({ category, index }))
    .filter(({ index }) => index % xLabelStep === 0)

  return (
    <figure className="yd-chart m-0" role="group" aria-label={label}>
      {loading ? (
        <ChartLoading height={height} />
      ) : !hasData ? (
        <YdEmptyState title={t('chart.no_data')} compact />
      ) : (
        <svg
          viewBox={`0 0 ${CHART_WIDTH} ${height}`}
          height={height}
          role="img"
          aria-label={label}
        >
          {showGrid && chartType !== 'sparkline' ? (
            <g>
              {ticks.map((tick, index) => (
                <g key={`grid-${index}`}>
                  <line
                    className="yd-chart-grid"
                    x1={CHART_PADDING.left}
                    x2={CHART_WIDTH - CHART_PADDING.right}
                    y1={yAt(tick)}
                    y2={yAt(tick)}
                  />
                  <text
                    className="yd-chart-label"
                    x={CHART_PADDING.left - 6}
                    y={yAt(tick) + 4}
                    textAnchor="end"
                  >
                    {format(tick)}
                  </text>
                </g>
              ))}
            </g>
          ) : null}
          {chartType !== 'sparkline' && !isPie ? (
            <line
              className="yd-chart-axis"
              x1={CHART_PADDING.left}
              x2={CHART_WIDTH - CHART_PADDING.right}
              y1={yAt(yMin)}
              y2={yAt(yMin)}
            />
          ) : null}
          {chartType !== 'sparkline' && !isPie ? (
            <g>
              {visibleCategoryLabels.map((entry) => (
                <text
                  key={`x-${entry.index}`}
                  className="yd-chart-label"
                  x={xAt(entry.index)}
                  y={height - 8}
                  textAnchor="middle"
                >
                  {entry.category}
                </text>
              ))}
            </g>
          ) : null}

          {chartType === 'bar' ? (
            <g>
              {barSeries.map((group) => (
                <g key={group.key}>
                  {group.bars.map((bar, index) => (
                    <rect
                      key={`${group.key}-${index}`}
                      x={bar.x}
                      y={bar.y}
                      width={bar.width}
                      height={bar.height}
                      fill={group.color}
                      rx={3}
                    >
                      <title>{`${bar.category}: ${format(bar.value)}`}</title>
                    </rect>
                  ))}
                </g>
              ))}
            </g>
          ) : null}

          {chartType === 'line' || chartType === 'area' || chartType === 'sparkline' ? (
            <g>
              {lineSeries.map((line) => (
                <g key={line.key}>
                  {chartType === 'area' ? (
                    <path d={line.area} fill={line.color} opacity={0.14} />
                  ) : null}
                  <path
                    d={line.path}
                    fill="none"
                    stroke={line.color}
                    strokeWidth={chartType === 'sparkline' ? 2 : 2.25}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                  {chartType !== 'sparkline'
                    ? line.points.map((point, index) => (
                        <circle
                          key={`${line.key}-point-${index}`}
                          cx={point.x}
                          cy={point.y}
                          r={3}
                          fill={line.color}
                          stroke="var(--color-surface)"
                          strokeWidth={1.5}
                        >
                          <title>{`${point.category}: ${format(point.value)}`}</title>
                        </circle>
                      ))
                    : null}
                </g>
              ))}
            </g>
          ) : null}

          {isPie ? (
            <g>
              {slices.map((slice, index) =>
                slice.path ? (
                  <path
                    key={`slice-${index}`}
                    d={slice.path}
                    fill={slice.color}
                    stroke="var(--color-surface)"
                    strokeWidth={2}
                  >
                    <title>{`${slice.label}: ${format(slice.value)} (${Math.round(slice.percent * 100)}%)`}</title>
                  </path>
                ) : null,
              )}
            </g>
          ) : null}
        </svg>
      )}
      {showLegend && legendItems.length > 0 ? (
        <figcaption className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
          {legendItems.map((item, index) => (
            <span
              key={`${item.label}-${index}`}
              className="inline-flex items-center gap-1.5 text-xs text-muted"
            >
              <ChartSwatch color={item.color} />
              {item.label}
            </span>
          ))}
        </figcaption>
      ) : null}
      <table className="sr-only">
        <caption>{label}</caption>
        <thead>
          <tr>
            <th scope="col">{t('chart.axis_x')}</th>
            {series.map((item) => (
              <th key={item.key} scope="col">
                {item.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {categories.map((category, index) => (
            <tr key={`${category}-${index}`}>
              <th scope="row">{category}</th>
              {series.map((item) => (
                <td key={item.key}>{format(finiteValue(item.values[index]))}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  )
}