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
  entries: Ref<YdLogEntry[]>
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
  const entries = ref<YdLogEntry[]>([])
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
    if (pending.length > maxEntries) pending = pending.slice(pending.length - maxEntries)
    const next = entries.value.concat(pending)
    pending = []
    if (next.length > maxEntries) next.splice(0, next.length - maxEntries)
    entries.value = next
  }

  function enqueue(list: YdLogEntry[]): void {
    for (const entry of list) pending.push(entry)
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
    status.value = 'idle'
    error.value = ''
    if (!next?.url) return
    const instance = createLogStream({ ...next, autoConnect: next.autoConnect ?? true })
    controller.value = instance
    maxEntries = next.maxEntries ?? 10_000
    disposers.push(
      instance.on('entry', (entry) => {
        enqueue([entry])
      }),
      instance.on('status', (nextStatus) => {
        status.value = nextStatus
      }),
      instance.on('error', (message) => {
        error.value = message
      }),
      instance.on('clear', () => {
        cancelFlush()
        pending = []
        entries.value = []
      }),
    )
    status.value = instance.status
  }

  watch(
    () =>
      [
        toValue(options)?.url,
        toValue(options)?.transport,
        toValue(options)?.eventName,
        JSON.stringify(toValue(options)?.headers ?? {}),
        toValue(options)?.maxEntries,
      ] as const,
    () => setup(toValue(options)),
    { immediate: true },
  )

  onBeforeUnmount(teardown)

  return {
    entries,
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