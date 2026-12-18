/*
 * Applies the stored theme before first paint to avoid a flash.
 * 在首次绘制前应用已存主题，避免闪烁。
 */
;(function () {
  try {
    var mode = localStorage.getItem('yd-uikit:theme') || 'system'
    var density = localStorage.getItem('yd-uikit:density') || 'comfortable'
    var dark = window.matchMedia('(prefers-color-scheme: dark)').matches
    var theme = mode === 'dark' || (mode === 'system' && dark) ? 'dark' : 'light'
    var root = document.documentElement
    root.dataset.theme = theme
    root.dataset.themeMode = mode
    root.dataset.density = density
    root.style.colorScheme = theme
  } catch (error) {
    // Theme is progressive; a blocked storage must not break the page. | 主题为渐进增强，存储受限不应阻断页面。
  }
})()