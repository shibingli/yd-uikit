/*
 * React Markdown pipeline: markdown-it + KaTeX + highlight.js + DOMPurify, fully local.
 * React Markdown 管线：markdown-it + KaTeX + highlight.js + DOMPurify，完全本地。
 */
import DOMPurify from 'dompurify'
import hljs from 'highlight.js/lib/core'
import bash from 'highlight.js/lib/languages/bash'
import cpp from 'highlight.js/lib/languages/cpp'
import csharp from 'highlight.js/lib/languages/csharp'
import css from 'highlight.js/lib/languages/css'
import diff from 'highlight.js/lib/languages/diff'
import dockerfile from 'highlight.js/lib/languages/dockerfile'
import go from 'highlight.js/lib/languages/go'
import graphql from 'highlight.js/lib/languages/graphql'
import ini from 'highlight.js/lib/languages/ini'
import java from 'highlight.js/lib/languages/java'
import javascript from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import kotlin from 'highlight.js/lib/languages/kotlin'
import less from 'highlight.js/lib/languages/less'
import markdown from 'highlight.js/lib/languages/markdown'
import php from 'highlight.js/lib/languages/php'
import powershell from 'highlight.js/lib/languages/powershell'
import python from 'highlight.js/lib/languages/python'
import ruby from 'highlight.js/lib/languages/ruby'
import rust from 'highlight.js/lib/languages/rust'
import scss from 'highlight.js/lib/languages/scss'
import sql from 'highlight.js/lib/languages/sql'
import swift from 'highlight.js/lib/languages/swift'
import typescript from 'highlight.js/lib/languages/typescript'
import xml from 'highlight.js/lib/languages/xml'
import yaml from 'highlight.js/lib/languages/yaml'
import katex from 'katex'
import MarkdownIt from 'markdown-it'
import {
  adoptInlineStyleElements,
  prepareInlineStyleHtml,
  restoreInlineStyles,
  safeDecode,
  safeEncode,
} from '@yd-uikit/headless'

hljs.registerLanguage('bash', bash)
hljs.registerLanguage('shell', bash)
hljs.registerLanguage('sh', bash)
hljs.registerLanguage('zsh', bash)
hljs.registerLanguage('c', cpp)
hljs.registerLanguage('cpp', cpp)
hljs.registerLanguage('c++', cpp)
hljs.registerLanguage('csharp', csharp)
hljs.registerLanguage('c#', csharp)
hljs.registerLanguage('css', css)
hljs.registerLanguage('diff', diff)
hljs.registerLanguage('dockerfile', dockerfile)
hljs.registerLanguage('go', go)
hljs.registerLanguage('golang', go)
hljs.registerLanguage('graphql', graphql)
hljs.registerLanguage('gql', graphql)
hljs.registerLanguage('ini', ini)
hljs.registerLanguage('toml', ini)
hljs.registerLanguage('java', java)
hljs.registerLanguage('javascript', javascript)
hljs.registerLanguage('js', javascript)
hljs.registerLanguage('jsx', javascript)
hljs.registerLanguage('json', json)
hljs.registerLanguage('kotlin', kotlin)
hljs.registerLanguage('kt', kotlin)
hljs.registerLanguage('less', less)
hljs.registerLanguage('markdown', markdown)
hljs.registerLanguage('md', markdown)
hljs.registerLanguage('php', php)
hljs.registerLanguage('powershell', powershell)
hljs.registerLanguage('ps1', powershell)
hljs.registerLanguage('python', python)
hljs.registerLanguage('py', python)
hljs.registerLanguage('ruby', ruby)
hljs.registerLanguage('rb', ruby)
hljs.registerLanguage('rust', rust)
hljs.registerLanguage('rs', rust)
hljs.registerLanguage('scss', scss)
hljs.registerLanguage('sql', sql)
hljs.registerLanguage('swift', swift)
hljs.registerLanguage('typescript', typescript)
hljs.registerLanguage('ts', typescript)
hljs.registerLanguage('tsx', typescript)
hljs.registerLanguage('html', xml)
hljs.registerLanguage('vue', xml)
hljs.registerLanguage('xml', xml)
hljs.registerLanguage('yaml', yaml)
hljs.registerLanguage('yml', yaml)

const cache = new Map<string, string>()
const CACHE_LIMIT = 120

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export function renderLatex(latex: string, displayMode = false): string {
  try {
    return katex.renderToString(latex, {
      displayMode,
      throwOnError: false,
      strict: 'ignore',
      trust: false,
      output: 'htmlAndMathml',
    })
  } catch {
    return `<code>${escapeHtml(latex)}</code>`
  }
}

