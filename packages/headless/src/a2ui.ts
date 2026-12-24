/*
 * A2UI protocol support for the Vue and React renderers.
 * Supports v1.0 and v0.9 message envelopes plus v0.8 normalisation, dynamic path binding,
 * template child lists and action dispatch. No protocol data is eval'd.
 * 供 Vue 与 React 渲染器使用的 A2UI 协议支持。
 * 支持 v1.0 与 v0.9 消息包络及 v0.8 归一化、动态路径绑定、模板子列表与动作派发；不执行任何协议数据。
 */

/**
 * Hard limits for untrusted protocol payloads. Renderers additionally guard recursion depth.
 * 不可信协议载荷的硬上限；渲染器还会额外防护递归深度。
 */
export const A2UI_LIMITS = {
  messages: 200,
  /** Maximum live surfaces per store; further create messages fail explicitly. */
  /** 每个存储的最大存活 surface 数；超出的创建消息显式失败。 */
  surfaces: 64,
  components: 2000,
  idLength: 128,
  typeLength: 64,
  stringLength: 100_000,
  valueDepth: 64,
  arrayItems: 10_000,
  objectKeys: 1_000,
  pathSegments: 64,
  templateItems: 2_000,
  valueNodes: 100_000,
} as const

/**
 * Explicit degradation codes. Renderers and hosts can observe these instead of guessing
 * why an A2UI value or action produced no output.
 * 显式降级错误码。渲染器与宿主可据此观察 A2UI 值或动作为何没有输出，而无需猜测。
 */
export const A2UI_WARNING_CODES = {
  /** `@call` dynamic values are never executed. | `@call` 动态值永不执行。 */
  unresolvedCall: 'a2ui_unresolved_call',
  /** functionCall is present but has no callable name. | functionCall 存在但缺少可调用名称。 */
  invalidFunctionCall: 'a2ui_invalid_function_call',
  /** Action data matches no supported shape. | 动作数据不匹配任何受支持结构。 */
  unknownAction: 'a2ui_unknown_action',
} as const

export type A2uiWarningCode = (typeof A2UI_WARNING_CODES)[keyof typeof A2UI_WARNING_CODES]
export type A2uiWarningSink = (code: A2uiWarningCode) => void

export type A2uiJsonValue =
  | string
  | number
  | boolean
  | null
  | A2uiJsonValue[]
  | { [key: string]: A2uiJsonValue }

export interface A2uiComponent {
  id: string
  type: string
  props: Record<string, unknown>
}

export interface A2uiSurface {
  id: string
  catalogId: string
  rootId: string
  components: Map<string, A2uiComponent>
  data: unknown
  theme: Record<string, unknown>
  rendering: boolean
  createdAt: number
}

export interface A2uiChildRef {
  id: string
  key: string
  /** Absolute data scope applied to relative paths inside the child. | 子项相对路径使用的绝对数据作用域。 */
  scope: string
}

export interface A2uiAction {
  name: string
  userMessage?: string
  context: Record<string, unknown>
  functionCall?: Record<string, unknown>
}

export interface A2uiActionMessage {
  version: '1.0'
  action: {
    name: string
    surfaceId: string
    sourceComponentId: string
    timestamp: string
    context: Record<string, unknown>
    userMessage?: string
  }
}

export interface A2uiFunctionCallMessage {
  version: '1.0'
  action: {
    name: string
    surfaceId: string
    sourceComponentId: string
    timestamp: string
    context: Record<string, unknown>
  }
  functionCall: Record<string, unknown>
}

/**
 * Read-only view passed to host-registered A2UI catalog components.
 * Host components are trusted code, render only as leaves and never receive the mutable store.
 * 传给宿主注册 A2UI 目录组件的只读视图。
 * 宿主组件是可信代码，仅作为叶子渲染，且不会获得可变 store。
 */
export interface A2uiComponentContext {
  /** Component node being rendered. | 正在渲染的组件节点。 */
  node: A2uiComponent
  /** Current surface data model. Treat as read-only; write through setData. | 当前表面数据模型。只读使用，写入请通过 setData。 */
  readonly data: unknown
  /** Absolute data scope applied to relative paths. | 相对路径使用的绝对数据作用域。 */
  readonly scope: string
  /** Surface identifier. | 表面标识。 */
  readonly surfaceId: string
  /** Active catalog id declared by the surface. | 表面声明的活动目录 ID。 */
  readonly catalogId: string
  /** Whether the surface is read-only; dispatch/setData are no-ops then. | 表面是否只读；只读时 dispatch/setData 无效。 */
  readonly readonly: boolean
  /** Resolves a DynamicValue to display text within the node scope. | 在节点作用域内将动态值解析为展示文本。 */
  resolveText: (value: unknown, scope?: string) => string
  /** Resolves a DynamicValue within the node scope. | 在节点作用域内解析动态值。 */
  resolveValue: (value: unknown, scope?: string) => unknown
  /** Dispatches the node action (or an explicit action); null when read-only or invalid. | 派发节点动作（或显式动作）；只读或无效时返回 null。 */
  dispatch: (action?: unknown, scope?: string) => A2uiActionMessage | A2uiFunctionCallMessage | null
  /** Writes a JSON Pointer value; no-op when read-only. | 按 JSON Pointer 写入值；只读时无效。 */
  setData: (path: string, value: unknown) => void
}

