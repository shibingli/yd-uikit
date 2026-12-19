/*
 * DOM helpers shared by overlays, menus and focus-managed surfaces.
 * 由浮层、菜单和焦点管理界面共享的 DOM 辅助函数。
 */

export const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  'object',
  'embed',
  'summary',
  'audio[controls]',
  'video[controls]',
  '[contenteditable]:not([contenteditable="false"])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

/** Returns keyboard-reachable elements in DOM order, filtering hidden nodes. */
export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const nodes = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
  return nodes.filter((node) => {
    if (node.hasAttribute('disabled') || node.getAttribute('aria-hidden') === 'true') return false
    if (node.closest('[inert]')) return false
    const style = window.getComputedStyle(node)
    return style.display !== 'none' && style.visibility !== 'hidden'
  })
}

/** True for inputs where global single-key shortcuts must not fire. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  return Boolean(target.closest('[contenteditable="true"]'))
}

export interface FocusTrapOptions {
  initialFocus?: HTMLElement | null
  returnFocus?: boolean
  onEscape?: () => void
}

const focusTrapStack: HTMLElement[] = []

/**
 * Lightweight Escape ownership layer shared by traps and floating panels.
 * 焦点陷阱与浮动面板共享的轻量 Escape 归属层。
 */
const escapeLayerStack: symbol[] = []

export interface OverlayEscapeGuard {
  /** True while no overlay opened after this layer is still active. | 仅当此后没有更新的浮层时返回 true。 */
  isTopmost: () => boolean
  release: () => void
}

/**
 * Registers one overlay layer so only the newest surface reacts to Escape.
 * 注册一个浮层，确保只有最新的界面响应 Escape。
 */
export function createOverlayEscapeGuard(): OverlayEscapeGuard {
  const token = Symbol('yd-overlay-escape-layer')
  escapeLayerStack.push(token)
  let released = false
  const release = (): void => {
    if (released) return
    released = true
    const index = escapeLayerStack.lastIndexOf(token)
    if (index >= 0) escapeLayerStack.splice(index, 1)
  }
  return {
    isTopmost: () => !released && escapeLayerStack.at(-1) === token,
    release,
  }
}

/**
 * Traps Tab focus inside a container and restores the previous target on release.
 * 将 Tab 焦点限制在容器内，并在释放时恢复之前的焦点目标。
 */
export function createFocusTrap(container: HTMLElement, options: FocusTrapOptions = {}): () => void {
  const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
  const initial = options.initialFocus ?? getFocusableElements(container)[0] ?? container
  const escapeGuard = createOverlayEscapeGuard()
  const onKeydown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      // Escape belongs to the newest overlay, including floating panels above this trap.
      // Escape 归属最新浮层，包括位于该陷阱之上的浮动面板。
      if (!escapeGuard.isTopmost()) return
      event.preventDefault()
      event.stopImmediatePropagation()
      options.onEscape?.()
      return
    }
    if (event.key !== 'Tab') return
    // Only the topmost focus trap may manage Tab; lower traps must stay inert.
    // 仅最上层焦点陷阱处理 Tab；下层陷阱保持惰性。
    if (focusTrapStack.at(-1) !== container) return
    const focusable = getFocusableElements(container)
    if (focusable.length === 0) {
      event.preventDefault()
      event.stopImmediatePropagation()
      container.focus()
      return
    }
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    const active = document.activeElement
    if (event.shiftKey && (active === first || !container.contains(active))) {
      event.preventDefault()
      event.stopImmediatePropagation()
      last.focus()
    } else if (!event.shiftKey && (active === last || !container.contains(active))) {
      event.preventDefault()
      event.stopImmediatePropagation()
      first.focus()
    }
  }
  focusTrapStack.push(container)
  document.addEventListener('keydown', onKeydown, true)
  const focusFrame = requestAnimationFrame(() => {
    if (document.contains(initial)) initial.focus({ preventScroll: true })
  })
  return () => {
    cancelAnimationFrame(focusFrame)
    document.removeEventListener('keydown', onKeydown, true)
    const index = focusTrapStack.lastIndexOf(container)
    if (index >= 0) focusTrapStack.splice(index, 1)
    escapeGuard.release()
    if (options.returnFocus !== false && previous && document.contains(previous)) {
      previous.focus({ preventScroll: true })
    }
  }
}

