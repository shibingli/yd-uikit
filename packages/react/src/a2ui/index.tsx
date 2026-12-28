/*
 * React A2UI renderer for the basic catalog. Protocol state is shared with the Vue renderer.
 * React A2UI 基础目录渲染器。协议状态与 Vue 渲染器共享。
 */
import {
  A2UI_WARNING_CODES,
  collectA2uiValueWarnings,
  createA2uiStore,
  joinA2uiPath,
  mapA2uiIcon,
  resolveA2uiBoolean,
  resolveA2uiNumber,
  resolveA2uiPath,
  resolveA2uiStringList,
  resolveA2uiText,
  resolveA2uiValue,
  safeMediaUrl,
  type A2uiActionMessage,
  type A2uiComponent,
  type A2uiComponentContext,
  type A2uiFunctionCallMessage,
  type A2uiStore,
  type A2uiSurface,
} from '@yd-uikit/headless'
import {
  Component,
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentType,
  type ReactNode,
} from 'react'
import { YdButton, YdCheckbox, YdInput, YdRadioGroup, YdSlider } from '../primitives'
import { YdChart, type YdChartSeries, type YdChartType } from '../chart'
import { YdIcon } from '../icon'
import { YdAlert, YdEmptyState, YdErrorState } from '../feedback'
import { YdDialog } from '../overlays'
import { useYdI18n } from '../provider'
import { applyYdStyle, type YdStyleMap } from '../style'
import { A2uiFilePreview } from './A2uiFilePreview'
import { A2uiImagePreview } from './A2uiImagePreview'

/**
 * Host catalogs keyed by catalog id, then component type.
 * 宿主目录按目录 ID 与组件类型分层索引。
 */
export type A2uiCatalogs = Record<
  string,
  Record<string, ComponentType<A2uiComponentContext>>
>

interface Runtime {
  store: A2uiStore
  surfaceId: string
  version: number
  readonly: boolean
  localValues: Record<string, unknown>
  activeTabs: Record<string, string>
  modals: Record<string, boolean>
  catalogs?: A2uiCatalogs
  setLocal: (key: string, value: unknown) => void
  setTab: (key: string, value: string) => void
  setModal: (key: string, value: boolean) => void
  dispatch: (
    sourceId: string,
    action: unknown,
    scope: string,
  ) => A2uiActionMessage | A2uiFunctionCallMessage | null
  setData: (path: string, value: unknown) => void
  renderText?: (text: string, node: A2uiComponent) => ReactNode
}

const RuntimeContext = createContext<Runtime | null>(null)

function normalizeMessages(input: unknown): unknown[] {
  if (input === undefined || input === null) return []
  if (Array.isArray(input)) return input
  if (typeof input === 'object' && Array.isArray((input as { messages?: unknown[] }).messages)) {
    return (input as { messages: unknown[] }).messages
  }
  return [input]
}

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

/**
 * Applies a background/foreground pair only when it reaches WCAG AA together.
 * 仅当背景/前景组合共同达到 WCAG AA 时才应用。
 */
function accessiblePair(
  background: { css: string; rgb: RgbColor } | null,
  foreground: { css: string; rgb: RgbColor } | null,
): { background: string; foreground: string } | null {
  if (!background || !foreground) return null
  if (contrastRatio(background.rgb, foreground.rgb) < 4.5) return null
  return { background: background.css, foreground: foreground.css }
}

/**
 * Returns the stronger neutral text colour, or null when neither reaches AA.
 * 返回对比度更高的中性文字色；两者都达不到 AA 时返回 null。
 */
function readableOnPrimary(primary: RgbColor): string | null {
  const black: RgbColor = [0, 0, 0]
  const white: RgbColor = [255, 255, 255]
  const blackRatio = contrastRatio(primary, black)
  const whiteRatio = contrastRatio(primary, white)
  if (Math.max(blackRatio, whiteRatio) < 4.5) return null
  return whiteRatio >= blackRatio ? 'white' : 'black'
}

