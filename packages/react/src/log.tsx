/*
 * React real-time log viewer with SSE/WebSocket support and virtual rows.
 * React 实时日志面板，支持 SSE/WebSocket 与虚拟行。
 */
import {
  createLogStream,
  cx,
  downloadText,
  formatTime,
  type LogStreamController,
  type LogStreamOptions,
  type YdLogEntry,
  type YdLogLevel,
} from '@yd-uikit/headless'
import { useEffect, useMemo, useRef, useState, type UIEvent } from 'react'
import { YdButton, YdInput, YdSelect, YdSwitch } from './primitives'
import { YdIcon } from './icon'
import { useYdI18n } from './provider'
import { applyYdStyle, useYdDomStyle } from './style'
import { useVirtualizer } from './useVirtualizer'

export interface YdLogViewerProps {
  entries?: YdLogEntry[]
  source?: LogStreamOptions
  streaming?: boolean
  title?: string
  height?: string
  rowHeight?: number
  follow?: boolean
  onFollowChange?: (follow: boolean) => void
  searchable?: boolean
  levelFilter?: boolean
  clearable?: boolean
  exportable?: boolean
  ariaLabel?: string
  onClear?: () => void
  /** Wrap long messages onto multiple lines instead of truncating them. | 长消息换行显示而非截断。 */
  wrapLines?: boolean
  /** Virtualize rows; enabled by default and forced while wrapping. | 是否虚拟化行；默认开启，换行时强制开启。 */
  virtual?: boolean
  /** Extra rows rendered above and below the viewport. | 视口上下额外渲染的行数。 */
  overscan?: number
}

