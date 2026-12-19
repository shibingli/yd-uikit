/*
 * Dependency-free SVG charts sharing the token palette and an accessible data table.
 * 无依赖 SVG 图表，共享 Token 色板并提供可访问数据表。
 */
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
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
  const figureRef = useRef<HTMLElement | null>(null)
  const svgRef = useRef<SVGSVGElement | null>(null)
  const tooltipRef = useRef<HTMLDivElement | null>(null)
  const [hoverIndex, setHoverIndex] = useState<number | null>(null)
  const [hoverX, setHoverX] = useState(0)
  const [focusIndex, setFocusIndex] = useState<number | null>(null)
  const [narrow, setNarrow] = useState(false)
  const hoverFrame = useRef<number | null>(null)
  const pendingHover = useRef<{ index: number; x: number } | null>(null)

  useEffect(() => {
    const element = figureRef.current
    if (!element) return
    // Container-based detection complements the viewport media query in components.css.
    // 基于容器的检测补充 components.css 中按视口宽度生效的媒体查询。
    const update = () => setNarrow(element.clientWidth > 0 && element.clientWidth < 480)
    update()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update)
      return () => window.removeEventListener('resize', update)
    }
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(
    () => () => {
      if (hoverFrame.current !== null) cancelAnimationFrame(hoverFrame.current)
    },
    [],
  )

  const chartType = type
  const isPie = chartType === 'pie'
  const innerWidth = CHART_WIDTH - CHART_PADDING.left - CHART_PADDING.right
  const innerHeight = Math.max(40, height - CHART_PADDING.top - CHART_PADDING.bottom)
  const visibleSeries = series.filter((item) => item.values.length > 0)
  const flatValues = visibleSeries
    .flatMap((item) => item.values)
    .filter((value) => Number.isFinite(value))
  const hasData = flatValues.length > 0 && categories.length > 0

  useEffect(() => {
    const figure = figureRef.current
    if (figure) {
      if (narrow) {
        figure.style.overflowX = 'auto'
        figure.style.overscrollBehaviorX = 'contain'
      } else {
        figure.style.removeProperty('overflow-x')
        figure.style.removeProperty('overscroll-behavior-x')
      }
    }
    const svg = svgRef.current
    if (svg) {
      // Keep axis labels at 12px by allowing horizontal scroll in narrow containers.
      // 窄容器中允许横向滚动，使坐标轴标签保持 12px。
      if (narrow) svg.style.minWidth = '30rem'
      else svg.style.removeProperty('min-width')
    }
  }, [narrow, loading, hasData])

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
  const labelBudget = narrow ? 4 : 8
  const xLabelStep = Math.max(1, Math.ceil(categories.length / labelBudget))
  const displayCategory = (category: string): string =>
    narrow && category.length > 8 ? `${category.slice(0, 7)}…` : category
  const visibleCategoryLabels = categories
    .map((category, index) => ({ category, index, text: displayCategory(category) }))
    .filter(({ index }) => index % xLabelStep === 0)

  const categoryCenterX = (index: number): number => {
    if (isPie) return CHART_PADDING.left + innerWidth / 2
    if (chartType === 'bar') {
      return CHART_PADDING.left + ((index + 0.5) / Math.max(1, categories.length)) * innerWidth
    }
    return xAt(index)
  }
  const categoryAt = (clientX: number, clientY: number, target: SVGSVGElement): number => {
    const rect = target.getBoundingClientRect()
    const svgX = ((clientX - rect.left) / Math.max(1, rect.width)) * CHART_WIDTH
    if (isPie) {
      const svgY = ((clientY - rect.top) / Math.max(1, rect.height)) * height
      const cx = CHART_PADDING.left + innerWidth / 2
      const cy = CHART_PADDING.top + innerHeight / 2
      let angle = Math.atan2(svgY - cy, svgX - cx) + Math.PI / 2
      if (angle < 0) angle += Math.PI * 2
      let accumulated = 0
      for (let index = 0; index < slices.length; index += 1) {
        accumulated += slices[index].percent * Math.PI * 2
        if (angle <= accumulated) return index
      }
      return Math.max(0, slices.length - 1)
    }
    const count = categories.length
    if (count <= 1) return 0
    const ratio = (svgX - CHART_PADDING.left) / innerWidth
    return Math.max(0, Math.min(count - 1, Math.round(ratio * (count - 1))))
  }
  const handlePointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!hasData) return
    const index = categoryAt(event.clientX, event.clientY, event.currentTarget)
    const x = categoryCenterX(index)
    pendingHover.current = { index, x }
    if (typeof requestAnimationFrame !== 'function') {
      setHoverIndex(index)
      setHoverX(x)
      return
    }
    if (hoverFrame.current !== null) return
    hoverFrame.current = requestAnimationFrame(() => {
      hoverFrame.current = null
      const pending = pendingHover.current
      if (!pending) return
      setHoverIndex(pending.index)
      setHoverX(pending.x)
    })
  }
  const clearHover = () => {
    if (hoverFrame.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(hoverFrame.current)
    }
    hoverFrame.current = null
    pendingHover.current = null
    setHoverIndex(null)
  }
  const handlePointerLeave = () => clearHover()
  const handleKeyDown = (event: ReactKeyboardEvent<SVGSVGElement>) => {
    if (!hasData) return
    if (event.key === 'Escape') {
      clearHover()
      setFocusIndex(null)
      return
    }
    const last = Math.max(0, categories.length - 1)
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      // Keyboard navigation takes over from a lingering pointer hover.
      // 键盘导航接管残余的指针悬停状态。
      clearHover()
      setFocusIndex(event.key === 'Home' ? 0 : last)
      return
    }
    if (
      event.key !== 'ArrowRight' &&
      event.key !== 'ArrowLeft' &&
      event.key !== 'ArrowDown' &&
      event.key !== 'ArrowUp'
    ) {
      return
    }
    event.preventDefault()
    clearHover()
    setFocusIndex((current) => {
      const base = current ?? 0
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
        return base >= last ? 0 : base + 1
      }
      return base <= 0 ? last : base - 1
    })
  }

  const rawTooltipIndex = hoverIndex ?? focusIndex
  const tooltipIndex =
    rawTooltipIndex !== null && rawTooltipIndex >= 0 && rawTooltipIndex < categories.length
      ? rawTooltipIndex
      : null
  const tooltipX =
    tooltipIndex === null ? 0 : hoverIndex !== null ? hoverX : categoryCenterX(tooltipIndex)
  const tooltipLeft =
    tooltipIndex === null
      ? null
      : `${Math.min(88, Math.max(12, (tooltipX / CHART_WIDTH) * 100))}%`
  useYdDomStyle(tooltipRef, tooltipLeft ? { left: tooltipLeft } : null)

  return (
    <figure
      ref={figureRef}
      className="yd-chart m-0"
      role="group"
      aria-label={label}
      data-narrow={narrow || undefined}
    >
      {loading ? (
        <ChartLoading height={height} />
      ) : !hasData ? (
        <YdEmptyState title={t('chart.no_data')} compact />
      ) : (
        <svg
          ref={svgRef}
          viewBox={`0 0 ${CHART_WIDTH} ${height}`}
          height={height}
          role="img"
          aria-label={label}
          tabIndex={0}
          onPointerMove={handlePointerMove}
          onPointerLeave={handlePointerLeave}
          onFocus={() =>
            setFocusIndex((current) =>
              current !== null && current < categories.length ? current : 0,
            )
          }
          onBlur={() => setFocusIndex(null)}
          onKeyDown={handleKeyDown}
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
                  {entry.text}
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
                      opacity={tooltipIndex === null || tooltipIndex === index ? 1 : 0.45}
                    >
                      <title>{t('chart.tooltip_value', { label: bar.category, value: format(bar.value) })}</title>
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
                          <title>{t('chart.tooltip_value', { label: point.category, value: format(point.value) })}</title>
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
                    opacity={tooltipIndex === null || tooltipIndex === index ? 1 : 0.5}
                  >
                    <title>{`${t('chart.tooltip_value', { label: slice.label, value: format(slice.value) })} (${t('progress.percent', { percent: Math.round(slice.percent * 100) })})`}</title>
                  </path>
                ) : null,
              )}
            </g>
          ) : null}

          {tooltipIndex !== null && !isPie && chartType !== 'sparkline' ? (
            <line
              className="yd-chart-axis"
              x1={tooltipX}
              x2={tooltipX}
              y1={CHART_PADDING.top}
              y2={height - CHART_PADDING.bottom}
              strokeDasharray="3 3"
            />
          ) : null}
        </svg>
      )}
      {!loading && hasData && tooltipIndex !== null ? (
        <div ref={tooltipRef} className="yd-chart-tooltip" role="status" aria-live="polite">
          <p className="font-medium text-foreground">{categories[tooltipIndex]}</p>
          {isPie ? (
            <p className="flex items-center gap-1.5">
              <ChartSwatch color={slices[tooltipIndex]?.color ?? CHART_PALETTE[0]} />
              <span>
                {t('chart.tooltip_value', {
                  label: visibleSeries[0]?.label ?? categories[tooltipIndex] ?? '',
                  value: format(slices[tooltipIndex]?.value ?? 0),
                })}
              </span>
            </p>
          ) : (
            visibleSeries.map((item, index) => (
              <p key={item.key} className="flex items-center gap-1.5">
                <ChartSwatch color={seriesColor(index, item)} />
                <span>
                  {t('chart.tooltip_value', {
                    label: item.label,
                    value: format(finiteValue(item.values[tooltipIndex])),
                  })}
                </span>
              </p>
            ))
          )}
        </div>
      ) : null}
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