export interface YdA2uiRendererProps {
  messages?: unknown
  store?: A2uiStore
  loading?: boolean
  error?: string
  readonly?: boolean
  emptyTitle?: string
  emptyDescription?: string
  /** Host catalogs keyed by catalog id, then component type. | 宿主目录：目录 ID → 组件类型 → 组件。 */
  catalogs?: A2uiCatalogs
  onAction?: (payload: unknown) => void
  onFunctionCall?: (payload: unknown) => void
  onError?: (errors: string[]) => void
  renderText?: (text: string, node: A2uiComponent) => ReactNode
}

export function YdA2uiRenderer({
  messages,
  store: externalStore,
  loading = false,
  error = '',
  readonly = false,
  emptyTitle,
  emptyDescription,
  catalogs,
  onAction,
  onFunctionCall,
  onError,
  renderText,
}: YdA2uiRendererProps) {
  const { t } = useYdI18n()
  const [store] = useState(() => externalStore ?? createA2uiStore())
  const [errors, setErrors] = useState<string[]>([])
  const processed = useRef(0)
  const firstMessage = useRef<unknown>(null)
  const subscribe = useCallback((listener: () => void) => store.subscribe(listener), [store])
  const version = useSyncExternalStore(
    subscribe,
    () => store.version,
    () => store.version,
  )

  useEffect(() => {
    const list = normalizeMessages(messages)
    if (list.length === 0) {
      if (processed.current > 0) store.clear()
      processed.current = 0
      firstMessage.current = null
      setErrors([])
      return
    }
    if (list.length < processed.current || (processed.current > 0 && list[0] !== firstMessage.current)) {
      store.clear()
      processed.current = 0
    }
    firstMessage.current = list[0]
    if (list.length > processed.current) {
      const result = store.process(list.slice(processed.current))
      processed.current = list.length
      setErrors(result.errors)
      if (result.errors.length > 0) onError?.(result.errors)
    }
  }, [messages, store, onError])

  // Reading version keeps surfaces in sync with protocol updates. | 读取 version 以同步协议更新。
  void version
  const surfaces = store.surfaces
  // Protocol errors stay raw in onError and logs; the surface shows one localized message.
  // 协议错误仍以原文通过 onError 与日志暴露；界面只显示一条本地化提示。
  const resolvedError = error || (errors.length > 0 ? t('a2ui.invalid_message') : '')

  return (
    <div className="yd-a2ui flex min-w-0 flex-col gap-3" aria-label={t('a2ui.surface')}>
      {loading ? (
        <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted" role="status">
          {t('a2ui.loading')}
        </div>
      ) : resolvedError ? (
        <YdErrorState description={resolvedError} retryable={false} compact />
      ) : surfaces.length === 0 ? (
        <YdEmptyState
          icon="bot"
          title={emptyTitle || t('a2ui.empty')}
          description={emptyDescription || t('a2ui.empty_description')}
          compact
        />
      ) : (
        surfaces.map((surface) => (
          <A2uiSurface
            key={surface.id}
            store={store}
            surfaceId={surface.id}
            readonly={readonly}
            catalogs={catalogs}
            renderText={renderText}
            onAction={onAction}
            onFunctionCall={onFunctionCall}
          />
        ))
      )}
    </div>
  )
}