/**
 * Deterministic fallback shared by SSR and the first client render.
 * It contains no sanitised HTML, so hydration always matches and no crafted markup can execute.
 * 服务端与客户端首次渲染共用的确定性降级输出。
 * 输出不含净化后的 HTML，因此 hydration 始终一致，任何构造的标记都不会执行。
 */
export function renderMarkdownPlaceholder(source: string): string {
  if (!source) return ''
  return `<pre class="hljs"><code>${escapeHtml(source)}</code></pre>`
}

const md = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: true,
  highlight(code, language) {
    if (language === 'mermaid') {
      // Never let malformed Unicode abort the whole document. | 畸形 Unicode 不得中断整段文档。
      return `<div class="yd-mermaid" data-mermaid="${safeEncode(code)}"></div>`
    }
    if (language && hljs.getLanguage(language)) {
      try {
        const value = hljs.highlight(code, { language, ignoreIllegals: true }).value
        return `<pre class="hljs"><code class="language-${escapeHtml(language)}">${value}</code></pre>`
      } catch {
        // fall through
      }
    }
    return `<pre class="hljs"><code>${escapeHtml(code)}</code></pre>`
  },
})

md.inline.ruler.after('backticks', 'math_inline', (state, silent) => {
  const start = state.pos
  if (state.src[start] !== '$' || state.src[start + 1] === '$') return false
  let end = start + 1
  while (end < state.src.length) {
    end = state.src.indexOf('$', end)
    if (end === -1) return false
    if (state.src[end - 1] !== '\\') break
    end += 1
  }
  if (end === -1 || end === start + 1) return false
  const content = state.src.slice(start + 1, end)
  if (!content.trim()) return false
  if (!silent) {
    const token = state.push('math_inline', 'math', 0)
    token.content = content
    token.markup = '$'
  }
  state.pos = end + 1
  return true
})
md.renderer.rules.math_inline = (tokens, index) => renderLatex(tokens[index].content, false)

md.block.ruler.before('fence', 'math_block', (state, startLine, endLine, silent) => {
  const start = state.bMarks[startLine] + state.tShift[startLine]
  const max = state.eMarks[startLine]
  const firstLine = state.src.slice(start, max).trim()
  if (!firstLine.startsWith('$$')) return false
  let content = firstLine.slice(2)
  let lastLine = startLine
  if (content.trim().endsWith('$$')) {
    content = content.trim().slice(0, -2)
  } else {
    let line = startLine + 1
    let closed = false
    while (line < endLine) {
      const lineStart = state.bMarks[line] + state.tShift[line]
      const lineEnd = state.eMarks[line]
      const text = state.src.slice(lineStart, lineEnd)
      content += `\n${text}`
      if (text.trim().endsWith('$$')) {
        content = content.replace(/\$\$\s*$/, '')
        closed = true
        lastLine = line
        break
      }
      line += 1
    }
    if (!closed) return false
  }
  if (!silent) {
    const token = state.push('math_block', 'math', 0)
    token.block = true
    token.content = content.trim()
    token.map = [startLine, lastLine + 1]
    token.markup = '$$'
  }
  state.line = lastLine + 1
  return true
})
md.renderer.rules.math_block = (tokens, index) =>
  `<div class="math-block">${renderLatex(tokens[index].content, true)}</div>`

md.renderer.rules.image = (tokens, index, options, env, self) => {
  tokens[index].attrSet('loading', 'lazy')
  tokens[index].attrSet('decoding', 'async')
  return self.renderToken(tokens, index, options)
}

const linkOpen = md.renderer.rules.link_open
md.renderer.rules.link_open = (tokens, index, options, env, self) => {
  const href = String(tokens[index].attrGet('href') ?? '')
  if (!href.startsWith('#')) {
    tokens[index].attrSet('target', '_blank')
    tokens[index].attrSet('rel', 'noopener noreferrer')
  }
  return linkOpen
    ? linkOpen(tokens, index, options, env, self)
    : self.renderToken(tokens, index, options)
}

