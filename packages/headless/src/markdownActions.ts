/*
 * Progressive DOM enhancements for rendered Markdown: copy buttons on code blocks and
 * copy/export actions on Mermaid diagrams. Framework-neutral and idempotent.
 * 已渲染 Markdown 的渐进式 DOM 增强：代码块复制按钮、Mermaid 复制/导出操作。
 * 框架无关且幂等。
 */
import { copyText, downloadBlob } from './clipboard.js'

export interface MarkdownActionLabels {
  copyCode: string
  copyDiagram: string
  exportDiagram: string
  copied: string
  /** Optional failure announcement; omit to stay silent but never claim success. | 可选的失败播报；省略时保持安静，但绝不冒充成功。 */
  copyFailed?: string
  exportFailed: string
}

/**
 * Replaces lone UTF-16 surrogates with U+FFFD so URI encoding cannot throw.
 * 将孤立的 UTF-16 代理项替换为 U+FFFD，避免 URI 编码抛出异常。
 */
function replaceLoneSurrogates(value: string): string {
  let result = ''
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        result += value[index] + value[index + 1]
        index += 1
      } else {
        result += '\ufffd'
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      result += '\ufffd'
    } else {
      result += value[index]
    }
  }
  return result
}

/**
 * Encodes Mermaid source for a data attribute without throwing on malformed Unicode.
 * Lone surrogates degrade to U+FFFD so a broken diagram never interrupts the document.
 * 将 Mermaid 源码编码为 data 属性值，畸形 Unicode 也不会抛出异常。
 * 孤立代理项降级为 U+FFFD，单个图表损坏不会中断整段文档。
 */
export function safeEncode(value: string): string {
  try {
    return encodeURIComponent(value)
  } catch {
    return encodeURIComponent(replaceLoneSurrogates(value))
  }
}

/**
 * Decodes a Mermaid data attribute; malformed percent sequences fall back to the raw value.
 * 解析 Mermaid data 属性；非法百分号序列回退为原始文本，保证内容仍可读。
 */
export function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

const ICONS = {
  copy: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  check: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m20 6-11 11-5-5"/></svg>',
  download:
    '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/></svg>',
}

function makeButton(label: string, icon: string, className: string): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = className
  button.setAttribute('aria-label', label)
  button.setAttribute('title', label)
  button.innerHTML = icon
  return button
}

function flashCopied(
  button: HTMLButtonElement,
  labels: MarkdownActionLabels,
  restoreLabel: string,
): void {
  const previous = button.innerHTML
  button.innerHTML = ICONS.check
  button.setAttribute('aria-label', labels.copied)
  button.setAttribute('title', labels.copied)
  window.setTimeout(() => {
    button.innerHTML = previous
    button.setAttribute('aria-label', restoreLabel)
    button.setAttribute('title', restoreLabel)
  }, 1400)
}

/**
 * Ensures one polite live region for copy feedback inside the container.
 * 在容器内确保只有一个用于复制反馈的礼貌播报区域。
 */
function ensureCopyStatus(container: HTMLElement): HTMLElement {
  const existing = container.querySelector<HTMLElement>('.yd-md-copy-status')
  if (existing) return existing
  const status = document.createElement('span')
  status.className = 'yd-md-copy-status'
  status.setAttribute('role', 'status')
  status.setAttribute('aria-live', 'polite')
  status.setAttribute('aria-atomic', 'true')
  // Inline visually-hidden styles stay independent of consumer CSS.
  // 内联视觉隐藏样式，避免依赖调用方 CSS。
  status.style.position = 'absolute'
  status.style.width = '1px'
  status.style.height = '1px'
  status.style.margin = '-1px'
  status.style.padding = '0'
  status.style.overflow = 'hidden'
  status.style.clip = 'rect(0 0 0 0)'
  status.style.whiteSpace = 'nowrap'
  status.style.border = '0'
  container.appendChild(status)
  return status
}

/** Announces through the polite region; repeated identical text is rewritten asynchronously. | 通过礼貌区域播报；重复文案异步重写以确保再次播报。 */
function announceCopy(container: HTMLElement, text: string | undefined): void {
  if (!text) return
  const status = ensureCopyStatus(container)
  status.textContent = ''
  Promise.resolve().then(() => {
    status.textContent = text
  })
}

/**
 * Enhances a container in place. Safe to call after every render; existing actions are skipped.
 * 就地增强容器。每次渲染后可安全调用；已有操作会被跳过。
 */
export function enhanceMarkdownActions(
  container: HTMLElement,
  labels: MarkdownActionLabels,
): void {
  if (typeof document === 'undefined') return
  // Create the live region up front so assistive tech observes later updates.
  // 提前创建播报区域，便于辅助技术感知后续更新。
  ensureCopyStatus(container)

  for (const pre of Array.from(container.querySelectorAll<HTMLElement>('pre'))) {
    if (pre.closest('.yd-mermaid') || pre.dataset.ydCopyReady === 'true') continue
    pre.dataset.ydCopyReady = 'true'
    const code = pre.querySelector('code')?.textContent ?? pre.textContent ?? ''
    const button = makeButton(labels.copyCode, ICONS.copy, 'yd-md-copy')
    button.addEventListener('click', async (event) => {
      event.preventDefault()
      event.stopPropagation()
      const result = await copyText(code)
      if (result.ok) {
        flashCopied(button, labels, labels.copyCode)
        announceCopy(container, labels.copied)
      } else {
        announceCopy(container, labels.copyFailed)
      }
    })
    pre.appendChild(button)
  }

  for (const diagram of Array.from(container.querySelectorAll<HTMLElement>('.yd-mermaid'))) {
    if (diagram.dataset.ydActionReady === 'true') continue
    diagram.dataset.ydActionReady = 'true'
    const source = safeDecode(diagram.dataset.mermaid ?? '')
    const toolbar = document.createElement('div')
    toolbar.className = 'yd-mermaid-toolbar'

    const copyButton = makeButton(labels.copyDiagram, ICONS.copy, 'yd-mermaid-action')
    copyButton.addEventListener('click', async (event) => {
      event.preventDefault()
      event.stopPropagation()
      const result = await copyText(source)
      if (result.ok) {
        flashCopied(copyButton, labels, labels.copyDiagram)
        announceCopy(container, labels.copied)
      } else {
        announceCopy(container, labels.copyFailed)
      }
    })

    const exportButton = makeButton(labels.exportDiagram, ICONS.download, 'yd-mermaid-action')
    exportButton.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      const svg = diagram.querySelector('svg')
      if (!svg) return
      const clone = svg.cloneNode(true) as SVGElement
      clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
      const text = new XMLSerializer().serializeToString(clone)
      downloadBlob(
        new Blob([text], { type: 'image/svg+xml;charset=utf-8' }),
        `diagram-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.svg`,
      )
    })

    toolbar.append(copyButton, exportButton)
    diagram.prepend(toolbar)
  }
}