export function YdLogViewer({
  entries: controlledEntries = [],
  source,
  streaming,
  title,
  height = '20rem',
  rowHeight = 24,
  follow: controlledFollow,
  onFollowChange,
  searchable = true,
  levelFilter = true,
  clearable = true,
  exportable = true,
  ariaLabel,
  onClear,
  wrapLines = false,
  virtual = true,
  overscan = 8,
}: YdLogViewerProps) {
  const { t } = useYdI18n()
  const [streamEntries, setStreamEntries] = useState<YdLogEntry[]>([])
  const [status, setStatus] = useState('idle')
  const [streamError, setStreamError] = useState('')
  const [query, setQuery] = useState('')
  const [level, setLevel] = useState<YdLogLevel | 'all'>('all')
  const [internalFollow, setInternalFollow] = useState(true)
  const [pausedAt, setPausedAt] = useState(0)
  // Monotonic receive counter: unlike filtered.length it keeps growing after maxEntries caps.
  // 单调接收计数：达到 maxEntries 截断后仍继续增长，与 filtered.length 不同。
  const [receivedCount, setReceivedCount] = useState(0)
  const controllerRef = useRef<LogStreamController | null>(null)
  const follow = controlledFollow ?? internalFollow
  const setFollow = (value: boolean) => {
    if (controlledFollow === undefined) setInternalFollow(value)
    onFollowChange?.(value)
  }

  const headersKey = JSON.stringify(source?.headers ?? {})
  useEffect(() => {
    setStreamEntries([])
    setStreamError('')
    setStatus('idle')
    setReceivedCount(0)
    setPausedAt(0)
    if (!source?.url) return
    const controller = createLogStream(source)
    controllerRef.current = controller
    setStatus(controller.status)
    const maxEntries = source.maxEntries ?? 10_000
    let pending: YdLogEntry[] = []
    let frame: number | null = null
    const flush = () => {
      frame = null
      if (pending.length === 0) return
      const batch = pending
      pending = []
      setStreamEntries((list) => {
        const next = [...list, ...batch]
        return next.length > maxEntries ? next.slice(next.length - maxEntries) : next
      })
      setReceivedCount((count) => count + batch.length)
    }
    const onEntry = (entry: YdLogEntry) => {
      pending.push(entry)
      if (frame !== null) return
      frame =
        typeof requestAnimationFrame === 'function'
          ? requestAnimationFrame(flush)
          : (setTimeout(flush, 16) as unknown as number)
    }
    const disposers = [
      controller.on('entry', onEntry),
      controller.on('status', (nextStatus) => {
        setStatus(nextStatus)
        // A successful reconnect clears the previous error banner.
        // 重连成功后清除上一次错误横幅。
        if (nextStatus === 'open') setStreamError('')
      }),
      controller.on('error', setStreamError),
      controller.on('clear', () => {
        if (frame !== null) {
          if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame)
          else clearTimeout(frame)
          frame = null
        }
        pending = []
        setStreamEntries([])
        setReceivedCount(0)
        setPausedAt(0)
      }),
    ]
    return () => {
      if (frame !== null) {
        if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame)
        else clearTimeout(frame)
        frame = null
      }
      for (const dispose of disposers) dispose()
      controller.destroy()
      controllerRef.current = null
    }
  }, [source?.url, source?.transport, source?.eventName, source?.maxEntries, headersKey])

  const entries = source ? streamEntries : controlledEntries
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return entries.filter((entry) => {
      if (level !== 'all' && entry.level !== level) return false
      if (!needle) return true
      return (
        entry.message.toLowerCase().includes(needle) ||
        entry.level.toLowerCase().includes(needle) ||
        (entry.source ?? '').toLowerCase().includes(needle)
      )
    })
  }, [entries, level, query])
  const virtualEnabled = virtual || wrapLines
  const measuredHeights = useRef(new Map<string, number>())
  const {
    containerRef,
    items: virtualItems,
    totalSize,
    onScroll,
    resetMeasurements,
  } = useVirtualizer({
    // Wrapping without virtualization would mount every line and defeat streaming. | 换行模式若不做虚拟化会一次挂载全部行，拖垮流式面板。
    count: virtualEnabled ? filtered.length : 0,
    estimateSize: (index) => {
      const entry = filtered[index]
      return (entry && measuredHeights.current.get(entry.id || String(index))) || rowHeight
    },
    overscan,
    getKey: (index) => filtered[index]?.id || index,
  })
  useYdDomStyle(containerRef, { height })

  useEffect(() => {
    // A row-height change invalidates every cached measurement.
    // 行高变化会使所有缓存测量失效。
    measuredHeights.current.clear()
    resetMeasurements()
  }, [rowHeight, resetMeasurements])

  useEffect(() => {
    if (!virtualEnabled || !wrapLines) return
    const element = containerRef.current
    if (!element) return
    let changed = false
    for (const row of element.querySelectorAll<HTMLElement>('.yd-log-row[data-virtual="true"]')) {
      const index = Number(row.dataset.index)
      const entry = filtered[index]
      if (!entry) continue
      const height = row.getBoundingClientRect().height
      // jsdom and detached nodes report zero height; keep the estimate then.
      // jsdom 与脱离文档的节点高度为零，此时保留估算值。
      if (!Number.isFinite(height) || height <= 0) continue
      const key = entry.id || String(index)
      const previous = measuredHeights.current.get(key)
      if (previous === undefined || Math.abs(previous - height) > 0.5) {
        measuredHeights.current.set(key, height)
        changed = true
      }
    }
    if (changed) resetMeasurements()
  }, [filtered, virtualItems, wrapLines, virtualEnabled, containerRef, resetMeasurements])
  const progress = source ? receivedCount : filtered.length
  const newCount = follow ? 0 : Math.max(0, progress - pausedAt)
  const streamingState =
    streaming !== undefined
      ? streaming
      : status === 'open' || status === 'connecting' || status === 'reconnecting'

  useEffect(() => {
    if (!follow) return
    const element = containerRef.current
    if (!element) return
    element.scrollTop = element.scrollHeight
  }, [progress, filtered.length, follow, containerRef, wrapLines, totalSize])

  const handleScroll = (event: UIEvent<HTMLElement>) => {
    onScroll(event)
    const element = containerRef.current
    if (!element) return
    const distance = element.scrollHeight - element.scrollTop - element.clientHeight
    if (follow && distance > 12) {
      setFollow(false)
      setPausedAt(progress)
    }
  }

  const levelOptions = [
    { value: 'all', label: t('log.level_all') },
    { value: 'trace', label: 'TRACE' },
    { value: 'debug', label: 'DEBUG' },
    { value: 'info', label: 'INFO' },
    { value: 'warn', label: 'WARN' },
    { value: 'error', label: 'ERROR' },
    { value: 'fatal', label: 'FATAL' },
  ]
  const statusLabel = source
    ? status === 'open'
      ? t('log.connected')
      : status === 'connecting' || status === 'reconnecting'
        ? t('log.connecting')
        : t('log.disconnected')
    : streamingState
      ? t('log.streaming')
      : t('log.closed')

  const clear = () => {
    controllerRef.current?.clear()
    setStreamEntries([])
    onClear?.()
  }
  const exportLogs = () => {
    const text = filtered.map((entry) => `[${formatTime(entry.timestamp, true)}] ${String(entry.level).toUpperCase()} ${entry.message}`).join('\n')
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    downloadText(text, `logs-${stamp}.log`)
  }

  return (
    <section className="yd-log" aria-label={ariaLabel || title || t('log.title')}>
      <header className="yd-log-header">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="yd-badge" data-tone={streamingState ? 'success' : 'neutral'} data-variant="soft">{statusLabel}</span>
          {title && <span className="truncate text-xs font-medium text-foreground">{title}</span>}
          <span className="yd-numeric text-xs text-subtle">{t('log.count', { count: filtered.length })}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {searchable && (
            <div className="w-44">
              <YdInput value={query} onChange={setQuery} size="sm" prefixIcon="search" placeholder={t('log.search')} ariaLabel={t('log.search')} clearable />
            </div>
          )}
          {levelFilter && (
            <div className="w-28">
              <YdSelect options={levelOptions} value={level} onChange={(value) => setLevel(String(value) as YdLogLevel | 'all')} size="sm" clearable={false} ariaLabel={t('log.level')} />
            </div>
          )}
          <YdSwitch checked={follow} onChange={setFollow} size="sm" hideLabel label={t('log.follow')} ariaLabel={t('log.follow')} />
          {clearable && (
            <YdButton variant="ghost" tone="neutral" size="sm" iconOnly icon="trash" aria-label={t('log.clear')} onClick={clear} />
          )}
          {exportable && (
            <YdButton variant="ghost" tone="neutral" size="sm" iconOnly icon="download" aria-label={t('log.export')} disabled={filtered.length === 0} onClick={exportLogs} />
          )}
        </div>
      </header>
      {streamError && <p className="border-b border-border bg-danger-soft px-3 py-2 text-xs text-danger" role="alert">{streamError}</p>}
      <div
        ref={containerRef}
        className="yd-log-body"
        role="log"
        tabIndex={0}
        aria-label={ariaLabel || title || t('log.title')}
        onScroll={handleScroll}
      >
        {filtered.length === 0 ? (
          <div className="py-10 text-center text-sm text-subtle" role="status">{t('log.empty')}</div>
        ) : virtualEnabled ? (
          <div
            className="yd-log-inner"
            ref={(node) => applyYdStyle(node, { height: `${totalSize}px` })}
          >
            {virtualItems.map((item) => {
              const entry = filtered[item.index]
              if (!entry) return null
              return (
                <div
                  key={entry.id || item.index}
                  className={cx('yd-log-row', wrapLines ? 'whitespace-pre-wrap' : 'whitespace-nowrap')}
                  data-virtual="true"
                  data-wrap={wrapLines ? 'true' : undefined}
                  data-index={item.index}
                  data-level={entry.level}
                  ref={(node) =>
                    applyYdStyle(node, {
                      transform: `translateY(${item.start}px)`,
                      height: wrapLines ? undefined : `${item.size}px`,
                      minHeight: wrapLines ? `${rowHeight}px` : undefined,
                    })
                  }
                >
                  <span className="yd-log-time">{formatTime(entry.timestamp, true)}</span>
                  <span className="yd-log-level">{String(entry.level).toUpperCase()}</span>
                  <span className="yd-log-message" title={entry.message}>{entry.message}</span>
                </div>
              )
            })}
          </div>
        ) : (
          <div>
            {filtered.map((entry, index) => (
              <div
                key={entry.id || index}
                className={cx('yd-log-row', wrapLines ? 'whitespace-pre-wrap' : 'whitespace-nowrap')}
                data-level={entry.level}
              >
                <span className="yd-log-time">{formatTime(entry.timestamp, true)}</span>
                <span className="yd-log-level">{String(entry.level).toUpperCase()}</span>
                <span className="yd-log-message" title={entry.message}>{entry.message}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      {newCount > 0 && (
        <button
          type="button"
          className="yd-btn absolute bottom-3 left-1/2 z-10 -translate-x-1/2"
          data-variant="solid"
          data-size="sm"
          onClick={() => {
            setFollow(true)
            setPausedAt(0)
          }}
        >
          <YdIcon name="arrow-down" size={14} decorative />
          {t('log.new_lines', { count: newCount })}
        </button>
      )}
    </section>
  )
}