let scrollLockCount = 0
let previousOverflow = ''
let previousPaddingRight = ''

/** Reference-counted body scroll lock that compensates for scrollbar width. */
export function lockBodyScroll(): () => void {
  if (scrollLockCount === 0 && typeof document !== 'undefined') {
    const body = document.body
    previousOverflow = body.style.overflow
    previousPaddingRight = body.style.paddingRight
    const gap = window.innerWidth - document.documentElement.clientWidth
    body.style.overflow = 'hidden'
    if (gap > 0) body.style.paddingRight = `${gap}px`
  }
  scrollLockCount += 1
  let released = false
  return () => {
    if (released) return
    released = true
    scrollLockCount = Math.max(0, scrollLockCount - 1)
    if (scrollLockCount === 0 && typeof document !== 'undefined') {
      document.body.style.overflow = previousOverflow
      document.body.style.paddingRight = previousPaddingRight
    }
  }
}

/**
 * HTML ready for CSP-safe insertion plus extracted stylesheet text.
 * 可在 CSP 下安全插入的 HTML 与提取出的样式表文本。
 */
export interface PreparedInlineStyleHtml {
  html: string
  css: string
}

const DATA_STYLE_ATTRIBUTE = 'data-yd-style'
const INLINE_STYLE_SELECTOR = `[style],[${DATA_STYLE_ATTRIBUTE}]`
const RAW_TEXT_ELEMENTS = new Set([
  'script',
  'textarea',
  'title',
  'xmp',
  'iframe',
  'noembed',
  'noframes',
  'plaintext',
])

interface TagBoundary {
  end: number
  name: string
  closing: boolean
  declaration: boolean
}

function isAsciiLetter(char: string): boolean {
  return (char >= 'a' && char <= 'z') || (char >= 'A' && char <= 'Z')
}

function isHtmlSpace(char: string): boolean {
  return char === ' ' || char === '\t' || char === '\n' || char === '\r' || char === '\f'
}

/**
 * Finds the end of a tag, skipping `>` inside quoted attribute values.
 * 查找标签结束位置，跳过引号属性值内的 `>`。
 */
function findTagEnd(source: string, from: number): number {
  let quote = ''
  for (let cursor = from; cursor < source.length; cursor += 1) {
    const char = source[cursor]
    if (quote) {
      if (char === quote) quote = ''
    } else if (char === '"' || char === "'") {
      quote = char
    } else if (char === '>') {
      return cursor + 1
    }
  }
  return -1
}

function findTagBoundary(source: string, start: number): TagBoundary | null {
  if (source[start] !== '<') return null
  let cursor = start + 1
  const marker = source[cursor]
  if (marker === '!' || marker === '?') {
    const end = findTagEnd(source, cursor + 1)
    return end === -1 ? null : { end, name: '', closing: false, declaration: true }
  }
  const closing = marker === '/'
  if (closing) cursor += 1
  if (!isAsciiLetter(source[cursor] ?? '')) return null
  const nameStart = cursor
  while (
    cursor < source.length &&
    !isHtmlSpace(source[cursor]) &&
    source[cursor] !== '/' &&
    source[cursor] !== '>'
  ) {
    cursor += 1
  }
  const name = source.slice(nameStart, cursor)
  const end = findTagEnd(source, cursor)
  return end === -1 ? null : { end, name, closing, declaration: false }
}

/**
 * Renames `style` attributes to `data-yd-style` without touching values.
 * 将 `style` 属性重命名为 `data-yd-style`，不改动属性值。
 */
