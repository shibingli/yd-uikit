/*
 * Framework-neutral document preview helpers shared by the Vue and React renderers.
 * Detection is an allowlist; text loading is bounded and never renders untrusted HTML.
 * Vue 与 React 渲染器共享的框架无关文档预览辅助。
 * 类型识别使用白名单；文本加载有字节上限，且绝不把不可信内容当作 HTML 渲染。
 */

/** Preview kinds supported by the A2UI FilePreview extension. | A2UI FilePreview 扩展支持的预览类型。 */
export type PreviewKind = 'image' | 'pdf' | 'text' | 'unsupported'

export const PREVIEW_ZOOM_MIN = 0.5
export const PREVIEW_ZOOM_MAX = 3
export const PREVIEW_ZOOM_STEP = 0.25
/** Hard byte budget for a text preview; larger files are truncated visibly. */
/** 文本预览的硬字节预算；超出部分显式截断。 */
export const PREVIEW_TEXT_MAX_BYTES = 512 * 1024

/** Stable codes for preview failures; hosts may localize them. | 预览失败的稳定错误码，宿主可本地化。 */
export const PREVIEW_ERROR_CODES = {
  invalidUrl: 'preview_url_invalid',
  httpError: 'preview_http_error',
  fetchUnavailable: 'preview_fetch_unavailable',
} as const

export type PreviewErrorCode = (typeof PREVIEW_ERROR_CODES)[keyof typeof PREVIEW_ERROR_CODES]

export class PreviewError extends Error {
  readonly code: PreviewErrorCode

  constructor(code: PreviewErrorCode) {
    super(code)
    this.name = 'PreviewError'
    this.code = code
  }
}

export interface PreviewSource {
  url?: string
  mimeType?: string
  name?: string
}

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'svg', 'ico'])
const PDF_EXTENSIONS = new Set(['pdf'])
const TEXT_EXTENSIONS = new Set(['txt'])

// Control characters and backslashes can be normalized into a scheme by browsers.
// 控制字符与反斜杠可能被浏览器归一化进协议部分。
// eslint-disable-next-line no-control-regex
const UNSAFE_URL_CHARACTERS = /[\u0000-\u001f\u007f\\]/
const PREVIEW_URL = /^(https?:\/\/|\/|\.\/|\.\.\/|blob:)/i

function normalizeMimeType(value: string | undefined): string {
  return (value ?? '').split(';')[0]?.trim().toLowerCase() ?? ''
}