const A2uiSurface = memo(function A2uiSurface({
  store,
  surfaceId,
  readonly,
  catalogs,
  renderText,
  onAction,
  onFunctionCall,
}: {
  store: A2uiStore
  surfaceId: string
  readonly: boolean
  catalogs?: A2uiCatalogs
  renderText?: (text: string, node: A2uiComponent) => ReactNode
  onAction?: (payload: unknown) => void
  onFunctionCall?: (payload: unknown) => void
}) {
  const { t } = useYdI18n()
  const surface = store.getSurface(surfaceId)
  const [localValues, setLocalValues] = useState<Record<string, unknown>>({})
  const [activeTabs, setActiveTabs] = useState<Record<string, string>>({})
  const [modals, setModals] = useState<Record<string, boolean>>({})
  // Action failures are visible in place; protocol details stay in the store warning log.
  // 动作失败在界面上就地可见；协议细节保留在 store 警告日志中。
  const [actionWarning, setActionWarning] = useState(false)
  const subscribeSurface = useCallback((listener: () => void) => store.subscribe(listener), [store])
  const surfaceVersion = useSyncExternalStore(
    subscribeSurface,
    () => store.getSurfaceVersion(surfaceId),
    () => store.getSurfaceVersion(surfaceId),
  )
  void surfaceVersion

  const runtime = useMemo<Runtime>(
    () => ({
      store,
      surfaceId,
      version: surfaceVersion,
      readonly,
      localValues,
      activeTabs,
      modals,
      catalogs,
      setLocal: (key, value) => setLocalValues((current) => ({ ...current, [key]: value })),
      setTab: (key, value) => setActiveTabs((current) => ({ ...current, [key]: value })),
      setModal: (key, value) => setModals((current) => ({ ...current, [key]: value })),
      dispatch: (sourceId, action, scope) => {
        if (readonly) return null
        const payload = store.buildAction(surfaceId, sourceId, action, scope)
        if (payload) {
          setActionWarning(false)
          onAction?.(payload)
          if ('functionCall' in payload) onFunctionCall?.(payload)
        } else if (action !== undefined && action !== null) {
          // An action was supplied but could not be normalized or dispatched.
          // 已提供动作但无法归一化或派发时显式提示。
          setActionWarning(true)
        }
        return payload
      },
      setData: (path, value) => {
        if (!readonly) store.setData(surfaceId, path, value)
      },
      renderText,
    }),
    [store, surfaceId, surfaceVersion, readonly, localValues, activeTabs, modals, catalogs, onAction, onFunctionCall, renderText],
  )

  if (!surface) return null
  const label =
    typeof surface.theme.agentDisplayName === 'string'
      ? `${t('a2ui.surface')} · ${surface.theme.agentDisplayName}`
      : t('a2ui.surface')
  const surfaceStyle: Record<string, string> = {}
  const primary = parseHexColor(surface.theme.primaryColor)
  const onPrimary = primary ? readableOnPrimary(primary.rgb) : null
  if (primary && onPrimary) {
    surfaceStyle['--color-primary'] = primary.css
    surfaceStyle['--color-on-primary'] = onPrimary
  }
  const pair = accessiblePair(
    parseHexColor(surface.theme.backgroundColor),
    parseHexColor(surface.theme.foregroundColor),
  )
  if (pair) {
    surfaceStyle['--color-background'] = pair.background
    surfaceStyle['--color-foreground'] = pair.foreground
  }
  return (
    <RuntimeContext.Provider value={runtime}>
      <div
        className="yd-a2ui-surface"
        role="group"
        aria-label={label}
        ref={(node) => applyYdStyle(node, surfaceStyle)}
      >
        {actionWarning ? <YdAlert tone="warning" title={t('a2ui.action_failed')} /> : null}
        {surface.components.has(surface.rootId) ? (
          <A2uiNode nodeId={surface.rootId} scope="" />
        ) : (
          <div className="yd-empty" role="status">
            <p className="text-sm text-subtle">{t('a2ui.empty')}</p>
          </div>
        )}
      </div>
    </RuntimeContext.Provider>
  )
})

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

interface A2uiCatalogBoundaryProps {
  component: ComponentType<A2uiComponentContext>
  context: A2uiComponentContext
  message: string
}

interface A2uiCatalogBoundaryState {
  failed: boolean
}

/**
 * Host catalog failures stay local to the node and render a visible warning.
 * 宿主目录组件失败只影响当前节点，并渲染可见警告。
 */
class A2uiCatalogBoundary extends Component<
  A2uiCatalogBoundaryProps,
  A2uiCatalogBoundaryState
> {
  override state: A2uiCatalogBoundaryState = { failed: false }

  static getDerivedStateFromError(): A2uiCatalogBoundaryState {
    return { failed: true }
  }

  override componentDidUpdate(previous: A2uiCatalogBoundaryProps): void {
    if (previous.component !== this.props.component && this.state.failed) {
      this.setState({ failed: false })
    }
  }

  override render(): ReactNode {
    if (this.state.failed) {
      return <YdAlert tone="warning" title={this.props.message} />
    }
    const CatalogComponent = this.props.component
    return <CatalogComponent {...this.props.context} />
  }
}