function renameStyleAttributes(tag: string): string {
  let cursor = 1
  while (
    cursor < tag.length &&
    !isHtmlSpace(tag[cursor]) &&
    tag[cursor] !== '/' &&
    tag[cursor] !== '>'
  ) {
    cursor += 1
  }

  let result = ''
  let copyFrom = 0
  while (cursor < tag.length) {
    while (cursor < tag.length && isHtmlSpace(tag[cursor])) cursor += 1
    if (cursor >= tag.length || tag[cursor] === '>') break
    if (tag[cursor] === '/') {
      cursor += 1
      continue
    }

    const nameStart = cursor
    while (
      cursor < tag.length &&
      !isHtmlSpace(tag[cursor]) &&
      tag[cursor] !== '=' &&
      tag[cursor] !== '/' &&
      tag[cursor] !== '>'
    ) {
      cursor += 1
    }
    const attributeName = tag.slice(nameStart, cursor)

    while (cursor < tag.length && isHtmlSpace(tag[cursor])) cursor += 1
    if (tag[cursor] === '=') {
      cursor += 1
      while (cursor < tag.length && isHtmlSpace(tag[cursor])) cursor += 1
      const quote = tag[cursor]
      if (quote === '"' || quote === "'") {
        cursor += 1
        while (cursor < tag.length && tag[cursor] !== quote) cursor += 1
        if (cursor < tag.length) cursor += 1
      } else {
        while (
          cursor < tag.length &&
          !isHtmlSpace(tag[cursor]) &&
          tag[cursor] !== '>'
        ) {
          cursor += 1
        }
      }
    }

    if (attributeName.toLowerCase() === 'style') {
      result += `${tag.slice(copyFrom, nameStart)}${DATA_STYLE_ATTRIBUTE}`
      copyFrom = nameStart + attributeName.length
    }
  }

  return result + tag.slice(copyFrom)
}

function findClosingTag(
  source: string,
  from: number,
  name: string,
): { start: number; end: number } | null {
  const lowerName = name.toLowerCase()
  for (let cursor = from; cursor < source.length; cursor += 1) {
    if (source[cursor] !== '<' || source[cursor + 1] !== '/') continue
    const nameEnd = cursor + 2 + lowerName.length
    if (source.slice(cursor + 2, nameEnd).toLowerCase() !== lowerName) continue
    const boundary = source[nameEnd] ?? ''
    if (boundary !== '>' && boundary !== '/' && !isHtmlSpace(boundary)) continue
    const end = findTagEnd(source, nameEnd)
    return end === -1 ? null : { start: cursor, end }
  }
  return null
}

/**
 * Pre-processes HTML before insertion so strict CSP never sees inline styles.
 * Inline `style` attributes inside tags are renamed to `data-yd-style`
 * (values, quoting and spacing stay intact), and whole `<style>` blocks are
 * removed from the markup and concatenated into `css` for constructed-sheet
 * adoption. Comments, raw-text element bodies and text outside tags are copied
 * verbatim; malformed markup is returned unchanged instead of throwing.
 * 在插入前预处理 HTML，使严格 CSP 不会看到内联样式：标签内的 `style` 属性
 * 重命名为 `data-yd-style`（保留值、引号与空白），`<style>` 整块从标记中
 * 移除并拼接进 `css` 以采用构造样式表。注释、原始文本元素内容与标签外文本
 * 原样保留；畸形标记原样返回而不抛错。
 *
 * @param html Raw HTML produced by Markdown/Mermaid renderers.
 * @returns HTML safe to insert under CSP, plus extracted stylesheet text.
 */
export function prepareInlineStyleHtml(html: string): PreparedInlineStyleHtml {
  const output: string[] = []
  const cssParts: string[] = []
  let index = 0

  while (index < html.length) {
    const tagStart = html.indexOf('<', index)
    if (tagStart === -1) {
      output.push(html.slice(index))
      break
    }
    if (tagStart > index) output.push(html.slice(index, tagStart))

    // Comments may contain tag-like text and must be copied untouched.
    // 注释中可能包含类似标签的文本，需要原样复制。
    if (html.startsWith('<!--', tagStart)) {
      const commentEnd = html.indexOf('-->', tagStart + 4)
      if (commentEnd === -1) {
        output.push(html.slice(tagStart))
        break
      }
      output.push(html.slice(tagStart, commentEnd + 3))
      index = commentEnd + 3
      continue
    }

    const tag = findTagBoundary(html, tagStart)
    if (!tag) {
      output.push('<')
      index = tagStart + 1
      continue
    }

    const tagText = html.slice(tagStart, tag.end)
    if (tag.declaration || tag.closing) {
      output.push(tagText)
      index = tag.end
      continue
    }

    const tagName = tag.name.toLowerCase()

    // Whole style blocks are moved into the constructed stylesheet.
    // 整个 style 块迁移到构造样式表中。
    if (tagName === 'style') {
      const closing = findClosingTag(html, tag.end, 'style')
      if (!closing) {
        output.push(html.slice(tagStart))
        break
      }
      const cssText = html.slice(tag.end, closing.start)
      if (cssText.length > 0) cssParts.push(cssText)
      index = closing.end
      continue
    }

    output.push(renameStyleAttributes(tagText))

    // Raw-text element bodies are data, not markup: copy them verbatim.
    // 原始文本元素的内容是数据而非标记：原样复制。
    if (RAW_TEXT_ELEMENTS.has(tagName)) {
      if (tagName === 'plaintext') {
        output.push(html.slice(tag.end))
        break
      }
      const closing = findClosingTag(html, tag.end, tagName)
      if (!closing) {
        output.push(html.slice(tag.end))
        break
      }
      output.push(html.slice(tag.end, closing.end))
      index = closing.end
      continue
    }

    index = tag.end
  }

  return { html: output.join(''), css: cssParts.join('\n') }
}

