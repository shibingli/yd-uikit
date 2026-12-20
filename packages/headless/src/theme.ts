/*
 * Theme and density controller shared by Vue and React. Applies resolved state to
 * <html data-theme> / <html data-density> and persists only user preference, never tokens.
 * Ordering: themeInitScript() applies the persisted theme before first paint; the controller keeps
 * deterministic defaults for SSR/first render and adopts storage in hydrate() after mount.
 * Vue 与 React 共享的主题与密度控制器。将解析后的状态写入 <html data-theme> / <html data-density>，
 * 只持久化用户偏好，不持久化 Token。
 * 顺序：themeInitScript() 在首屏绘制前应用已存主题；控制器在 SSR/首帧保持确定默认值，
 * 挂载后由 hydrate() 采纳存储值。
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
  private readonly storageKey: string
  private readonly densityStorageKey: string
  private readonly listeners = new Set<Listener>()
  private media: MediaQueryList | null = null
  private systemListener: ((event: MediaQueryListEvent) => void) | null = null
  private storageListener: ((event: StorageEvent) => void) | null = null
  private storageAttached = false
  private mediaAttached = false

  constructor(options: ThemeControllerOptions = {}) {
    this.options = options
    this.storageKey = options.storageKey ?? 'yd-uikit:theme'
    this.densityStorageKey = options.densityStorageKey ?? 'yd-uikit:density'
    // Constructors stay deterministic for SSR: explicit options or documented defaults only.
    // 构造函数为 SSR 保持确定性：仅使用显式选项或文档约定的默认值。
    this.currentMode = options.mode ?? (options.detect === false ? 'light' : 'system')
    this.currentDensity = options.density ?? 'comfortable'
    if (typeof window !== 'undefined') {
      this.storageListener = (event) => {
        if (event.key === this.storageKey && isThemeMode(event.newValue)) {
          this.currentMode = event.newValue
          this.apply()
          this.emit()
        }
        if (
          event.key === this.densityStorageKey &&
          (event.newValue === 'compact' || event.newValue === 'comfortable')
        ) {
          this.currentDensity = event.newValue
          this.apply()
          this.emit()
        }
      }
    }
    this.attachStorage()
  }

  /**
   * Applies persisted preferences and starts observing system changes after mount. Constructors
   * keep deterministic defaults so SSR markup matches the first client render; providers call this
   * from effects, and explicit `mode` / `density` always win over storage.
   * 挂载后应用持久化偏好并开始监听系统变化。构造函数保持确定默认值，使 SSR 标记与客户端首帧一致；
   * Provider 在副作用中调用；显式 `mode` / `density` 始终优先于存储。
   */
  hydrate(): void {
    this.attachStorage()
    this.attachMedia()
    let changed = false
    if (this.options.persist !== false) {
      if (this.options.mode === undefined) {
        const stored = readStorage(this.storageKey)
        if (isThemeMode(stored) && stored !== this.currentMode) {
          this.currentMode = stored
          changed = true
        }
      }
      if (this.options.density === undefined) {
        const stored = readStorage(this.densityStorageKey)
        if (
          (stored === 'compact' || stored === 'comfortable') &&
          stored !== this.currentDensity
        ) {
          this.currentDensity = stored
          changed = true
        }
      }
    }
    this.apply()
    // System mode resolves only after matchMedia is attached, so always notify in that case.
    // system 模式只有在挂载 matchMedia 后才能解析，因此这种情况始终通知订阅者。
    if (changed || this.currentMode === 'system') this.emit()
  }

  private attachStorage(): void {
    if (this.storageAttached || !this.storageListener || typeof window === 'undefined') return
    window.addEventListener('storage', this.storageListener)
    this.storageAttached = true
  }

  private attachMedia(): void {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    if (!this.media) {
      this.media = window.matchMedia('(prefers-color-scheme: dark)')
    }
    if (!this.systemListener) {
      this.systemListener = () => {
        if (this.currentMode === 'system') {
          this.apply()
          this.emit()
        }
      }
    }
    if (!this.mediaAttached) {
      this.media.addEventListener?.('change', this.systemListener)
      this.mediaAttached = true
    }
  }

  /**
   * Re-attaches listeners after a destroy. React StrictMode unmounts and remounts effects,
   * so providers revive the controller instead of recreating it.
   * 在 destroy 后重新挂载监听。React StrictMode 会卸载并重新挂载副作用，因此由 Provider 复活控制器。
   */
  revive(): void {
    this.attachStorage()
    this.attachMedia()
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
      writeStorage(this.storageKey, mode)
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
      writeStorage(this.densityStorageKey, density)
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
    if (this.mediaAttached && this.media && this.systemListener) {
      this.media.removeEventListener?.('change', this.systemListener)
    }
    this.mediaAttached = false
    if (this.storageAttached && typeof window !== 'undefined' && this.storageListener) {
      window.removeEventListener('storage', this.storageListener)
    }
    this.storageAttached = false
    this.listeners.clear()
  }
}

/** Shared controller for standalone components; providers may supply another instance. */
export const ydTheme = new ThemeController({ detect: true })

/**
 * Creates a controller with deterministic SSR defaults. Call `hydrate()` after mount to adopt
 * persisted preferences and start observing the system color scheme.
 * 创建具有确定性 SSR 默认值的控制器。挂载后调用 `hydrate()` 采纳持久化偏好并开始监听系统配色。
 */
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