/** Extracts the lowercase extension from a file name or URL, ignoring query and hash. */
/** 从文件名或 URL 中提取小写扩展名，忽略查询串与片段。 */
function extensionOf(value: string | undefined): string {
  const raw = (value ?? '').trim()
  if (!raw) return ''
  const withoutQuery = raw.split(/[?#]/, 1)[0] ?? ''
  const segment = withoutQuery.slice(withoutQuery.lastIndexOf('/') + 1)
  const dot = segment.lastIndexOf('.')
  if (dot < 0 || dot === segment.length - 1) return ''
  return segment.slice(dot + 1).toLowerCase()
}

function kindFromMime(mimeType: string): PreviewKind | null {
  if (!mimeType) return null
  if (mimeType === 'application/pdf' || mimeType === 'application/x-pdf') return 'pdf'
  if (mimeType === 'text/plain') return 'text'
  if (mimeType.startsWith('image/')) return 'image'
  return null
}

function kindFromExtension(extension: string): PreviewKind | null {
  if (IMAGE_EXTENSIONS.has(extension)) return 'image'
  if (PDF_EXTENSIONS.has(extension)) return 'pdf'
  if (TEXT_EXTENSIONS.has(extension)) return 'text'
  return null
}

/**
 * Resolves the preview kind. An explicit MIME type wins; unknown MIME types fall back to
 * the extension, and anything outside the allowlist degrades to `unsupported`.
 * 解析预览类型。显式 MIME 优先；未知 MIME 回退扩展名；白名单之外显式降级为 `unsupported`。
 */
export function resolvePreviewKind(source: PreviewSource): PreviewKind {
  const explicit = kindFromMime(normalizeMimeType(source.mimeType))
  if (explicit) return explicit
  if (source.url && /^data:image\//i.test(source.url.trim())) return 'image'
  const extension = extensionOf(source.name) || extensionOf(source.url)
  return kindFromExtension(extension) ?? 'unsupported'
}

/** Returns the basename for display, preferring an explicit name. | 返回用于展示的文件名，显式名称优先。 */
export function previewFileName(source: PreviewSource): string {
  const explicit = source.name?.trim()
  if (explicit) return explicit
  const raw = source.url?.trim()
  if (!raw) return ''
  const withoutQuery = raw.split(/[?#]/, 1)[0] ?? ''
  const segment = withoutQuery.slice(withoutQuery.lastIndexOf('/') + 1)
  if (!segment) return ''
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

/** Clamps a zoom value to the supported range; non-finite input resets to 100%. */
/** 将缩放值限制在支持范围内；非有限值重置为 100%。 */
export function clampPreviewZoom(value: number): number {
  if (!Number.isFinite(value)) return 1
  const clamped = Math.min(PREVIEW_ZOOM_MAX, Math.max(PREVIEW_ZOOM_MIN, value))
  return Math.round(clamped * 100) / 100
}

/** Steps the zoom level by one supported increment. | 按一个受支持的步进调整缩放。 */
export function stepPreviewZoom(value: number, direction: 1 | -1): number {
  return clampPreviewZoom(clampPreviewZoom(value) + direction * PREVIEW_ZOOM_STEP)
}

/** Formats a zoom value as a whole percentage. | 将缩放值格式化整百分比。 */
export function formatPreviewZoom(value: number): string {
  return `${Math.round(clampPreviewZoom(value) * 100)}%`
}

/**
 * Builds the embedded PDF URL. Adds `view=FitH` when no view/zoom is present and
 * `pagemode=none` so the native viewer does not open its outline/bookmarks panel by default.
 * Explicit caller-supplied parameters are preserved.
 * 构建内嵌 PDF 地址：缺少 view/zoom 时补 `view=FitH`，并补 `pagemode=none`，
 * 使原生查看器默认不展开目录/书签面板；调用方显式提供的参数保持不变。
 */
export function previewPdfUrl(url: string): string {
  const trimmed = url.trim()
  if (!trimmed) return ''
  const hashIndex = trimmed.indexOf('#')
  const base = hashIndex >= 0 ? trimmed.slice(0, hashIndex) : trimmed
  const params = (hashIndex >= 0 ? trimmed.slice(hashIndex + 1) : '')
    .split('&')
    .filter(Boolean)
  const has = (names: readonly string[]): boolean =>
    params.some((param) => names.includes(param.split('=')[0]?.toLowerCase() ?? ''))
  if (!has(['view', 'zoom'])) params.push('view=FitH')
  if (!has(['pagemode'])) params.push('pagemode=none')
  return params.length > 0 ? `${base}#${params.join('&')}` : base
}

function isPreviewUrl(value: string): boolean {
  return Boolean(value) && !UNSAFE_URL_CHARACTERS.test(value) && PREVIEW_URL.test(value)
}

/** Drops an incomplete trailing UTF-8 sequence before decoding a truncated buffer. */
/** 解码截断缓冲区前丢弃不完整的 UTF-8 尾部序列。 */
function completeUtf8Prefix(bytes: Uint8Array): Uint8Array {
  let index = bytes.length - 1
  let continuation = 0
  while (index >= 0 && continuation < 3 && (bytes[index]! & 0xc0) === 0x80) {
    index -= 1
    continuation += 1
  }
  if (index < 0) return bytes
  const lead = bytes[index]!
  const expected =
    (lead & 0x80) === 0
      ? 1
      : (lead & 0xe0) === 0xc0
        ? 2
        : (lead & 0xf0) === 0xe0
          ? 3
          : (lead & 0xf8) === 0xf0
            ? 4
            : 0
  if (expected === 0) return bytes
  const available = bytes.length - index
  return available >= expected ? bytes : bytes.slice(0, index)
}

function decodeBounded(bytes: Uint8Array): string {
  const decoder = new TextDecoder('utf-8', { fatal: false })
  return decoder.decode(completeUtf8Prefix(bytes))
}

export interface PreviewTextOptions {
  /** Byte budget; capped by PREVIEW_TEXT_MAX_BYTES. | 字节预算，上限为 PREVIEW_TEXT_MAX_BYTES。 */
  maxBytes?: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}

export interface PreviewTextResult {
  text: string
  truncated: boolean
  bytes: number
}

/**
 * Fetches plain text with a hard byte budget. The body is streamed, decoded as UTF-8 and
 * cut at a valid character boundary; the result is display-only text.
 * 按硬字节预算获取纯文本。响应流式读取并按 UTF-8 解码，在合法字符边界截断；结果仅用于文本展示。
 */
export async function readPreviewText(
  url: string,
  options: PreviewTextOptions = {},
): Promise<PreviewTextResult> {
  const trimmed = url.trim()
  if (!isPreviewUrl(trimmed)) throw new PreviewError(PREVIEW_ERROR_CODES.invalidUrl)
  const fetchImpl = options.fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined)
  if (!fetchImpl) throw new PreviewError(PREVIEW_ERROR_CODES.fetchUnavailable)
  const limit = Math.min(
    PREVIEW_TEXT_MAX_BYTES,
    Math.max(1, Math.floor(options.maxBytes ?? PREVIEW_TEXT_MAX_BYTES)),
  )
  const response = await fetchImpl(trimmed, {
    signal: options.signal,
    credentials: 'same-origin',
  })
  if (!response.ok) throw new PreviewError(PREVIEW_ERROR_CODES.httpError)

  if (!response.body || typeof response.body.getReader !== 'function') {
    const raw = await response.text()
    const encoded = new TextEncoder().encode(raw)
    if (encoded.byteLength <= limit) {
      return { text: raw, truncated: false, bytes: encoded.byteLength }
    }
    return {
      text: decodeBounded(encoded.slice(0, limit)),
      truncated: true,
      bytes: limit,
    }
  }

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let bytes = 0
  let truncated = false
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      const remaining = limit - bytes
      if (value.byteLength >= remaining) {
        const chunk = value.byteLength === remaining ? value : value.slice(0, remaining)
        chunks.push(chunk)
        bytes += chunk.byteLength
        truncated = true
        void reader.cancel().catch(() => undefined)
        break
      }
      chunks.push(value)
      bytes += value.byteLength
    }
  } finally {
    reader.releaseLock?.()
  }
  const combined = new Uint8Array(bytes)
  let offset = 0
  for (const chunk of chunks) {
    combined.set(chunk, offset)
    offset += chunk.byteLength
  }
  const view = truncated ? completeUtf8Prefix(combined) : combined
  return {
    text: new TextDecoder('utf-8', { fatal: false }).decode(view),
    truncated,
    bytes,
  }
}