export function renderMarkdown(source: string): string {
  if (!source) return ''
  const cached = cache.get(source)
  if (cached !== undefined) return cached
  const sanitizer = DOMPurify as unknown as {
    sanitize?: (html: string, options?: Record<string, unknown>) => string
  }
  // dompurify exposes a factory instead of an instance during SSR.
  // SSR 时 dompurify 导出的是工厂函数而非实例，降级为可读的纯文本代码块。
  if (typeof sanitizer.sanitize !== 'function') {
    const fallback = renderMarkdownPlaceholder(source)
    cache.set(source, fallback)
    return fallback
  }
  const html = sanitizer.sanitize(md.render(source), {
    USE_PROFILES: { html: true, mathMl: true, svg: true },
    ADD_ATTR: ['target', 'rel', 'loading', 'decoding', 'data-mermaid'],
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'style'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover'],
    ALLOW_DATA_ATTR: false,
  })
  cache.set(source, html)
  if (cache.size > CACHE_LIMIT) {
    const first = cache.keys().next().value
    if (first !== undefined) cache.delete(first)
  }
  return html
}

let mermaidSequence = 0

/**
 * Replaces a failed diagram with a readable code block instead of raw text.
 * 图表渲染失败时退化为可读代码块，而不是直接输出裸文本。
 */
function showMermaidFallback(node: HTMLElement, code: string, state: 'fallback' | 'error'): void {
  node.textContent = ''
  const pre = document.createElement('pre')
  pre.className = 'hljs'
  const codeElement = document.createElement('code')
  codeElement.textContent = code
  pre.appendChild(codeElement)
  node.appendChild(pre)
  node.dataset.processed = state
}

/** Lazily renders Mermaid placeholders; absence degrades to readable source. */
export async function renderMermaidBlocks(container: HTMLElement): Promise<void> {
  const nodes = Array.from(container.querySelectorAll<HTMLElement>('.yd-mermaid:not([data-processed])'))
  if (nodes.length === 0) return
  // Remember whether the host was attached, so a mid-render unmount never adopts styles.
  // 记录容器此前是否已挂载，避免渲染中途卸载后仍采纳样式。
  const wasConnected = container.isConnected
  // Reserve nodes synchronously so concurrent calls cannot render one diagram twice.
  // 同步占位，避免并发调用重复渲染同一图表。
  for (const node of nodes) node.dataset.processed = 'pending'
  let mermaid: {
    initialize: (config: Record<string, unknown>) => void
    render: (id: string, code: string) => Promise<{ svg: string }>
  }
  try {
    const module = await import('mermaid')
    mermaid = module.default
  } catch {
    for (const node of nodes) {
      if (!container.contains(node)) continue
      showMermaidFallback(node, safeDecode(node.dataset.mermaid ?? ''), 'fallback')
    }
    return
  }
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'default',
    fontFamily: 'var(--font-sans)',
  })
  let collectedCss = ''
  for (const node of nodes) {
    const code = safeDecode(node.dataset.mermaid ?? '')
    try {
      mermaidSequence += 1
      const { svg } = await mermaid.render(`yd-mermaid-${mermaidSequence}`, code)
      // A newer Markdown render replaced this placeholder while Mermaid was working.
      // Mermaid 渲染期间较新的 Markdown 渲染已替换该占位节点。
      if (!container.contains(node)) continue
      // Strip style attributes and <style> blocks before insertion so strict CSP never sees them.
      // 插入前剥离 style 属性与 <style> 块，严格 CSP 下不会解析到它们。
      const prepared = prepareInlineStyleHtml(svg)
      node.innerHTML = prepared.html
      if (prepared.css) collectedCss += collectedCss ? `\n${prepared.css}` : prepared.css
      node.dataset.processed = 'true'
      delete node.dataset.ydActionReady
    } catch {
      if (container.contains(node)) showMermaidFallback(node, code, 'error')
    }
  }
  // A later render owns the DOM now; never clear the sheet it has just adopted.
  // 更新的渲染已接管 DOM；不得清空它刚采纳的样式表。
  if (wasConnected && !container.isConnected) return
  if (!nodes.some((node) => container.contains(node))) return
  // Apply extracted CSS and inline styles through CSSOM after all diagrams settle.
  // 所有图表完成后，通过 CSSOM 应用抽取的 CSS 与内联样式。
  restoreInlineStyles(container)
  adoptInlineStyleElements(container, collectedCss)
}

export function countMarkdownWords(source: string): number {
  const latin = source.replace(/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g, ' ')
  const latinWords = latin.match(/[\p{L}\p{N}_'-]+/gu)?.length ?? 0
  const cjk = source.match(/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g)?.length ?? 0
  return latinWords + cjk
}