/**
 * Rebuilds inline `style` attributes through CSSOM so strict CSP
 * (`style-src-attr 'none'`) still applies renderer-produced styles.
 * CSSOM writes bypass attribute-level CSP checks, while the parsed
 * `style="..."` attribute itself would be blocked.
 * 通过 CSSOM 重建内联 `style` 属性，使严格 CSP（`style-src-attr 'none'`）下
 * 渲染器产出的样式仍然生效。CSSOM 写入不受属性级 CSP 限制，而解析得到的
 * `style="..."` 属性会被拦截。
 *
 * Both `data-yd-style` (from `prepareInlineStyleHtml`) and legacy `style`
 * attributes are consumed; the declaration is rebuilt through CSSOM.
 * Invalid declarations are ignored, and `<style>` elements are skipped.
 * 同时处理 `prepareInlineStyleHtml` 产出的 `data-yd-style` 与兼容的 `style`
 * 属性，通过 CSSOM 重建声明。非法声明会被忽略，`<style>` 元素会被跳过。
 *
 * @param root Node to scan; the root element itself is included when it has a style attribute.
 * @returns Number of elements successfully processed through CSSOM.
 */
export function restoreInlineStyles(root: ParentNode): number {
  if (typeof document === 'undefined') return 0
  let restored = 0
  const candidates: Element[] = []
  if (
    root instanceof Element &&
    (root.hasAttribute('style') || root.hasAttribute(DATA_STYLE_ATTRIBUTE))
  ) {
    candidates.push(root)
  }
  for (const element of root.querySelectorAll(INLINE_STYLE_SELECTOR)) candidates.push(element)

  for (const element of candidates) {
    try {
      // Style elements are containers for CSS rules, not inline styles.
      // style 元素承载 CSS 规则，不属于内联样式。
      if (element.localName.toLowerCase() === 'style') continue
      const cssText =
        element.getAttribute(DATA_STYLE_ATTRIBUTE) ?? element.getAttribute('style')
      if (cssText === null) continue
      const styled = element as Element & ElementCSSInlineStyle
      // Non-HTML/SVG nodes may expose no inline style declaration.
      // 非 HTML/SVG 节点可能不存在内联样式声明。
      if (!styled.style) continue
      element.removeAttribute(DATA_STYLE_ATTRIBUTE)
      element.removeAttribute('style')
      styled.style.cssText = cssText
      restored += 1
    } catch {
      // Ignore invalid CSS or unsupported style objects and continue scanning.
      // 忽略非法 CSS 或不支持的样式对象，并继续扫描。
    }
  }
  return restored
}

const adoptedInlineStyleSheets = new WeakMap<ParentNode, CSSStyleSheet>()

function supportsConstructedStyleSheets(): boolean {
  return (
    typeof document !== 'undefined' &&
    typeof CSSStyleSheet === 'function' &&
    typeof CSSStyleSheet.prototype.replaceSync === 'function' &&
    'adoptedStyleSheets' in document &&
    Array.isArray(document.adoptedStyleSheets)
  )
}

function removeAdoptedStyleSheet(sheet: CSSStyleSheet): void {
  if (typeof document === 'undefined' || !Array.isArray(document.adoptedStyleSheets)) return
  try {
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((item) => item !== sheet)
  } catch {
    // Ignore teardown failures from read-only or detached documents.
    // 忽略只读或已分离文档在清理时的失败。
  }
}