function A2uiNode({
  nodeId,
  scope,
  depth = 0,
  ancestors = [],
}: {
  nodeId: string
  scope: string
  depth?: number
  ancestors?: readonly string[]
}) {
  const runtime = useContext(RuntimeContext)
  const { t } = useYdI18n()
  const [choiceQuery, setChoiceQuery] = useState('')
  const surface = runtime?.store.getSurface(runtime.surfaceId)
  const component = surface?.components.get(nodeId)
  const data = surface?.data
  // The context never exposes the mutable store and is recreated only when node data changes.
  // 上下文不暴露可变 store，仅在节点数据变化时重建。
  const catalogContext = useMemo<A2uiComponentContext | null>(() => {
    if (!runtime || !surface || !component) return null
    const nodeScope = scope
    return {
      node: component,
      data: surface.data,
      scope: nodeScope,
      surfaceId: runtime.surfaceId,
      catalogId: surface.catalogId,
      readonly: runtime.readonly,
      resolveText: (value, valueScope = nodeScope) =>
        resolveA2uiText(value, surface.data, valueScope),
      resolveValue: (value, valueScope = nodeScope) =>
        resolveA2uiValue(value, surface.data, valueScope),
      dispatch: (action = component.props.action, actionScope = nodeScope) =>
        runtime.dispatch(nodeId, action, actionScope),
      setData: (path, value) => runtime.setData(joinA2uiPath(nodeScope, path), value),
    }
  }, [runtime, surface, component, data, scope, nodeId])
  if (!runtime) throw new Error('A2uiNode must be rendered inside YdA2uiRenderer. | A2uiNode 必须在 YdA2uiRenderer 内渲染。')
  // Cyclic or excessively deep component graphs degrade to a visible warning instead of recursing.
  // 循环或过深的组件图降级为可见警告，而不是继续递归。
  if (depth >= 64 || ancestors.includes(nodeId)) {
    return <YdAlert tone="warning" title={t('a2ui.recursion_blocked')} />
  }
  const nextAncestors = [...ancestors, nodeId]
  if (!component) return null
  const nodeType = component.type
  const props = component.props
  // Host catalogs are consulted before the built-in basic catalog, so hosts can override types.
  // 先查宿主目录再回退基础目录，因此宿主可以覆盖基础组件类型。
  const customComponent = surface
    ? runtime.catalogs?.[surface.catalogId]?.[nodeType] ??
      runtime.catalogs?.basic?.[nodeType]
    : undefined

  const text = (value: unknown) => resolveA2uiText(value, data, scope)
  const num = (value: unknown, fallback = 0) => resolveA2uiNumber(value, data, scope, fallback)
  const bool = (value: unknown, fallback = false) => resolveA2uiBoolean(value, data, scope, fallback)
  const list = (value: unknown) => resolveA2uiStringList(value, data, scope)
  const children = surface ? runtime.store.childRefs(surface, props.children, scope) : []
  const single = (key: string) => (surface ? runtime.store.singleChildRef(surface, props[key], scope) : null)
  const bindingOf = (value: unknown) => {
    if (!isRecord(value)) return null
    const path = value['@path'] ?? value.path
    return typeof path === 'string' ? path : null
  }
  const localKey = (name: string) => `${runtime.surfaceId}:${scope}:${nodeId}:${name}`
  const bound = (value: unknown, name: string) => {
    const path = bindingOf(value)
    if (path) return resolveA2uiPath(data, path, scope)
    if (localKey(name) in runtime.localValues) return runtime.localValues[localKey(name)]
    return resolveA2uiValue(value, data, scope)
  }
  const setBound = (value: unknown, name: string, next: unknown) => {
    if (runtime.readonly) return
    const path = bindingOf(value)
    if (path) runtime.setData(joinA2uiPath(scope, path), next)
    else runtime.setLocal(localKey(name), next)
  }
  const accessibility = isRecord(props.accessibility) ? props.accessibility : {}
  const accessLabel = typeof accessibility.label === 'string' ? accessibility.label : undefined
  const required = JSON.stringify(props['@checks'] ?? '').includes('required')
  const weight = num(props.weight, 0)
  const weightStyle: YdStyleMap | null = weight > 0 ? { flexGrow: weight, flexBasis: '0%' } : null
  const dispatch = () => runtime.dispatch(nodeId, props.action, scope)
  const renderText = runtime.renderText
  // Unsupported @call values never execute; surface one visible degradation notice instead
  // of silently rendering an empty value.
  // 不支持的 @call 值永不执行；渲染一条可见降级提示，而不是静默渲染空值。
  const unresolvedCall = collectA2uiValueWarnings(props).includes(
    A2UI_WARNING_CODES.unresolvedCall,
  )

  const wrap = (content: ReactNode) => (
    <div
      className="min-w-0"
      ref={(node) => applyYdStyle(node, weightStyle)}
      data-a2ui-type={nodeType}
      data-a2ui-id={nodeId}
    >
      {unresolvedCall ? (
        <div data-a2ui-warning="unresolved_call" className="mb-2">
          <YdAlert tone="warning" title={t('a2ui.unresolved_call')} />
        </div>
      ) : null}
      {content}
    </div>
  )

  if (customComponent && catalogContext) {
    return wrap(
      <A2uiCatalogBoundary
        component={customComponent}
        context={catalogContext}
        message={t('a2ui.component_error', { type: nodeType })}
      />,
    )
  }
  if (nodeType === 'Text') {
    const value = text(props.text)
    return wrap(
      <span className={props.variant === 'caption' ? 'yd-a2ui-text block whitespace-pre-wrap text-xs text-muted' : 'yd-a2ui-text block whitespace-pre-wrap text-sm text-foreground'}>
        {renderText ? renderText(value, component) : value}
      </span>,
    )
  }
  if (nodeType === 'Image') {
    const imageUrl = safeMediaUrl(text(props.url))
    if (!imageUrl) return null
    const image = (
      <img
        src={imageUrl}
        alt={text(props.description) || t('a2ui.image_alt')}
        loading="lazy"
        decoding="async"
        ref={(node) =>
          applyYdStyle(node, {
            maxWidth: '100%',
            borderRadius: '8px',
            objectFit: String(props.fit ?? 'fill'),
          })
        }
      />
    )
    // Image preview is opt-in per node; FilePreview is the dedicated extension for documents.
    // 图片预览按节点显式开启；文档由专用扩展 FilePreview 处理。
    if (bool(props.preview)) {
      return wrap(
        <A2uiImagePreview
          url={imageUrl}
          name={text(props.description)}
          alt={text(props.description) || t('a2ui.image_alt')}
        >
          {image}
        </A2uiImagePreview>,
      )
    }
    return wrap(image)
  }
  if (nodeType === 'FilePreview') {
    return wrap(
      <A2uiFilePreview
        url={text(props.url)}
        name={text(props.name ?? props.fileName)}
        mimeType={text(props.mimeType ?? props.mediaType)}
        description={text(props.description)}
        height={num(props.height, 320)}
      />,
    )
  }
  if (nodeType === 'Icon') {
    const raw = props.name
    if (isRecord(raw) && 'svgPath' in raw) {
      return wrap(
        <svg viewBox="0 0 24 24" width={20} height={20} fill="none" stroke="currentColor" strokeWidth={2} aria-label={accessLabel} aria-hidden={!accessLabel || undefined}>
          <path d={text(raw.svgPath)} />
        </svg>,
      )
    }
    return wrap(<YdIcon name={mapA2uiIcon(resolveA2uiValue(raw, data, scope))} size={20} title={accessLabel} decorative={!accessLabel} />)
  }
  if (nodeType === 'Video') {
    const videoUrl = safeMediaUrl(text(props.url))
    if (!videoUrl) return null
    return wrap(<video src={videoUrl} controls preload="metadata" className="max-h-80 w-full rounded-card bg-black" />)
  }
  if (nodeType === 'AudioPlayer') {
    const audioUrl = safeMediaUrl(text(props.url))
    return wrap(
      <div className="flex flex-col gap-1">
        {props.description ? <p className="text-xs text-muted">{text(props.description)}</p> : null}
        {audioUrl ? <audio src={audioUrl} controls preload="metadata" className="w-full" /> : null}
      </div>,
    )
  }
  if (nodeType === 'Row' || nodeType === 'Column' || nodeType === 'List') {
    const direction = nodeType === 'Row' ? 'row' : nodeType === 'Column' ? 'column' : props.direction === 'horizontal' ? 'row' : 'column'
    const justifyContent =
      props.justify === 'center' ? 'center' : props.justify === 'end' ? 'flex-end' : props.justify === 'spaceBetween' ? 'space-between' : props.justify === 'spaceAround' ? 'space-around' : props.justify === 'spaceEvenly' ? 'space-evenly' : 'flex-start'
    const alignItems = props.align === 'center' ? 'center' : props.align === 'end' ? 'flex-end' : props.align === 'start' ? 'flex-start' : 'stretch'
    return wrap(
      <div
        className={nodeType === 'List' ? 'yd-a2ui-list flex min-w-0 flex-wrap gap-2' : 'flex min-w-0 flex-wrap gap-3'}
        ref={(node) => applyYdStyle(node, { flexDirection: direction, justifyContent, alignItems })}
      >
        {children.map((ref) => (
          <A2uiNode key={ref.key} nodeId={ref.id} scope={ref.scope} depth={depth + 1} ancestors={nextAncestors} />
        ))}
      </div>,
    )
  }
  if (nodeType === 'Card') {
    const child = single('child')
    return wrap(
      <div className="yd-card p-3">
        {child ? <A2uiNode nodeId={child.id} scope={child.scope} depth={depth + 1} ancestors={nextAncestors} /> : null}
      </div>,
    )
  }
  if (nodeType === 'Tabs') {
    const tabs = (Array.isArray(props.tabs) ? props.tabs : Array.isArray(props.tabItems) ? props.tabItems : []).filter(isRecord)
    const key = `${runtime.surfaceId}:${nodeId}:${scope}:tabs`
    const ids = tabs.map((tab) => (typeof tab.child === 'string' ? tab.child : isRecord(tab.child) && typeof tab.child.id === 'string' ? tab.child.id : ''))
    const active = runtime.activeTabs[key] && ids.includes(runtime.activeTabs[key]) ? runtime.activeTabs[key] : ids[0] ?? ''
    return wrap(
      <div className="flex flex-col gap-3">
        <div className="yd-tablist" role="tablist" aria-label={accessLabel || t('a2ui.tabs')}>
          {tabs.map((tab, index) => (
            <button key={ids[index]} type="button" className="yd-tab" role="tab" aria-selected={ids[index] === active} onClick={() => runtime.setTab(key, ids[index])}>
              {text(tab.title)}
            </button>
          ))}
        </div>
        {active ? (
          <A2uiNode
            key={active}
            nodeId={active}
            scope={scope}
            depth={depth + 1}
            ancestors={nextAncestors}
          />
        ) : null}
      </div>,
    )
  }
  if (nodeType === 'Modal') {
    const trigger = single('trigger')
    const content = single('content')
    const key = `${runtime.surfaceId}:${nodeId}:${scope}:modal`
    const open = Boolean(runtime.modals[key])
    return wrap(
      <>
        {trigger ? (
          <div
            onClick={() => {
              // Readonly surfaces must not open modals from their trigger.
              // 只读表面不得通过触发器打开模态框。
              if (!runtime.readonly) runtime.setModal(key, true)
            }}
          >
            <A2uiNode nodeId={trigger.id} scope={trigger.scope} depth={depth + 1} ancestors={nextAncestors} />
          </div>
        ) : null}
        <YdDialog open={open} onOpenChange={(value) => runtime.setModal(key, value)} title={accessLabel || t('a2ui.surface')}>
          {content ? <A2uiNode nodeId={content.id} scope={content.scope} depth={depth + 1} ancestors={nextAncestors} /> : null}
        </YdDialog>
      </>,
    )
  }
  if (nodeType === 'Divider') {
    return wrap(props.axis === 'vertical' ? <span className="inline-block h-5 w-px bg-border" /> : <hr className="yd-divider my-1" />)
  }
  if (nodeType === 'Button') {
    const child = single('child')
    return wrap(
      <YdButton
        variant={props.variant === 'primary' ? 'solid' : props.variant === 'borderless' ? 'ghost' : 'outline'}
        tone={props.variant === 'primary' ? 'primary' : 'neutral'}
        size="sm"
        aria-label={accessLabel}
        disabled={runtime.readonly}
        onClick={dispatch}
      >
        {child ? <A2uiNode nodeId={child.id} scope={child.scope} depth={depth + 1} ancestors={nextAncestors} /> : null}
      </YdButton>,
    )
  }
  if (nodeType === 'TextField') {
    const longText = props.variant === 'longText'
    return wrap(
      <label className="yd-field">
        <span className="yd-label" data-required={required || undefined}>{text(props.label)}</span>
        {longText ? (
          <textarea
            className="yd-textarea"
            rows={4}
            value={String(bound(props.value, 'value') ?? '')}
            placeholder={text(props.placeholder)}
            aria-label={accessLabel}
            disabled={runtime.readonly}
            onChange={(event) => setBound(props.value, 'value', event.target.value)}
          />
        ) : (
          <YdInput
            type={props.variant === 'number' ? 'number' : props.variant === 'obscured' ? 'password' : 'text'}
            value={String(bound(props.value, 'value') ?? '')}
            placeholder={text(props.placeholder)}
            ariaLabel={accessLabel}
            disabled={runtime.readonly}
            onChange={(value) => setBound(props.value, 'value', props.variant === 'number' ? (value === '' ? '' : Number(value)) : value)}
          />
        )}
      </label>,
    )
  }
  if (nodeType === 'CheckBox') {
    return wrap(
      <YdCheckbox
        checked={Boolean(bound(props.value, 'value'))}
        label={text(props.label)}
        ariaLabel={accessLabel}
        disabled={runtime.readonly}
        onChange={(checked) => setBound(props.value, 'value', checked)}
      />,
    )
  }
  if (nodeType === 'ChoicePicker') {
    const options = (Array.isArray(props.options) ? props.options : []).filter(isRecord).map((option) => ({
      value: String(option.value ?? ''),
      label: text(option.label),
    }))
    const values = list(bound(props.value, 'value'))
    const multiple = props.variant === 'multipleSelection'
    const filterable = bool(props.filterable)
    const query = choiceQuery.trim().toLowerCase()
    const visibleOptions = query
      ? options.filter(
          (option) =>
            option.label.toLowerCase().includes(query) || option.value.toLowerCase().includes(query),
        )
      : options
    const filterInput = filterable ? (
      <YdInput
        value={choiceQuery}
        onChange={setChoiceQuery}
        placeholder={t('a2ui.search')}
        ariaLabel={t('a2ui.search')}
        disabled={runtime.readonly}
      />
    ) : null
    if (!multiple && props.displayStyle !== 'chips') {
      return wrap(
        <fieldset className="m-0 border-0 p-0">
          <legend className="yd-label mb-2" data-required={required || undefined}>{text(props.label)}</legend>
          {filterInput}
          <YdRadioGroup
            options={visibleOptions}
            value={values[0]}
            disabled={runtime.readonly}
            onChange={(value) => setBound(props.value, 'value', [value])}
          />
        </fieldset>,
      )
    }
    return wrap(
      <fieldset className="m-0 border-0 p-0">
        <legend className="yd-label mb-2" data-required={required || undefined}>{text(props.label)}</legend>
        {filterInput}
        <div className={props.displayStyle === 'chips' ? 'flex flex-wrap gap-1.5' : 'flex flex-col gap-2'}>
          {visibleOptions.map((option) => {
            const selected = values.includes(option.value)
            if (props.displayStyle === 'chips') {
              return (
                <button
                  key={option.value}
                  type="button"
                  className="yd-a2ui-choice"
                  data-selected={selected || undefined}
                  aria-pressed={selected}
                  disabled={runtime.readonly}
                  onClick={() => {
                    if (multiple) {
                      const set = new Set(values)
                      if (set.has(option.value)) set.delete(option.value)
                      else set.add(option.value)
                      setBound(props.value, 'value', [...set])
                    } else {
                      setBound(props.value, 'value', [option.value])
                    }
                  }}
                >
                  {option.label}
                </button>
              )
            }
            return (
              <YdCheckbox
                key={option.value}
                checked={selected}
                label={option.label}
                disabled={runtime.readonly}
                onChange={(checked) => {
                  if (multiple) {
                    const set = new Set(values)
                    if (checked) set.add(option.value)
                    else set.delete(option.value)
                    setBound(props.value, 'value', [...set])
                  } else {
                    setBound(props.value, 'value', checked ? [option.value] : [])
                  }
                }}
              />
            )
          })}
        </div>
      </fieldset>,
    )
  }
  if (nodeType === 'Slider') {
    return wrap(
      <YdSlider
        value={num(bound(props.value, 'value'), num(props.min, 0))}
        min={num(props.min, 0)}
        max={num(props.max, 100)}
        step={num(props.steps, 0) > 1 ? (num(props.max, 100) - num(props.min, 0)) / (num(props.steps, 1) - 1) : 1}
        label={text(props.label)}
        disabled={runtime.readonly}
        onChange={(value) => setBound(props.value, 'value', value)}
      />,
    )
  }
  if (nodeType === 'DateTimeInput') {
    const value = String(bound(props.value, 'value') ?? '')
    const showDate = bool(props.enableDate) || (!bool(props.enableTime) && !bool(props.enableDate))
    const showTime = bool(props.enableTime) || (!bool(props.enableTime) && !bool(props.enableDate))
    const dateValue = /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : ''
    const timeValue = value.includes('T')
      ? value.slice(11, 19)
      : /^\d{2}:\d{2}/.test(value)
        ? value.slice(0, 8)
        : ''
    // Native date/time inputs accept only their own fragment; keep the bound ISO value.
    // 原生日期/时间输入只接受对应片段；绑定值仍保持 ISO。
    const displayValue = showDate && showTime ? value.slice(0, 16) : showDate ? dateValue : timeValue
    const inputType = showDate && showTime ? 'datetime-local' : showDate ? 'date' : 'time'
    const update = (next: string): void => {
      if (showDate && showTime) setBound(props.value, 'value', next.length === 16 ? `${next}:00` : next)
      else if (showDate) setBound(props.value, 'value', `${next}T${timeValue || '00:00:00'}`)
      else setBound(props.value, 'value', `${dateValue || new Date().toISOString().slice(0, 10)}T${next || '00:00:00'}`)
    }
    return wrap(
      <label className="yd-field">
        <span className="yd-label">{text(props.label)}</span>
        <YdInput type={inputType} value={displayValue} disabled={runtime.readonly} onChange={update} />
      </label>,
    )
  }
  if (nodeType === 'Chart') {
    // Unknown chart types degrade to a line chart; empty data is handled by YdChart.
    // 未知图表类型降级为折线图；空数据由 YdChart 处理。
    const categories = (Array.isArray(props.categories) ? props.categories : []).map((category) =>
      text(category),
    )
    const rawSeries = Array.isArray(props.series) ? props.series : []
    const chartSeries: YdChartSeries[] = rawSeries.filter(isRecord).map((item, index) => ({
      key: String(item.key ?? index),
      label: text(item.label ?? t('a2ui.series', { index: index + 1 })),
      ...(typeof item.color === 'string' ? { color: item.color } : {}),
      values: (Array.isArray(item.values) ? item.values : []).map((value) => num(value, 0)),
    }))
    const rawType = String(props.chartType ?? props.type ?? 'line')
    const chartType: YdChartType =
      rawType === 'bar' || rawType === 'area' || rawType === 'pie' || rawType === 'sparkline'
        ? rawType
        : 'line'
    return wrap(
      <YdChart
        type={chartType}
        categories={categories}
        series={chartSeries}
        height={num(props.height, 240)}
        ariaLabel={accessLabel || text(props.title)}
      />,
    )
  }
  return wrap(
    <YdAlert tone="warning" title={t('a2ui.unsupported_component', { type: nodeType })} />,
  )
}