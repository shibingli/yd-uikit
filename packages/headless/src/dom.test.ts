import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  adoptInlineStyleElements,
  createFocusTrap,
  createOverlayEscapeGuard,
  prepareInlineStyleHtml,
  releaseInlineStyleElements,
  restoreInlineStyles,
} from './dom'

function nextFrame(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 16))
}

function pressKey(key: string, shiftKey = false): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true })
  document.dispatchEvent(event)
  return event
}

describe('focus trap', () => {
  it('focuses the first control and restores the previous focus on release', async () => {
    const trigger = document.createElement('button')
    const container = document.createElement('div')
    const first = document.createElement('button')
    const second = document.createElement('button')
    container.append(first, second)
    document.body.append(trigger, container)
    trigger.focus()

    const release = createFocusTrap(container)
    await nextFrame()
    expect(document.activeElement).toBe(first)
    release()
    expect(document.activeElement).toBe(trigger)
    trigger.remove()
    container.remove()
  })

  it('does not steal focus when released before the focus frame', async () => {
    const trigger = document.createElement('button')
    const container = document.createElement('div')
    container.append(document.createElement('button'))
    document.body.append(trigger, container)
    trigger.focus()

    const release = createFocusTrap(container)
    release()
    await nextFrame()
    expect(document.activeElement).toBe(trigger)
    trigger.remove()
    container.remove()
  })

  it('lets only the topmost dialog trap close on Escape', async () => {
    const dialog = document.createElement('div')
    const drawer = document.createElement('div')
    dialog.append(document.createElement('button'))
    drawer.append(document.createElement('button'))
    document.body.append(dialog, drawer)

    const dialogEscape = vi.fn()
    const drawerEscape = vi.fn()
    const releaseDialog = createFocusTrap(dialog, { onEscape: dialogEscape })
    await nextFrame()
    const releaseDrawer = createFocusTrap(drawer, { onEscape: drawerEscape })
    await nextFrame()

    pressKey('Escape')
    expect(drawerEscape).toHaveBeenCalledTimes(1)
    expect(dialogEscape).not.toHaveBeenCalled()

    releaseDrawer()
    pressKey('Escape')
    expect(dialogEscape).toHaveBeenCalledTimes(1)

    releaseDialog()
    dialog.remove()
    drawer.remove()
  })

  it('keeps Tab inside the topmost dialog while a drawer sits below it', async () => {
    const dialog = document.createElement('div')
    const drawer = document.createElement('div')
    const dialogFirst = document.createElement('button')
    const dialogLast = document.createElement('button')
    const drawerOnly = document.createElement('button')
    dialog.append(dialogFirst, dialogLast)
    drawer.append(drawerOnly)
    document.body.append(dialog, drawer)

    const releaseDialog = createFocusTrap(dialog)
    await nextFrame()
    const releaseDrawer = createFocusTrap(drawer)
    await nextFrame()
    expect(document.activeElement).toBe(drawerOnly)

    releaseDrawer()
    await nextFrame()
    dialogLast.focus()
    pressKey('Tab')
    expect(document.activeElement).toBe(dialogFirst)
    pressKey('Tab', true)
    expect(document.activeElement).toBe(dialogLast)

    releaseDialog()
    dialog.remove()
    drawer.remove()
  })

  it('leaves Tab to a portalled overlay registered above the dialog', async () => {
    const dialog = document.createElement('div')
    const dialogFirst = document.createElement('button')
    const dialogLast = document.createElement('button')
    dialog.append(dialogFirst, dialogLast)
    const selectPanel = document.createElement('div')
    const search = document.createElement('input')
    selectPanel.append(search)
    document.body.append(dialog, selectPanel)

    const releaseDialog = createFocusTrap(dialog)
    await nextFrame()
    // YdSelect renders its panel through a portal after the dialog trap exists.
    // YdSelect 在对话框陷阱之后通过传送门渲染面板。
    const selectLayer = createOverlayEscapeGuard({ container: selectPanel })
    search.focus()

    const allowed = pressKey('Tab')
    expect(allowed.defaultPrevented).toBe(false)
    expect(document.activeElement).toBe(search)

    // Releasing the newer layer restores dialog trapping.
    // 释放更新的层后恢复对话框陷阱。
    selectLayer.release()
    const trapped = pressKey('Tab')
    expect(trapped.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(dialogFirst)

    releaseDialog()
    dialog.remove()
    selectPanel.remove()
  })

  it('defers Tab to an unregistered floating layer while focus is outside the dialog', async () => {
    const dialog = document.createElement('div')
    const dialogFirst = document.createElement('button')
    dialog.append(dialogFirst)
    const panel = document.createElement('div')
    const search = document.createElement('input')
    panel.append(search)
    document.body.append(dialog, panel)

    const releaseDialog = createFocusTrap(dialog)
    await nextFrame()
    // Floating panels guard Escape without exposing a container.
    // 浮动面板只守护 Escape，不暴露容器。
    const floatingLayer = createOverlayEscapeGuard()
    search.focus()

    let propagationReached = false
    const probe = (): void => {
      propagationReached = true
    }
    document.addEventListener('keydown', probe, true)
    const event = pressKey('Tab')
    document.removeEventListener('keydown', probe, true)

    expect(event.defaultPrevented).toBe(false)
    expect(propagationReached).toBe(true)
    expect(document.activeElement).toBe(search)

    floatingLayer.release()
    releaseDialog()
    dialog.remove()
    panel.remove()
  })

  it('keeps cycling inside the dialog at its edges while a floating layer is open', async () => {
    const dialog = document.createElement('div')
    const dialogFirst = document.createElement('button')
    const dialogLast = document.createElement('button')
    dialog.append(dialogFirst, dialogLast)
    const panel = document.createElement('div')
    panel.append(document.createElement('button'))
    document.body.append(dialog, panel)

    const releaseDialog = createFocusTrap(dialog)
    await nextFrame()
    const floatingLayer = createOverlayEscapeGuard()
    dialogLast.focus()

    const forward = pressKey('Tab')
    expect(forward.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(dialogFirst)

    pressKey('Tab', true)
    expect(document.activeElement).toBe(dialogLast)

    floatingLayer.release()
    releaseDialog()
    dialog.remove()
    panel.remove()
  })

  it('ignores containers registered before the dialog trap', async () => {
    const panel = document.createElement('div')
    const search = document.createElement('input')
    panel.append(search)
    const dialog = document.createElement('div')
    const dialogFirst = document.createElement('button')
    dialog.append(dialogFirst)
    document.body.append(panel, dialog)

    const olderLayer = createOverlayEscapeGuard({ container: panel })
    const releaseDialog = createFocusTrap(dialog)
    await nextFrame()
    search.focus()

    const event = pressKey('Tab')
    expect(event.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(dialogFirst)

    releaseDialog()
    olderLayer.release()
    panel.remove()
    dialog.remove()
  })

  it('defers Escape to a newer floating layer and resumes afterwards', async () => {
    const container = document.createElement('div')
    container.append(document.createElement('button'))
    document.body.append(container)
    const onEscape = vi.fn()
    const release = createFocusTrap(container, { onEscape })
    await nextFrame()

    const floatingLayer = createOverlayEscapeGuard()
    pressKey('Escape')
    expect(onEscape).not.toHaveBeenCalled()

    floatingLayer.release()
    pressKey('Escape')
    expect(onEscape).toHaveBeenCalledTimes(1)

    release()
    container.remove()
  })
})

describe('component accessibility styles', () => {
  const componentsCss = readFileSync(
    resolve(process.cwd(), 'packages/tokens/src/components.css'),
    'utf8',
  )

  it('keeps keyboard focus visible on inputs that suppress the native outline', () => {
    expect(componentsCss).toMatch(
      /\.yd-command-input:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--color-primary\)/,
    )
    expect(componentsCss).toMatch(
      /\.yd-select-search:has\(\.yd-input:focus-visible\)\s*\{[^}]*box-shadow:\s*inset 0 0 0 2px var\(--color-primary\)/,
    )
    expect(componentsCss).toMatch(
      /input\.outline-none:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--color-primary\)/,
    )
  })

  it('caps motion for reduced-motion users in the shared component layer', () => {
    expect(componentsCss).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{[^@]*animation-duration:\s*0\.01ms !important/,
    )
    expect(componentsCss).toMatch(/transition-duration:\s*0\.01ms !important/)
  })
})

describe('prepareInlineStyleHtml', () => {
  it('renames quoted style attributes while preserving values and spacing', () => {
    const result = prepareInlineStyleHtml(
      '<div CLASS="x" style="height: 10px; top: 2px" data-style="keep"><span STYLE = \'color: red\'>x</span></div>',
    )
    expect(result.html).toBe(
      '<div CLASS="x" data-yd-style="height: 10px; top: 2px" data-style="keep"><span data-yd-style = \'color: red\'>x</span></div>',
    )
    expect(result.css).toBe('')
  })

  it('keeps text outside tags and handles > inside attribute values', () => {
    const result = prepareInlineStyleHtml(
      '<p>style="literal"</p><div title="a > b" style="height: 10px > 5">x</div>',
    )
    expect(result.html).toBe(
      '<p>style="literal"</p><div title="a > b" data-yd-style="height: 10px > 5">x</div>',
    )
    expect(result.css).toBe('')
  })

  it('skips comments and extracts style blocks into css', () => {
    const result = prepareInlineStyleHtml(
      [
        '<!-- <div style="color: red"></div><style>.ignored{}</style> -->',
        '<style media="all">.node { fill: red; }</style>',
        '<svg><rect style="height: 10px"></rect></svg>',
      ].join(''),
    )
    expect(result.html).toBe(
      '<!-- <div style="color: red"></div><style>.ignored{}</style> --><svg><rect data-yd-style="height: 10px"></rect></svg>',
    )
    expect(result.css).toBe('.node { fill: red; }')
  })

  it('extracts multiple case-insensitive style blocks', () => {
    const result = prepareInlineStyleHtml('<STYLE>.a{}</STYLE><style>.b{}</style>')
    expect(result.html).toBe('')
    expect(result.css).toBe('.a{}\n.b{}')
  })

  it('copies raw-text element bodies without rewriting tag-like text', () => {
    const result = prepareInlineStyleHtml(
      '<pre>style="x"</pre><script>const t = \'<div style="color:red">\'</script><div style="top: 1px"></div>',
    )
    expect(result.html).toBe(
      '<pre>style="x"</pre><script>const t = \'<div style="color:red">\'</script><div data-yd-style="top: 1px"></div>',
    )
    expect(result.css).toBe('')
  })

  it('returns malformed markup unchanged without throwing', () => {
    const samples = [
      '<div style="color: red"',
      '<div style="unterminated>',
      '<!-- unclosed',
      '<style>.a{}',
    ]
    for (const sample of samples) {
      expect(() => prepareInlineStyleHtml(sample)).not.toThrow()
      expect(prepareInlineStyleHtml(sample)).toEqual({ html: sample, css: '' })
    }
  })
})

describe('restoreInlineStyles', () => {
  it('restores HTML and SVG inline styles through CSSOM and returns the count', () => {
    const host = document.createElement('div')
    host.innerHTML = [
      '<div id="html-node" style="height: 10px; top: 2px"></div>',
      '<svg><rect id="svg-node" style="height: 12px; top: 3px"></rect></svg>',
    ].join('')
    document.body.append(host)
    const html = host.querySelector('#html-node') as HTMLElement
    const svg = host.querySelector('#svg-node') as SVGElement

    expect(restoreInlineStyles(host)).toBe(2)
    expect(html.style.height).toBe('10px')
    expect(html.style.top).toBe('2px')
    expect(svg.style.height).toBe('12px')
    expect(svg.style.top).toBe('3px')
    host.remove()
  })

  it('restores data-yd-style attributes produced before insertion', () => {
    const prepared = prepareInlineStyleHtml('<div id="node" style="height: 10px; top: 2px"></div>')
    const host = document.createElement('div')
    host.innerHTML = prepared.html
    document.body.append(host)
    const node = host.querySelector('#node') as HTMLElement
    expect(node.style.height).toBe('')

    expect(restoreInlineStyles(host)).toBe(1)
    expect(node.style.height).toBe('10px')
    expect(node.style.top).toBe('2px')
    expect(node.hasAttribute('data-yd-style')).toBe(false)
    host.remove()
  })

  it('does not throw for empty, missing, or invalid inline styles', () => {
    const host = document.createElement('div')
    const empty = document.createElement('span')
    empty.setAttribute('style', '')
    const missing = document.createElement('span')
    missing.setAttribute('data-role', 'plain')
    const invalid = document.createElement('span')
    invalid.setAttribute('style', 'height: ; ??? {')
    host.append(empty, missing, invalid)

    let count = 0
    expect(() => {
      count = restoreInlineStyles(host)
    }).not.toThrow()
    expect(count).toBe(2)
    expect(empty.style.height).toBe('')
    expect(missing.hasAttribute('style')).toBe(false)
    host.remove()
  })

  it('includes the root element but leaves nodes outside the root untouched', () => {
    const outside = document.createElement('div')
    outside.setAttribute('style', 'height:7px')
    const host = document.createElement('div')
    host.setAttribute('style', 'height: 5px')
    const child = document.createElement('span')
    child.setAttribute('style', 'top: 1px')
    host.append(child)
    document.body.append(outside, host)

    expect(restoreInlineStyles(host)).toBe(2)
    expect(host.style.height).toBe('5px')
    expect(child.style.top).toBe('1px')
    expect(outside.getAttribute('style')).toBe('height:7px')
    host.remove()
    outside.remove()
  })

  it('skips style elements even when they carry a style attribute', () => {
    const host = document.createElement('div')
    const style = document.createElement('style')
    style.setAttribute('style', 'height: 10px')
    host.append(style)

    expect(restoreInlineStyles(host)).toBe(0)
    expect(style.getAttribute('style')).toBe('height: 10px')
    host.remove()
  })

  it('returns zero without a document (SSR)', () => {
    const host = document.createElement('div')
    host.setAttribute('style', 'height: 10px')
    host.innerHTML = '<style>.node { fill: red; }</style>'
    try {
      vi.stubGlobal('document', undefined)
      expect(restoreInlineStyles(host)).toBe(0)
      expect(adoptInlineStyleElements(host)).toBe(0)
      expect(() => releaseInlineStyleElements(host)).not.toThrow()
    } finally {
      vi.unstubAllGlobals()
    }
    expect(host.style.height).toBe('10px')
  })
})

describe('adoptInlineStyleElements', () => {
  it('reuses one constructed stylesheet for identical CSS across roots', () => {
    Object.defineProperty(document, 'adoptedStyleSheets', {
      configurable: true,
      writable: true,
      value: [] as CSSStyleSheet[],
    })
    const css = '.node { fill: red; }'
    const first = document.createElement('div')
    const second = document.createElement('div')
    first.innerHTML = `<style>${css}</style><svg><rect class="node"></rect></svg>`
    second.innerHTML = `<style>${css}</style><svg><rect class="node"></rect></svg>`
    document.body.append(first, second)
    try {
      expect(adoptInlineStyleElements(first)).toBe(1)
      const sheet = document.adoptedStyleSheets[0]
      expect(document.adoptedStyleSheets).toHaveLength(1)

      expect(adoptInlineStyleElements(second)).toBe(1)
      expect(document.adoptedStyleSheets).toHaveLength(1)
      expect(document.adoptedStyleSheets[0]).toBe(sheet)

      releaseInlineStyleElements(first)
      expect(document.adoptedStyleSheets).toHaveLength(1)
      expect(document.adoptedStyleSheets[0]).toBe(sheet)

      releaseInlineStyleElements(second)
      expect(document.adoptedStyleSheets).toHaveLength(0)
    } finally {
      Reflect.deleteProperty(document, 'adoptedStyleSheets')
      first.remove()
      second.remove()
    }
  })

  it('reuses the existing sheet when the same root adopts identical CSS twice', () => {
    Object.defineProperty(document, 'adoptedStyleSheets', {
      configurable: true,
      writable: true,
      value: [] as CSSStyleSheet[],
    })
    const host = document.createElement('div')
    document.body.append(host)
    try {
      expect(adoptInlineStyleElements(host, '.extra { fill: blue; }')).toBe(1)
      const sheet = document.adoptedStyleSheets[0]
      expect(document.adoptedStyleSheets).toHaveLength(1)

      expect(adoptInlineStyleElements(host, '.extra { fill: blue; }')).toBe(1)
      expect(document.adoptedStyleSheets).toHaveLength(1)
      expect(document.adoptedStyleSheets[0]).toBe(sheet)

      releaseInlineStyleElements(host)
      expect(document.adoptedStyleSheets).toHaveLength(0)
    } finally {
      Reflect.deleteProperty(document, 'adoptedStyleSheets')
      host.remove()
    }
  })

  it('keeps style elements when constructed stylesheets are unavailable', () => {
    const host = document.createElement('div')
    host.innerHTML = '<svg><style>.node { fill: red; }</style><rect class="node"></rect></svg>'
    const style = host.querySelector('style')
    expect(style).not.toBeNull()

    expect(adoptInlineStyleElements(host, '.extra { fill: blue; }')).toBe(0)
    expect(host.querySelector('style')).toBe(style)
    expect(() => releaseInlineStyleElements(host)).not.toThrow()
    host.remove()
  })

  it('adopts, merges extra CSS, replaces, clears, and releases constructed stylesheets', () => {
    Object.defineProperty(document, 'adoptedStyleSheets', {
      configurable: true,
      writable: true,
      value: [] as CSSStyleSheet[],
    })
    const host = document.createElement('div')
    host.innerHTML = '<svg><style>.node { fill: red; }</style><rect class="node"></rect></svg>'
    try {
      expect(adoptInlineStyleElements(host, '.extra { fill: blue; }')).toBe(2)
      expect(host.querySelector('style')).toBeNull()
      expect(document.adoptedStyleSheets).toHaveLength(1)
      const first = document.adoptedStyleSheets[0]
      expect(first.cssRules).toHaveLength(2)
      expect(first.cssRules[0].cssText).toContain('red')
      expect(first.cssRules[1].cssText).toContain('blue')

      const replacement = document.createElement('style')
      replacement.textContent = '.node { fill: green; }'
      host.append(replacement)
      expect(adoptInlineStyleElements(host)).toBe(1)
      expect(document.adoptedStyleSheets).toHaveLength(1)
      expect(document.adoptedStyleSheets[0]).not.toBe(first)
      expect(document.adoptedStyleSheets[0].cssRules).toHaveLength(1)

      expect(adoptInlineStyleElements(host)).toBe(0)
      expect(document.adoptedStyleSheets).toHaveLength(0)

      expect(adoptInlineStyleElements(host, '.only { fill: black; }')).toBe(1)
      expect(document.adoptedStyleSheets).toHaveLength(1)
      expect(document.adoptedStyleSheets[0].cssRules).toHaveLength(1)

      expect(adoptInlineStyleElements(host)).toBe(0)
      expect(document.adoptedStyleSheets).toHaveLength(0)

      const cleanup = document.createElement('style')
      cleanup.textContent = '.node { fill: purple; }'
      host.append(cleanup)
      expect(adoptInlineStyleElements(host, '.extra { fill: orange; }')).toBe(2)
      expect(document.adoptedStyleSheets[0].cssRules).toHaveLength(2)
      releaseInlineStyleElements(host)
      expect(document.adoptedStyleSheets).toHaveLength(0)
      expect(() => releaseInlineStyleElements(host)).not.toThrow()
    } finally {
      Reflect.deleteProperty(document, 'adoptedStyleSheets')
      host.remove()
    }
  })
})
