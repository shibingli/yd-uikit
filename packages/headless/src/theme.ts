/*
 * Theme and density controller shared by Vue and React. Applies resolved state to
 * <html data-theme> / <html data-density> and persists only user preference, never tokens.
 * Vue 与 React 共享的主题与密度控制器。将解析后的状态写入 <html data-theme> / <html data-density>，
 * 只持久化用户偏好，不持久化 Token。
 */

export type YdThemeMode = 'system' | 'light' | 'dark'
export type YdResolvedTheme = 'light' | 'dark'
export type YdDensity = 'comfortable' | 'compact'

export interface ThemeControllerOptions {
  mode?: YdThemeMode
  density?: YdDensity
  storageKey?: string
  densityStorageKey?: string
  persist?: boolean
  detect?: boolean
  applyToDocument?: boolean
}

export interface ThemeSnapshot {
  mode: YdThemeMode
  resolved: YdResolvedTheme
  density: YdDensity
}

type Listener = (snapshot: ThemeSnapshot) => void

const THEME_MODES: readonly YdThemeMode[] = ['system', 'light', 'dark']

function readStorage(key: string): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeStorage(key: string, value: string): void {
  try {
    localStorage?.setItem(key, value)
  } catch {
    // Persistence is best-effort. | 持久化是尽力而为的。
  }
}

function isThemeMode(value: unknown): value is YdThemeMode {
  return typeof value === 'string' && THEME_MODES.includes(value as YdThemeMode)
}

export class ThemeController {
  private currentMode: YdThemeMode
  private currentDensity: YdDensity
  private readonly options: ThemeControllerOptions
  private readonly listeners = new Set<Listener>()
  private readonly media: MediaQueryList | null
  private systemListener: ((event: MediaQueryListEvent) => void) | null = null
  private storageListener: ((event: StorageEvent) => void) | null = null
  private attached = false

  constructor(options: ThemeControllerOptions = {}) {
    this.options = options
    const storageKey = options.storageKey ?? 'yd-uikit:theme'
    const densityKey = options.densityStorageKey ?? 'yd-uikit:density'
    const storedMode = options.persist === false ? null : readStorage(storageKey)
    const storedDensity = options.persist === false ? null : readStorage(densityKey)
    this.currentMode =
      options.mode ??
      (isThemeMode(storedMode) ? storedMode : options.detect === false ? 'light' : 'system')
    this.currentDensity =
      options.density ??
      (storedDensity === 'compact' || storedDensity === 'comfortable'
        ? storedDensity
        : 'comfortable')
    this.media =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: dark)')
        : null
    if (this.media) {
      this.systemListener = () => {
        if (this.currentMode === 'system') {
          this.apply()
          this.emit()
        }
      }
    }
    if (typeof window !== 'undefined') {
      this.storageListener = (event) => {
        if (event.key === storageKey && isThemeMode(event.newValue)) {
          this.currentMode = event.newValue
          this.apply()
          this.emit()
        }
        if (
          event.key === densityKey &&
          (event.newValue === 'compact' || event.newValue === 'comfortable')
        ) {
          this.currentDensity = event.newValue
          this.apply()
          this.emit()
        }
      }
    }
    this.attach()
    if (options.applyToDocument !== false) this.apply()
  }

  private attach(): void {
    if (this.attached) return
    if (this.media && this.systemListener) {
      this.media.addEventListener?.('change', this.systemListener)
    }
    if (typeof window !== 'undefined' && this.storageListener) {
      window.addEventListener('storage', this.storageListener)
    }
    this.attached = true
  }

  /**
   * Re-attaches listeners after a destroy. React StrictMode unmounts and remounts effects,
   * so providers revive the controller instead of recreating it.
   * 在 destroy 后重新挂载监听。React StrictMode 会卸载并重新挂载副作用，因此由 Provider 复活控制器。
   */
  revive(): void {
    this.attach()
  }

  get mode(): YdThemeMode {
    return this.currentMode
  }

  get resolved(): YdResolvedTheme {
    if (this.currentMode === 'system') {
      return this.media?.matches ? 'dark' : 'light'
    }
    return this.currentMode
  }

  get density(): YdDensity {
    return this.currentDensity
  }

  get snapshot(): ThemeSnapshot {
    return { mode: this.currentMode, resolved: this.resolved, density: this.currentDensity }
  }

  setMode(mode: YdThemeMode): void {
    if (!isThemeMode(mode) || mode === this.currentMode) return
    this.currentMode = mode
    if (this.options.persist !== false) {
      writeStorage(this.options.storageKey ?? 'yd-uikit:theme', mode)
    }
    this.apply()
    this.emit()
  }

  /** Switches between explicit light and dark; system resolves to the opposite. */
  toggle(): YdThemeMode {
    const next: YdThemeMode = this.resolved === 'dark' ? 'light' : 'dark'
    this.setMode(next)
    return next
  }

  cycle(): YdThemeMode {
    const index = THEME_MODES.indexOf(this.currentMode)
    const next = THEME_MODES[(index + 1) % THEME_MODES.length]
    this.setMode(next)
    return this.currentMode
  }

  setDensity(density: YdDensity): void {
    if (density !== 'compact' && density !== 'comfortable') return
    if (density === this.currentDensity) return
    this.currentDensity = density
    if (this.options.persist !== false) {
      writeStorage(this.options.densityStorageKey ?? 'yd-uikit:density', density)
    }
    this.apply()
    this.emit()
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private apply(): void {
    if (this.options.applyToDocument === false || typeof document === 'undefined') return
    const root = document.documentElement
    root.dataset.theme = this.resolved
    root.dataset.themeMode = this.currentMode
    root.dataset.density = this.currentDensity
    root.style.colorScheme = this.resolved
  }

  private emit(): void {
    const snapshot = this.snapshot
    for (const listener of this.listeners) listener(snapshot)
  }

  destroy(): void {
    if (!this.attached) return
    if (this.media && this.systemListener) {
      this.media.removeEventListener?.('change', this.systemListener)
    }
    if (typeof window !== 'undefined' && this.storageListener) {
      window.removeEventListener('storage', this.storageListener)
    }
    this.attached = false
    this.listeners.clear()
  }
}

/** Shared controller for standalone components; providers may supply another instance. */
export const ydTheme = new ThemeController({ detect: true })

export function createThemeController(options: ThemeControllerOptions = {}): ThemeController {
  return new ThemeController(options)
}

/**
 * Inline script for index.html that applies the stored theme before first paint.
 * 用于 index.html 的内联脚本，在首次绘制前应用已存主题，避免闪烁。
 */
export function themeInitScript(options: { storageKey?: string } = {}): string {
  const key = JSON.stringify(options.storageKey ?? 'yd-uikit:theme')
  return `(function(){try{var m=localStorage.getItem(${key})||'system';var d=window.matchMedia('(prefers-color-scheme: dark)').matches;var t=m==='dark'||(m==='system'&&d)?'dark':'light';var r=document.documentElement;r.dataset.theme=t;r.dataset.themeMode=m;r.style.colorScheme=t;}catch(e){}})();`
}