/**
 * Moves `<style>` elements under root into a constructed stylesheet and
 * appends optional extra CSS. Strict CSP blocks `<style>` blocks via
 * `style-src`, while stylesheets adopted through `document.adoptedStyleSheets`
 * are exempt.
 * 将 root 下的 `<style>` 元素迁移到构造样式表，并追加可选的外部 CSS。
 * 严格 CSP 通过 `style-src` 拦截 `<style>` 样式块，而通过
 * `document.adoptedStyleSheets` 采用的样式表不受该限制。
 *
 * Calling again for the same root replaces the previously adopted sheet. A call
 * with neither `<style>` elements nor non-empty extra CSS clears it. When
 * constructed stylesheets are unavailable, returns 0 and leaves the original
 * elements untouched.
 * 同一 root 再次调用会替换上一次采用的样式表；既没有 `<style>` 元素也没有
 * 非空外部 CSS 时会清理。构造样式表不可用时返回 0，并保持原有元素不变。
 *
 * @param root Node whose `<style>` descendants should be adopted.
 * @param cssText Additional stylesheet text appended after DOM style content.
 * @returns Number of adopted sources (style elements plus non-empty extra CSS),
 *   or 0 when unsupported or there is nothing to adopt.
 */
export function adoptInlineStyleElements(root: ParentNode, cssText = ''): number {
  if (!supportsConstructedStyleSheets()) return 0

  const styleElements: Element[] = []
  if (root instanceof Element && root.localName.toLowerCase() === 'style') {
    styleElements.push(root)
  }
  for (const element of root.querySelectorAll('style')) styleElements.push(element)

  const extraCss = cssText.trim().length > 0 ? cssText : ''
  const previous = adoptedInlineStyleSheets.get(root)
  if (styleElements.length === 0 && extraCss.length === 0) {
    if (previous) {
      adoptedInlineStyleSheets.delete(root)
      removeAdoptedStyleSheet(previous)
    }
    return 0
  }

  const cssParts = styleElements
    .map((element) => element.textContent ?? '')
    .filter((text) => text.length > 0)
  if (extraCss.length > 0) cssParts.push(extraCss)

  let sheet: CSSStyleSheet
  try {
    sheet = new CSSStyleSheet()
    sheet.replaceSync(cssParts.join('\n'))
  } catch {
    // Keep the original elements when construction or parsing fails.
    // 构造或解析失败时保留原有元素。
    return 0
  }

  const nextSheets = document.adoptedStyleSheets.filter((item) => item !== previous)
  nextSheets.push(sheet)
  try {
    document.adoptedStyleSheets = nextSheets
  } catch {
    // Keep the original elements when the document rejects adoption.
    // 文档拒绝采用时保留原有元素。
    return 0
  }

  for (const element of styleElements) element.remove()
  adoptedInlineStyleSheets.set(root, sheet)
  return styleElements.length + (extraCss.length > 0 ? 1 : 0)
}

/**
 * Removes the constructed stylesheet previously adopted for root.
 * Components call this on unmount to avoid leaking styles.
 * 移除此前为 root 采用的构造样式表；组件卸载时调用以避免样式泄漏。
 *
 * @param root Node previously passed to `adoptInlineStyleElements`.
 */
export function releaseInlineStyleElements(root: ParentNode): void {
  const sheet = adoptedInlineStyleSheets.get(root)
  if (!sheet) return
  adoptedInlineStyleSheets.delete(root)
  removeAdoptedStyleSheet(sheet)
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** Throttles to one call per animation frame; the latest arguments win. */
export function rafThrottle<Args extends unknown[]>(
  fn: (...args: Args) => void,
): (...args: Args) => void {
  let queued = false
  let latest: Args | null = null
  return (...args: Args) => {
    latest = args
    if (queued) return
    queued = true
    requestAnimationFrame(() => {
      queued = false
      if (latest) fn(...latest)
    })
  }
}

/** Returns the nearest scrollable ancestor, or the viewport element. */
export function getScrollParent(element: HTMLElement | null): HTMLElement {
  let current = element?.parentElement ?? null
  while (current) {
    const style = window.getComputedStyle(current)
    const overflow = `${style.overflow}${style.overflowY}`
    if (/(auto|scroll|overlay)/.test(overflow) && current.scrollHeight > current.clientHeight) {
      return current
    }
    current = current.parentElement
  }
  return document.documentElement
}

export function nextFrame(fn: () => void): () => void {
  const handle = requestAnimationFrame(fn)
  return () => cancelAnimationFrame(handle)
}