export interface A2uiProcessResult {
  changed: string[]
  deleted: string[]
  errors: string[]
  /** Explicit non-fatal degradations observed while processing. | 处理期间观察到的显式非致命降级。 */
  warnings: string[]
  version: number
}

type UnknownRecord = Record<string, unknown>

function isRecord(value: unknown): value is UnknownRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/** Accept a surface id only when it is present and within the hard length limit. */
/** 仅接受存在且未超过硬长度上限的 surface id。 */
function boundedSurfaceId(value: unknown): string {
  const id = asString(value)
  return id.length <= A2UI_LIMITS.idLength ? id : ''
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/**
 * Bounds untrusted protocol values by depth, string length, container sizes and node count.
 * 按深度、字符串长度、容器大小与节点数限制不可信协议值。
 */
function withinA2uiLimits(
  value: unknown,
  depth = 0,
  budget: { nodes: number } = { nodes: 0 },
): boolean {
  if (depth > A2UI_LIMITS.valueDepth) return false
  budget.nodes += 1
  if (budget.nodes > A2UI_LIMITS.valueNodes) return false
  if (typeof value === 'string') return value.length <= A2UI_LIMITS.stringLength
  if (Array.isArray(value)) {
    if (value.length > A2UI_LIMITS.arrayItems) return false
    return value.every((item) => withinA2uiLimits(item, depth + 1, budget))
  }
  if (!isRecord(value)) return true
  const entries = Object.entries(value)
  if (entries.length > A2UI_LIMITS.objectKeys) return false
  return entries.every(([, item]) => withinA2uiLimits(item, depth + 1, budget))
}

function normalizePointer(path: string): string {
  if (!path || path === '/') return ''
  return path.startsWith('/') ? path : `/${path}`
}

function decodeSegment(segment: string): string {
  return segment.replace(/~1/g, '/').replace(/~0/g, '~')
}

/** Segments that could reach or reassign a prototype when used in JSON Pointers. */
/** JSON Pointer 中使用时可能触达或改写原型链的片段。 */
const UNSAFE_PATH_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype'])

/** True when a decoded segment could reach a prototype member. | 解码后的片段是否可能触达原型成员。 */
function isUnsafePathSegment(segment: string): boolean {
  return UNSAFE_PATH_SEGMENTS.has(segment)
}

/** Error returned when a data model write targets a prototype-manipulating segment. */
/** 数据模型写入命中可操纵原型链的片段时返回的错误。 */
const UNSAFE_PATH_ERROR = 'a2ui_unsafe_path_segment'

/** Escapes a JSON Pointer segment: `~` becomes `~0` and `/` becomes `~1`. */
/** 转义 JSON Pointer 片段：`~` 变为 `~0`，`/` 变为 `~1`。 */
function encodeSegment(segment: string): string {
  return segment.replace(/~/g, '~0').replace(/\//g, '~1')
}

/** Joins an absolute scope with a relative or absolute JSON Pointer. */
export function joinA2uiPath(scope: string, path: string): string {
  if (!path) return scope
  if (path.startsWith('/')) return normalizePointer(path)
  const base = scope.replace(/\/+$/, '')
  return normalizePointer(`${base}/${path}`)
}

/** Resolves a JSON Pointer against a data model without evaluating code. */
export function resolveA2uiPath(data: unknown, path: string, scope = ''): unknown {
  const pointer = path.startsWith('/') || path === '' ? normalizePointer(path) : joinA2uiPath(scope, path)
  if (pointer === '') return data
  const segments = pointer.split('/').slice(1)
  if (segments.length > A2UI_LIMITS.pathSegments) return undefined
  let current: unknown = data
  for (const raw of segments) {
    if (current === null || current === undefined) return undefined
    const segment = decodeSegment(raw)
    // Prototype-manipulating segments never resolve, even when inherited. | 可操纵原型链的片段一律不解析，包括继承成员。
    if (isUnsafePathSegment(segment)) return undefined
    if (Array.isArray(current)) {
      if (segment === '-') return undefined
      const index = Number(segment)
      if (!Number.isInteger(index)) return undefined
      // Only own entries resolve, so polluted prototypes cannot leak data. | 仅解析自有条目，避免被污染的原型泄漏数据。
      if (!Object.prototype.hasOwnProperty.call(current, index)) return undefined
      current = current[index]
    } else if (isRecord(current)) {
      // Own properties only: inherited members such as `toString` must not leak. | 仅自有属性：不得泄漏 `toString` 等继承成员。
      if (!Object.prototype.hasOwnProperty.call(current, segment)) return undefined
      current = current[segment]
    } else {
      return undefined
    }
  }
  return current
}

/** Immutably sets a JSON Pointer value, cloning only the changed path. */
/** 按 JSON Pointer 不可变写入值，仅克隆变更路径。 */
export function setA2uiPath(data: unknown, path: string, value: unknown): unknown {
  const pointer = normalizePointer(path)
  if (pointer === '') return withinA2uiLimits(value) ? value : data
  const segments = pointer.split('/').slice(1).map(decodeSegment)
  if (
    segments.length > A2UI_LIMITS.pathSegments ||
    segments.some(isUnsafePathSegment) ||
    !withinA2uiLimits(value)
  ) {
    // Unsafe or oversized writes leave the caller's model untouched. | 不安全或超限的写入不改动调用方的数据模型。
    return data
  }
  const clone = Array.isArray(data) ? [...data] : isRecord(data) ? { ...data } : {}
  let current: UnknownRecord | unknown[] = clone
  for (let index = 0; index < segments.length - 1; index += 1) {
    const segment = segments[index]
    if (Array.isArray(current)) {
      const arrayIndex = Number(segment)
      const existing = Object.prototype.hasOwnProperty.call(current, arrayIndex)
        ? current[arrayIndex]
        : undefined
      const next: UnknownRecord | unknown[] = Array.isArray(existing)
        ? [...existing]
        : isRecord(existing)
          ? { ...existing }
          : {}
      current[arrayIndex] = next
      current = next
    } else {
      const existing = Object.prototype.hasOwnProperty.call(current, segment)
        ? current[segment]
        : undefined
      const next: UnknownRecord | unknown[] = Array.isArray(existing)
        ? [...existing]
        : isRecord(existing)
          ? { ...existing }
          : {}
      current[segment] = next
      current = next
    }
  }
  const last = segments[segments.length - 1]
  if (Array.isArray(current)) current[Number(last)] = value
  else current[last] = value
  return clone
}

/**
 * Resolves literals, `{literalString}` style v0.8 values and `{@path}` / `{path}` bindings.
 * Unsupported `@call` values degrade to `undefined` and report through the optional sink.
 * 解析字面量、v0.8 风格字面量对象以及 `{@path}` / `{path}` 绑定。
 * 不支持的 `@call` 值降级为 `undefined`，并通过可选回调显式上报。
 */
export function resolveA2uiValue(
  value: unknown,
  data: unknown,
  scope = '',
  depth = 0,
  warn?: A2uiWarningSink,
): unknown {
  if (depth > A2UI_LIMITS.valueDepth) return undefined
  if (Array.isArray(value)) {
    return value.map((item) => resolveA2uiValue(item, data, scope, depth + 1, warn))
  }
  if (!isRecord(value)) return value
  const atPath = value['@path']
  const plainPath = value.path
  if (typeof atPath === 'string') return resolveA2uiPath(data, atPath, scope)
  if (typeof plainPath === 'string' && (Object.keys(value).length === 1 || 'scope' in value)) {
    return resolveA2uiPath(data, plainPath, scope)
  }
  if ('literalString' in value) return value.literalString
  if ('literalNumber' in value) return value.literalNumber
  if ('literalBoolean' in value) return value.literalBoolean
  if ('literal' in value) return value.literal
  if ('@call' in value || 'call' in value) {
    warn?.(A2UI_WARNING_CODES.unresolvedCall)
    return undefined
  }
  const entries = Object.entries(value)
  if (entries.length > A2UI_LIMITS.objectKeys) return undefined
  const out: UnknownRecord = {}
  for (const [key, item] of entries) {
    out[key] = resolveA2uiValue(item, data, scope, depth + 1, warn)
  }
  return out
}

/**
 * Collects explicit degradation warnings for a component property tree.
 * Only `@call` is reported so valid `functionCall` actions, which use a plain `call` key,
 * are not mistaken for unresolved dynamic values.
 * 收集组件属性树中的显式降级警告。仅报告 `@call`，避免把使用普通 `call` 键的合法
 * `functionCall` 动作误判为未解析动态值。
 */
export function collectA2uiValueWarnings(value: unknown): string[] {
  const warnings: string[] = []
  const budget = { nodes: 0 }
  const walk = (item: unknown, depth: number): void => {
    if (depth > A2UI_LIMITS.valueDepth) return
    budget.nodes += 1
    if (budget.nodes > A2UI_LIMITS.valueNodes) return
    if (Array.isArray(item)) {
      for (const child of item.slice(0, A2UI_LIMITS.arrayItems)) walk(child, depth + 1)
      return
    }
    if (!isRecord(item)) return
    if ('@call' in item) {
      if (!warnings.includes(A2UI_WARNING_CODES.unresolvedCall)) {
        warnings.push(A2UI_WARNING_CODES.unresolvedCall)
      }
      return
    }
    let inspected = 0
    for (const child of Object.values(item)) {
      if (inspected >= A2UI_LIMITS.objectKeys) break
      inspected += 1
      walk(child, depth + 1)
    }
  }
  walk(value, 0)
  return warnings
}

/** Converts a DynamicString to text; arrays and objects are serialised safely. */
export function resolveA2uiText(value: unknown, data: unknown, scope = ''): string {
  const resolved = resolveA2uiValue(value, data, scope)
  if (resolved === null || resolved === undefined) return ''
  if (typeof resolved === 'string') return resolved
  if (typeof resolved === 'number' || typeof resolved === 'boolean') return String(resolved)
  try {
    return JSON.stringify(resolved)
  } catch {
    return ''
  }
}

export function resolveA2uiNumber(
  value: unknown,
  data: unknown,
  scope = '',
  fallback = 0,
): number {
  const resolved = resolveA2uiValue(value, data, scope)
  return typeof resolved === 'number' && Number.isFinite(resolved) ? resolved : fallback
}

export function resolveA2uiBoolean(
  value: unknown,
  data: unknown,
  scope = '',
  fallback = false,
): boolean {
  const resolved = resolveA2uiValue(value, data, scope)
  return typeof resolved === 'boolean' ? resolved : fallback
}

export function resolveA2uiStringList(
  value: unknown,
  data: unknown,
  scope = '',
): string[] {
  const resolved = resolveA2uiValue(value, data, scope)
  if (!Array.isArray(resolved)) return []
  return resolved.map((item) => String(item))
}

function normalizeComponent(raw: unknown): A2uiComponent | null {
  if (!isRecord(raw)) return null
  // Reject overlong ids instead of truncating: truncation could merge distinct components.
  // 拒绝超长 ID 而非截断，避免不同组件被合并。
  const id = asString(raw.id)
  if (!id || id.length > A2UI_LIMITS.idLength) return null
  const component = raw.component
  if (typeof component === 'string' && component) {
    const { id: _id, component: _component, ...props } = raw
    if (!withinA2uiLimits(props)) return null
    return { id, type: component.slice(0, A2UI_LIMITS.typeLength), props }
  }
  if (isRecord(component)) {
    const entries = Object.entries(component)
    if (entries.length === 0) return null
    const [type, props] = entries[0]
    if (!withinA2uiLimits(props)) return null
    return { id, type: type.slice(0, A2UI_LIMITS.typeLength), props: isRecord(props) ? props : {} }
  }
  // v0.8 may use `type` or `name` at the top level. | v0.8 可能在顶层使用 type 或 name。
  const type = asString(raw.type) || asString(raw.name)
  if (!type || !withinA2uiLimits(raw)) return null
  return { id, type: type.slice(0, A2UI_LIMITS.typeLength), props: raw }
}

interface A2uiActionResolution {
  action: A2uiAction | null
  warning: A2uiWarningCode | null
}

/**
 * Normalizes supported action shapes and reports why an unsupported shape was rejected.
 * 归一化受支持的动作结构，并报告不支持结构被拒绝的原因。
 */
function resolveAction(raw: unknown): A2uiActionResolution {
  // No action is a valid state for non-interactive components. | 非交互组件没有动作是合法状态。
  if (raw === undefined || raw === null) return { action: null, warning: null }
  if (!isRecord(raw)) {
    return { action: null, warning: A2UI_WARNING_CODES.unknownAction }
  }
  if (isRecord(raw.event)) {
    const name = asString(raw.event.name)
    if (!name) return { action: null, warning: A2UI_WARNING_CODES.unknownAction }
    return {
      action: {
        name,
        ...(typeof raw.event.userMessage === 'string' ? { userMessage: raw.event.userMessage } : {}),
        context: isRecord(raw.event.context) ? raw.event.context : {},
      },
      warning: null,
    }
  }
  if (isRecord(raw.functionCall)) {
    // A function call is only dispatchable when it names a host-resolved function.
    // 只有声明了宿主解析函数名的 functionCall 才可派发。
    const call = asString(raw.functionCall.call) || asString(raw.functionCall.name)
    if (!call) {
      return { action: null, warning: A2UI_WARNING_CODES.invalidFunctionCall }
    }
    return {
      action: { name: 'functionCall', context: {}, functionCall: raw.functionCall },
      warning: null,
    }
  }
  // v0.8 action shape: { name, context: [{ key, value }] }. | v0.8 动作结构。
  if (typeof raw.name === 'string' && raw.name) {
    const context: UnknownRecord = {}
    if (Array.isArray(raw.context)) {
      for (const item of raw.context.slice(0, A2UI_LIMITS.arrayItems)) {
        if (isRecord(item) && typeof item.key === 'string') {
          context[item.key] = item.value
        }
      }
    } else if (isRecord(raw.context)) {
      Object.assign(context, raw.context)
    }
    return {
      action: {
        name: raw.name,
        ...(typeof raw.userMessage === 'string' ? { userMessage: raw.userMessage } : {}),
        context,
      },
      warning: null,
    }
  }
  return { action: null, warning: A2UI_WARNING_CODES.unknownAction }
}

function addA2uiComponents(
  surface: A2uiSurface,
  rawComponents: unknown[],
  warnings?: Set<string>,
): string[] {
  const errors: string[] = []
  const record = (error: string): void => {
    if (!errors.includes(error)) errors.push(error)
  }
  for (const raw of rawComponents) {
    if (isRecord(raw) && asString(raw.id).length > A2UI_LIMITS.idLength) {
      // Explicit rejection keeps two distinct overlong ids from colliding after truncation.
      // 显式拒绝，避免两个不同的超长 ID 截断后相互碰撞。
      record('a2ui_component_id_too_long')
      continue
    }
    const component = normalizeComponent(raw)
    if (!component) continue
    if (
      !surface.components.has(component.id) &&
      surface.components.size >= A2UI_LIMITS.components
    ) {
      record('too_many_a2ui_components')
      continue
    }
    surface.components.set(component.id, component)
    if (warnings) {
      for (const code of collectA2uiValueWarnings(component.props)) warnings.add(code)
    }
  }
  return errors
}

/**
 * Reports whether an absolute or relative JSON Pointer contains a prototype-manipulating segment.
 * Segments are decoded before comparison so pointer escaping cannot smuggle a blocked name.
 * 判断绝对或相对 JSON Pointer 是否含可操纵原型链的片段。
 * 比较前先解码片段，避免通过指针转义夹带被拦截的名称。
 */
function hasUnsafePathSegment(path: string): boolean {
  for (const raw of normalizePointer(path).split('/').slice(1)) {
    if (isUnsafePathSegment(decodeSegment(raw))) return true
  }
  return false
}

function applyDataContents(
  data: unknown,
  contents: unknown,
  errors: string[],
): { data: unknown; changed: boolean } {
  if (!Array.isArray(contents)) return { data, changed: true }
  let next = data
  let applied = false
  let rejected = false
  for (const entry of contents.slice(0, A2UI_LIMITS.arrayItems)) {
    if (!isRecord(entry) || typeof entry.key !== 'string') continue
    const key = entry.key.slice(0, A2UI_LIMITS.idLength)
    // Block prototype keys before they reach the path writer. | 在进入路径写入器前拦截原型键。
    if (isUnsafePathSegment(key)) {
      rejected = true
      if (!errors.includes(UNSAFE_PATH_ERROR)) errors.push(UNSAFE_PATH_ERROR)
      continue
    }
    const raw =
      entry.valueString ??
      entry.valueNumber ??
      entry.valueBoolean ??
      entry.valueMap ??
      entry.value
    const parsed = parseValueMap(raw)
    if (parsed === undefined) continue
    next = setA2uiPath(next, `/${encodeSegment(key)}`, parsed)
    applied = true
  }
  return { data: next, changed: rejected ? applied : true }
}

function parseValueMap(value: unknown, depth = 0): unknown {
  if (depth > A2UI_LIMITS.valueDepth) return undefined
  if (Array.isArray(value)) {
    if (value.length > A2UI_LIMITS.arrayItems) return undefined
    return value.map((item) => parseValueMap(item, depth + 1))
  }
  if (!isRecord(value)) return value
  if (typeof value.key === 'string' && ('valueString' in value || 'valueMap' in value)) {
    return parseValueMap(value.valueString ?? value.valueMap)
  }
  const entries = Object.entries(value)
  if (entries.length > A2UI_LIMITS.objectKeys) return undefined
  const out: UnknownRecord = {}
  for (const [key, item] of entries) out[key] = parseValueMap(item, depth + 1)
  return out
}

/**
 * Protocol store. Framework bindings subscribe to version changes; rendering stays in the
 * framework layer so Vue and React share exactly the same protocol semantics.
 * 协议存储。框架绑定订阅版本变化；渲染留在框架层，使 Vue 与 React 共享完全一致的协议语义。
 */
export class A2uiStore {
  private surfacesMap = new Map<string, A2uiSurface>()
  private surfaceVersions = new Map<string, number>()
  private listeners = new Set<() => void>()
  private warningList: string[] = []
  private currentVersion = 0

  get version(): number {
    return this.currentVersion
  }

  get surfaces(): A2uiSurface[] {
    return [...this.surfacesMap.values()]
  }

  /**
   * Deduplicated degradation warnings observed so far. Hosts can log these codes and
   * renderers use them to explain visibly degraded values or actions.
   * 目前为止去重的降级警告。宿主可记录这些错误码，渲染器据此解释显式降级的值或动作。
   */
  get warnings(): readonly string[] {
    return this.warningList
  }

  clearWarnings(): void {
    this.warningList = []
  }

  private recordWarning(code: string): void {
    if (!this.warningList.includes(code)) this.warningList.push(code)
  }

  getSurface(surfaceId: string): A2uiSurface | undefined {
    return this.surfacesMap.get(surfaceId)
  }

  getSurfaceVersion(surfaceId: string): number {
    return this.surfaceVersions.get(surfaceId) ?? 0
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private touch(surfaceIds: Iterable<string> = []): void {
    this.currentVersion += 1
    for (const id of surfaceIds) {
      this.surfaceVersions.set(id, (this.surfaceVersions.get(id) ?? 0) + 1)
    }
    for (const listener of this.listeners) listener()
  }

  /**
   * Reports whether creating a new surface would exceed the live surface cap.
   * 判断创建新 surface 是否会超过存活上限。
   */
  private exceedsSurfaceLimit(surfaceId: string): boolean {
    return !this.surfacesMap.has(surfaceId) && this.surfacesMap.size >= A2UI_LIMITS.surfaces
  }

  private ensureSurface(surfaceId: string, catalogId = 'basic', theme: UnknownRecord = {}): A2uiSurface {
    const existing = this.surfacesMap.get(surfaceId)
    if (existing) return existing
    const surface: A2uiSurface = {
      id: surfaceId,
      catalogId,
      rootId: 'root',
      components: new Map(),
      data: {},
      theme,
      rendering: false,
      createdAt: Date.now(),
    }
    this.surfacesMap.set(surfaceId, surface)
    this.surfaceVersions.set(surfaceId, 1)
    return surface
  }

  process(message: unknown): A2uiProcessResult {
    if (Array.isArray(message)) return this.processMany(message)
    if (isRecord(message) && Array.isArray(message.messages)) {
      return this.processMany(message.messages)
    }
    return this.processMany([message])
  }

  processMany(messages: unknown[]): A2uiProcessResult {
    const changed = new Set<string>()
    const deleted = new Set<string>()
    const errors: string[] = []
    const warnings = new Set<string>()
    if (messages.length > A2UI_LIMITS.messages) {
      errors.push('too_many_a2ui_messages')
    }
    for (const message of messages.slice(0, A2UI_LIMITS.messages)) {
      if (!isRecord(message)) {
        errors.push('A2UI message must be an object. | A2UI 消息必须是对象。')
        continue
      }
      try {
        const change = this.applyMessage(message, warnings)
        if (change.surfaceId && change.changed) changed.add(change.surfaceId)
        if (change.surfaceId && change.deleted) deleted.add(change.surfaceId)
        if (change.error) errors.push(change.error)
      } catch (error) {
        errors.push(error instanceof Error ? error.message : String(error))
      }
    }
    for (const warning of warnings) this.recordWarning(warning)
    if (changed.size > 0 || deleted.size > 0) {
      // Touch only live surfaces; deleted ids must not be re-inserted into the version map.
      // 仅更新存活 surface；已删除 id 不得被重新写入版本表。
      this.touch([...changed])
      for (const surfaceId of deleted) this.surfaceVersions.delete(surfaceId)
    }
    return {
      changed: [...changed],
      deleted: [...deleted],
      errors,
      warnings: [...warnings],
      version: this.currentVersion,
    }
  }

  private applyMessage(
    message: UnknownRecord,
    warnings: Set<string>,
  ): {
    surfaceId?: string
    changed?: boolean
    deleted?: boolean
    error?: string
  } {
    // v1.0 / v0.9
    if (isRecord(message.createSurface)) {
      const payload = message.createSurface
      const surfaceId = boundedSurfaceId(payload.surfaceId)
      if (!surfaceId) return { error: 'createSurface requires surfaceId. | createSurface 缺少 surfaceId。' }
      if (this.exceedsSurfaceLimit(surfaceId)) {
        return { surfaceId, error: 'too_many_a2ui_surfaces' }
      }
      let error: string | undefined
      let catalogId = asString(payload.catalogId) || 'basic'
      if (catalogId.length > A2UI_LIMITS.idLength) {
        catalogId = 'basic'
        error = 'a2ui_id_too_long'
      }
      let theme: UnknownRecord = isRecord(payload.theme) ? payload.theme : {}
      if (!withinA2uiLimits(theme)) {
        theme = {}
        error = [error, 'a2ui_theme_too_large'].filter(Boolean).join('; ')
      }
      const surface = this.ensureSurface(surfaceId, catalogId, theme)
      if (Array.isArray(payload.components)) {
        const componentErrors = addA2uiComponents(surface, payload.components, warnings)
        if (componentErrors.length > 0) {
          error = [error, ...componentErrors].filter(Boolean).join('; ')
        }
      }
      if (payload.dataModel !== undefined) {
        if (withinA2uiLimits(payload.dataModel)) surface.data = payload.dataModel
        else error = [error, 'a2ui_data_too_large'].filter(Boolean).join('; ')
      }
      surface.rendering = true
      this.inferRoot(surface)
      return { surfaceId, changed: true, error }
    }
    if (isRecord(message.updateComponents)) {
      const payload = message.updateComponents
      const surfaceId = boundedSurfaceId(payload.surfaceId)
      if (!surfaceId) return { error: 'updateComponents requires surfaceId. | updateComponents 缺少 surfaceId。' }
      if (this.exceedsSurfaceLimit(surfaceId)) {
        return { surfaceId, error: 'too_many_a2ui_surfaces' }
      }
      const surface = this.ensureSurface(surfaceId)
      if (!Array.isArray(payload.components)) {
        return { error: 'updateComponents requires a components array. | updateComponents 缺少 components 数组。' }
      }
      const componentErrors = addA2uiComponents(surface, payload.components, warnings)
      this.inferRoot(surface)
      return {
        surfaceId,
        changed: true,
        error: componentErrors.length > 0 ? componentErrors.join('; ') : undefined,
      }
    }
    if (isRecord(message.updateDataModel)) {
      const payload = message.updateDataModel
      const surfaceId = boundedSurfaceId(payload.surfaceId)
      if (!surfaceId) return { error: 'updateDataModel requires surfaceId. | updateDataModel 缺少 surfaceId。' }
      if (this.exceedsSurfaceLimit(surfaceId)) {
        return { surfaceId, error: 'too_many_a2ui_surfaces' }
      }
      const surface = this.ensureSurface(surfaceId)
      if ('value' in payload && payload.value !== undefined) {
        if (!withinA2uiLimits(payload.value)) {
          return { surfaceId, changed: false, error: 'a2ui_data_too_large' }
        }
        const path = asString(payload.path) || '/'
        // Unsafe paths are rejected explicitly instead of silently polluting prototypes.
        // 不安全路径显式拒绝，而不是静默污染原型链。
        if (hasUnsafePathSegment(path)) {
          return { surfaceId, changed: false, error: UNSAFE_PATH_ERROR }
        }
        surface.data = setA2uiPath(surface.data, path, payload.value)
      }
      return { surfaceId, changed: true }
    }
    if (isRecord(message.deleteSurface)) {
      const surfaceId = boundedSurfaceId(message.deleteSurface.surfaceId)
      if (!surfaceId) return { error: 'deleteSurface requires surfaceId. | deleteSurface 缺少 surfaceId。' }
      this.surfacesMap.delete(surfaceId)
      this.surfaceVersions.delete(surfaceId)
      return { surfaceId, deleted: true }
    }

    // v0.8 beginRendering / surfaceUpdate / dataModelUpdate
    if (isRecord(message.beginRendering)) {
      const payload = message.beginRendering
      const surfaceId = boundedSurfaceId(payload.surfaceId)
      if (!surfaceId) return { error: 'beginRendering requires surfaceId. | beginRendering 缺少 surfaceId。' }
      if (this.exceedsSurfaceLimit(surfaceId)) {
        return { surfaceId, error: 'too_many_a2ui_surfaces' }
      }
      const surface = this.ensureSurface(surfaceId)
      if (typeof payload.root === 'string') {
        surface.rootId = payload.root.slice(0, A2UI_LIMITS.idLength)
      }
      surface.rendering = true
      return { surfaceId, changed: true }
    }
    if (isRecord(message.surfaceUpdate)) {
      const payload = message.surfaceUpdate
      const surfaceId = boundedSurfaceId(payload.surfaceId)
      if (!surfaceId) return { error: 'surfaceUpdate requires surfaceId. | surfaceUpdate 缺少 surfaceId。' }
      if (this.exceedsSurfaceLimit(surfaceId)) {
        return { surfaceId, error: 'too_many_a2ui_surfaces' }
      }
      const surface = this.ensureSurface(surfaceId)
      let error: string | undefined
      if (Array.isArray(payload.components)) {
        const componentErrors = addA2uiComponents(surface, payload.components, warnings)
        if (componentErrors.length > 0) error = componentErrors.join('; ')
      }
      this.inferRoot(surface)
      return { surfaceId, changed: true, error }
    }
    if (isRecord(message.dataModelUpdate)) {
      const payload = message.dataModelUpdate
      const surfaceId = boundedSurfaceId(payload.surfaceId)
      if (!surfaceId) return { error: 'dataModelUpdate requires surfaceId. | dataModelUpdate 缺少 surfaceId。' }
      if (this.exceedsSurfaceLimit(surfaceId)) {
        return { surfaceId, error: 'too_many_a2ui_surfaces' }
      }
      const surface = this.ensureSurface(surfaceId)
      const contents = Array.isArray(payload.contents)
        ? payload.contents.slice(0, A2UI_LIMITS.arrayItems)
        : payload.contents
      const contentsErrors: string[] = []
      const applied = applyDataContents(surface.data, contents, contentsErrors)
      surface.data = applied.data
      return {
        surfaceId,
        changed: applied.changed,
        error: contentsErrors.length > 0 ? contentsErrors.join('; ') : undefined,
      }
    }

    // Some transports wrap a message in { message: {...} } or { data: {...} }. | 某些传输会包裹消息。
    if (isRecord(message.message)) return this.applyMessage(message.message, warnings)
    if (isRecord(message.data) && 'version' in message.data) return this.applyMessage(message.data, warnings)
    return { error: 'Unsupported A2UI message. | 不支持的 A2UI 消息。' }
  }

  private inferRoot(surface: A2uiSurface): void {
    if (surface.components.has('root')) {
      surface.rootId = 'root'
      return
    }
    if (surface.components.has(surface.rootId)) return
    const referenced = new Set<string>()
    for (const component of surface.components.values()) {
      for (const child of this.collectStaticChildIds(component.props)) referenced.add(child)
      for (const tab of this.tabsOf(component)) {
        const child = this.childIdOf(tab.child)
        if (child) referenced.add(child)
      }
      for (const key of ['child', 'trigger', 'content']) {
        const child = this.childIdOf(component.props[key])
        if (child) referenced.add(child)
      }
    }
    const root = [...surface.components.keys()].find((id) => !referenced.has(id))
    if (root) surface.rootId = root
  }

  private collectStaticChildIds(props: UnknownRecord): string[] {
    const out: string[] = []
    const children = props.children
    if (typeof children === 'string') out.push(children)
    if (Array.isArray(children)) {
      for (const item of children.slice(0, A2UI_LIMITS.templateItems)) {
        const id = this.childIdOf(item)
        if (id) out.push(id)
      }
    } else if (isRecord(children)) {
      const explicit = children.explicitList ?? children.list
      if (Array.isArray(explicit)) {
        for (const item of explicit.slice(0, A2UI_LIMITS.templateItems)) {
          const id = this.childIdOf(item)
          if (id) out.push(id)
        }
      } else {
        // `{ componentId, path }` templates still reference the item component.
        // `{ componentId, path }` 模板仍然引用条目组件。
        const id = this.childIdOf(children)
        if (id) out.push(id)
      }
    }
    return out
  }

  private childIdOf(value: unknown): string | null {
    if (typeof value === 'string') return value
    if (isRecord(value) && typeof value.id === 'string') return value.id
    if (isRecord(value) && typeof value.componentId === 'string') return value.componentId
    return null
  }

  private tabsOf(component: A2uiComponent): UnknownRecord[] {
    return Array.isArray(component.props.tabs)
      ? component.props.tabs.filter((item): item is UnknownRecord => isRecord(item))
      : []
  }

  /**
   * Resolves child references, expanding `{componentId, path}` templates into scoped keys.
   * 解析子项引用，将 `{componentId, path}` 模板展开为带作用域的键。
   */
  childRefs(surface: A2uiSurface, childList: unknown, scope = ''): A2uiChildRef[] {
    const out: A2uiChildRef[] = []
    const push = (value: unknown, itemScope = scope, suffix = ''): void => {
      // Bound total breadth per child list, including expanded template items.
      // 限制每次子列表的总宽度，包括展开后的模板条目。
      if (out.length >= A2UI_LIMITS.templateItems) return
      if (typeof value === 'string' && value) {
        out.push({ id: value, key: `${value}${suffix}`, scope: itemScope })
        return
      }
      if (isRecord(value)) {
        if (typeof value.id === 'string') {
          out.push({ id: value.id, key: `${value.id}${suffix}`, scope: itemScope })
          return
        }
        if (typeof value.componentId === 'string') {
          const path = typeof value.path === 'string' ? value.path : ''
          const list = resolveA2uiValue({ '@path': path }, surface.data, scope)
          if (Array.isArray(list)) {
            const remaining = A2UI_LIMITS.templateItems - out.length
            list.slice(0, remaining).forEach((_, index) => {
              const itemScope = joinA2uiPath(scope, `${path}/${index}`)
              out.push({
                id: value.componentId as string,
                key: `${value.componentId as string}#${itemScope}`,
                scope: itemScope,
              })
            })
          }
        }
      }
    }
    if (typeof childList === 'string') push(childList)
    else if (Array.isArray(childList)) {
      childList.slice(0, A2UI_LIMITS.templateItems).forEach((item) => push(item))
    } else if (isRecord(childList)) {
      const explicit = childList.explicitList ?? childList.list
      if (Array.isArray(explicit)) {
        explicit.slice(0, A2UI_LIMITS.templateItems).forEach((item) => push(item))
      } else push(childList)
    }
    return out
  }

  singleChildRef(surface: A2uiSurface, child: unknown, scope = ''): A2uiChildRef | null {
    const refs = this.childRefs(surface, child, scope)
    return refs[0] ?? null
  }

  setData(surfaceId: string, path: string, value: unknown): void {
    const surface = this.surfacesMap.get(surfaceId)
    if (!surface) return
    surface.data = setA2uiPath(surface.data, path, value)
    this.touch([surfaceId])
  }

  getData(surfaceId: string, path: string, scope = ''): unknown {
    const surface = this.surfacesMap.get(surfaceId)
    return surface ? resolveA2uiPath(surface.data, path, scope) : undefined
  }

  buildAction(
    surfaceId: string,
    sourceComponentId: string,
    rawAction: unknown,
    scope = '',
  ): A2uiActionMessage | A2uiFunctionCallMessage | null {
    const { action, warning } = resolveAction(rawAction)
    if (warning) this.recordWarning(warning)
    const surface = this.surfacesMap.get(surfaceId)
    if (!surface || !action) return null
    const warn: A2uiWarningSink = (code) => this.recordWarning(code)
    const context: UnknownRecord = {}
    for (const [key, value] of Object.entries(action.context)) {
      context[key] = resolveA2uiValue(value, surface.data, scope, 0, warn)
    }
    const base = {
      version: '1.0' as const,
      action: {
        name: action.name,
        surfaceId,
        sourceComponentId,
        timestamp: new Date().toISOString(),
        context,
        ...(action.userMessage ? { userMessage: action.userMessage } : {}),
      },
    }
    if (action.functionCall) {
      // Arguments are DynamicValues; resolve them against the current model without
      // executing any function. The host receives the resolved args and decides what runs.
      // 参数是动态值；按当前数据模型解析，但不执行任何函数。宿主收到解析后的参数后自行决定。
      const functionCall: UnknownRecord = { ...action.functionCall }
      if ('args' in functionCall) {
        functionCall.args = resolveA2uiValue(functionCall.args, surface.data, scope, 0, warn)
      }
      return { ...base, functionCall }
    }
    return base
  }

  clear(): void {
    this.surfacesMap.clear()
    this.surfaceVersions.clear()
    this.warningList = []
    this.touch()
  }
}

export function createA2uiStore(): A2uiStore {
  return new A2uiStore()
}

/** Material-style A2UI icon names mapped to the bundled Lucide subset. */
export const A2UI_ICON_MAP: Record<string, string> = {
  accountCircle: 'circle-user-round',
  add: 'plus',
  arrowBack: 'arrow-left',
  arrowForward: 'arrow-right',
  attachFile: 'paperclip',
  calendarToday: 'calendar',
  call: 'phone',
  camera: 'camera',
  check: 'check',
  close: 'x',
  delete: 'trash',
  download: 'download',
  edit: 'pencil',
  event: 'calendar-days',
  error: 'circle-exclamation-point',
  fastForward: 'fast-forward',
  favorite: 'heart',
  favoriteOff: 'heart-off',
  folder: 'folder',
  help: 'circle-question-mark',
  home: 'house',
  info: 'info',
  locationOn: 'map-pin',
  lock: 'lock',
  lockOpen: 'lock-open',
  mail: 'mail',
  menu: 'menu',
  moreVert: 'ellipsis-vertical',
  moreHoriz: 'ellipsis',
  notificationsOff: 'bell-off',
  notifications: 'bell',
  pause: 'pause',
  payment: 'credit-card',
  person: 'user',
  phone: 'phone',
  photo: 'image',
  play: 'play',
  print: 'printer',
  refresh: 'refresh-cw',
  rewind: 'rewind',
  search: 'search',
  send: 'send',
  settings: 'settings',
  share: 'share-2',
  shoppingCart: 'shopping-cart',
  skipNext: 'skip-forward',
  skipPrevious: 'skip-back',
  star: 'star',
  starHalf: 'star-half',
  starOff: 'star-off',
  stop: 'square',
  upload: 'upload',
  visibility: 'eye',
  visibilityOff: 'eye-off',
  volumeDown: 'volume-1',
  volumeMute: 'volume-x',
  volumeOff: 'volume-off',
  volumeUp: 'volume-2',
  warning: 'triangle-exclamation-point',
}

export function mapA2uiIcon(name: unknown): string {
  if (typeof name !== 'string') return 'circle'
  return A2UI_ICON_MAP[name] ?? name
}