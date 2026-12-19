/*
 * Vue binding for the headless log stream controller.
 * 无头日志流控制器的 Vue 绑定。
 */
import {
  createLogStream,
  type LogStreamController,
  type LogStreamOptions,
  type YdLogEntry,
  type YdStreamStatus,
} from '@yd-uikit/headless'
import {
  onBeforeUnmount,
  ref,
  shallowRef,
  toValue,
  watch,
  type MaybeRefOrGetter,
  type Ref,
  type ShallowRef,
} from 'vue'

export interface UseLogStreamReturn {
  entries: ShallowRef<YdLogEntry[]>
  /** Monotonic receive counter; keeps growing after the entry window caps. | 单调接收计数；条目窗口封顶后仍持续增长。 */
  receivedCount: Ref<number>
  status: Ref<YdStreamStatus>
  error: Ref<string>
  controller: ShallowRef<LogStreamController | null>
  connect: () => void
  disconnect: () => void
  reconnect: () => void
  clear: () => void
  send: (data: string | ArrayBuffer | Blob) => void
  append: (entry: YdLogEntry | YdLogEntry[]) => void
}

export function useYdLogStream(
  options: MaybeRefOrGetter<LogStreamOptions | null | undefined>,
): UseLogStreamReturn {
  // The array is replaced wholesale on every flush, so shallow reactivity avoids proxying each entry.
  // 每次刷新都会整体替换数组，浅层响应式可避免为每条日志创建代理。
  const entries = shallowRef<YdLogEntry[]>([])
  const receivedCount = ref(0)
  const status = ref<YdStreamStatus>('idle')
  const error = ref('')
  const controller = shallowRef<LogStreamController | null>(null)
  let disposers: Array<() => void> = []
  let pending: YdLogEntry[] = []
  let flushFrame: number | null = null
  let maxEntries = 10_000

  function cancelFlush(): void {
    if (flushFrame === null) return
    if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(flushFrame)
    else clearTimeout(flushFrame)
    flushFrame = null
  }

  function flushEntries(): void {
    flushFrame = null
    if (pending.length === 0) return
    const batch = pending
    pending = []
    // Concatenate only the retained window so a large burst does not copy discarded entries twice.
    // 只拼接保留窗口，避免大突发时对将被丢弃的条目重复复制。
    const retained = batch.length > maxEntries ? batch.slice(batch.length - maxEntries) : batch
    const next = entries.value.length === 0 ? retained : entries.value.concat(retained)
    entries.value = next.length > maxEntries ? next.slice(next.length - maxEntries) : next
  }

  function enqueue(list: YdLogEntry[]): void {
    for (const entry of list) pending.push(entry)
    // Count on arrival, not on flush: entries stay capped while this remains monotonic.
    // 到达即计数：条目数组会封顶，而该计数保持单调递增。
    receivedCount.value += list.length
    if (flushFrame !== null) return
    flushFrame =
      typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame(flushEntries)
        : (setTimeout(flushEntries, 16) as unknown as number)
  }

  function teardown(): void {
    cancelFlush()
    pending = []
    for (const dispose of disposers) dispose()
    disposers = []
    controller.value?.destroy()
    controller.value = null
  }

  function setup(next: LogStreamOptions | null | undefined): void {
    teardown()
    entries.value = []
    receivedCount.value = 0
    status.value = 'idle'
    error.value = ''
    if (!next?.url) return
    // Never open a network stream during SSR; hydration connects on the client.
    // SSR 期间不得发起网络流；客户端 hydration 后再连接。
    const canConnect = typeof window !== 'undefined'
    const instance = createLogStream({
      ...next,
      autoConnect: canConnect && (next.autoConnect ?? true),
    })
    controller.value = instance
    maxEntries = next.maxEntries ?? 10_000
    disposers.push(
      instance.on('entry', (entry) => {
        enqueue([entry])
      }),
      instance.on('status', (nextStatus) => {
        status.value = nextStatus
        // A successful reconnect clears the previous error banner.
        // 重连成功后清除上一次错误横幅。
        if (nextStatus === 'open') error.value = ''
      }),
      instance.on('error', (message) => {
        error.value = message
      }),
      instance.on('clear', () => {
        cancelFlush()
        pending = []
        entries.value = []
        receivedCount.value = 0
      }),
    )
    status.value = instance.status
  }

  // Rebuild for every transport-affecting option. `parse` is compared by reference:
  // pass a stable callback, otherwise each parent render tears down and reconnects the stream.
  // 所有影响传输的配置都会触发重建。`parse` 按引用比较：请传入稳定回调，
  // 否则父组件每次渲染都会销毁并重连数据流。
  watch(
    () => {
      const current = toValue(options)
      return [
        current?.url,
        current?.transport,
        current?.eventName,
        JSON.stringify(current?.headers ?? {}),
        JSON.stringify(current?.protocols ?? ''),
        current?.withCredentials,
        current?.maxEntries,
        current?.autoConnect,
        current?.reconnect,
        current?.maxRetries,
        current?.baseDelayMs,
        current?.maxDelayMs,
        current?.connectTimeoutMs,
        current?.parse,
      ] as const
    },
    () => setup(toValue(options)),
    { immediate: true },
  )

  onBeforeUnmount(teardown)

  return {
    entries,
    receivedCount,
    status,
    error,
    controller,
    connect: () => controller.value?.connect(),
    disconnect: () => controller.value?.disconnect(),
    reconnect: () => controller.value?.reconnect(),
    clear: () => {
      controller.value?.clear()
      cancelFlush()
      pending = []
      entries.value = []
      receivedCount.value = 0
    },
    send: (data) => controller.value?.send(data),
    append: (entry) => {
      const list = Array.isArray(entry) ? entry : [entry]
      if (controller.value) {
        controller.value.append(entry)
        return
      }
      enqueue(list)
    },
  }
}