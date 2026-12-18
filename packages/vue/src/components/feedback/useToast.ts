/*
 * Global toast queue shared by the viewport and composable.
 * 由视口与组合式函数共享的全局轻提示队列。
 */
import { readonly, shallowRef } from 'vue'
import type { YdToastItem, YdTone } from '../../types'

export interface ToastOptions {
  title?: string
  message: string
  tone?: YdTone
  duration?: number
  dismissible?: boolean
  id?: string
}

const state = shallowRef<YdToastItem[]>([])
const timers = new Map<string, ReturnType<typeof setTimeout>>()
let sequence = 0

function nextId(): string {
  sequence += 1
  return `yd-toast-${Date.now().toString(36)}-${sequence}`
}

export function dismissToast(id: string): void {
  const timer = timers.get(id)
  if (timer) clearTimeout(timer)
  timers.delete(id)
  state.value = state.value.filter((item) => item.id !== id)
}

export function clearToasts(): void {
  for (const timer of timers.values()) clearTimeout(timer)
  timers.clear()
  state.value = []
}

export function showToast(options: ToastOptions): string {
  const id = options.id ?? nextId()
  const item: YdToastItem = {
    id,
    title: options.title,
    message: options.message,
    tone: options.tone ?? 'info',
    duration: options.duration ?? 4000,
    dismissible: options.dismissible ?? true,
  }
  const existing = state.value.findIndex((toast) => toast.id === id)
  if (existing >= 0) {
    state.value = state.value.map((toast) => (toast.id === id ? item : toast))
  } else {
    state.value = [...state.value.slice(-4), item]
  }
  const previous = timers.get(id)
  if (previous) clearTimeout(previous)
  if ((item.duration ?? 0) > 0) {
    timers.set(
      id,
      setTimeout(() => dismissToast(id), item.duration),
    )
  }
  return id
}

/** Convenience helpers keep call sites terse. */
export function toastSuccess(message: string, title?: string): string {
  return showToast({ message, title, tone: 'success' })
}

export function toastError(message: string, title?: string): string {
  return showToast({ message, title, tone: 'danger', duration: 6000 })
}

export function toastWarning(message: string, title?: string): string {
  return showToast({ message, title, tone: 'warning', duration: 5000 })
}

export function toastInfo(message: string, title?: string): string {
  return showToast({ message, title, tone: 'info' })
}

/** Alias that reads naturally for global messages. | 更符合全局消息语义的别名。 */
export const useMessage = useToast

/** Imperative message API for non-setup call sites. | 供非 setup 调用点使用的命令式消息 API。 */
export const message = {
  show: showToast,
  success: toastSuccess,
  error: toastError,
  warning: toastWarning,
  info: toastInfo,
  close: dismissToast,
  clear: clearToasts,
}

export function useToast(): {
  toasts: Readonly<typeof state>
  show: typeof showToast
  dismiss: typeof dismissToast
  clear: typeof clearToasts
  success: typeof toastSuccess
  error: typeof toastError
  warning: typeof toastWarning
  info: typeof toastInfo
} {
  return {
    toasts: readonly(state) as Readonly<typeof state>,
    show: showToast,
    dismiss: dismissToast,
    clear: clearToasts,
    success: toastSuccess,
    error: toastError,
    warning: toastWarning,
    info: toastInfo,
  }
}