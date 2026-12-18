/*
 * Global toast queue shared by the viewport and composable.
 * 由视口与组合式函数共享的全局轻提示队列。
 */
import { readonly, shallowRef } from 'vue'
import type { YdToastAction, YdToastItem, YdTone } from '../../types'

export interface ToastOptions {
  title?: string
  message: string
  tone?: YdTone
  duration?: number
  dismissible?: boolean
  action?: YdToastAction
  id?: string
}

const state = shallowRef<YdToastItem[]>([])
const timers = new Map<string, ReturnType<typeof setTimeout>>()
const deadlines = new Map<string, number>()
const remaining = new Map<string, number>()
let sequence = 0

function nextId(): string {
  sequence += 1
  return `yd-toast-${Date.now().toString(36)}-${sequence}`
}

export function dismissToast(id: string): void {
  const timer = timers.get(id)
  if (timer) clearTimeout(timer)
  timers.delete(id)
  deadlines.delete(id)
  remaining.delete(id)
  state.value = state.value.filter((item) => item.id !== id)
}

export function clearToasts(): void {
  for (const timer of timers.values()) clearTimeout(timer)
  timers.clear()
  deadlines.clear()
  remaining.clear()
  state.value = []
}

/**
 * Pauses an auto-dismiss timer and remembers the remaining time.
 * 暂停自动关闭计时并记录剩余时间。
 */
export function pauseToast(id: string): void {
  const timer = timers.get(id)
  if (!timer) return
  clearTimeout(timer)
  timers.delete(id)
  const deadline = deadlines.get(id)
  deadlines.delete(id)
  if (deadline !== undefined) remaining.set(id, Math.max(0, deadline - Date.now()))
}

/**
 * Resumes the remaining auto-dismiss time after a pause.
 * 在暂停后恢复剩余的自动关闭时间。
 */
export function resumeToast(id: string): void {
  if (timers.has(id)) return
  if (!state.value.some((item) => item.id === id)) {
    remaining.delete(id)
    return
  }
  const left = remaining.get(id)
  if (left === undefined) return
  remaining.delete(id)
  if (left <= 0) {
    dismissToast(id)
    return
  }
  deadlines.set(id, Date.now() + left)
  timers.set(
    id,
    setTimeout(() => dismissToast(id), left),
  )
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
    action: options.action,
  }
  const existing = state.value.findIndex((toast) => toast.id === id)
  if (existing >= 0) {
    state.value = state.value.map((toast) => (toast.id === id ? item : toast))
  } else {
    state.value = [...state.value.slice(-4), item]
  }
  const previous = timers.get(id)
  if (previous) clearTimeout(previous)
  timers.delete(id)
  deadlines.delete(id)
  remaining.delete(id)
  if ((item.duration ?? 0) > 0) {
    deadlines.set(id, Date.now() + (item.duration ?? 0))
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
  pause: typeof pauseToast
  resume: typeof resumeToast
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
    pause: pauseToast,
    resume: resumeToast,
    success: toastSuccess,
    error: toastError,
    warning: toastWarning,
    info: toastInfo,
  }
}