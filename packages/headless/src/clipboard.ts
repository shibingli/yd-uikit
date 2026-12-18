/*
 * Clipboard and download helpers with a legacy fallback for non-secure contexts.
 * 带非安全上下文回退的剪贴板与下载辅助函数。
 */

export interface CopyResult {
  ok: boolean
  method: 'clipboard' | 'execCommand' | 'unsupported'
}

function legacyCopyText(text: string): boolean {
  if (typeof document === 'undefined') return false
  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.setAttribute('readonly', '')
  textarea.style.position = 'fixed'
  textarea.style.left = '-9999px'
  textarea.style.top = '0'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)
  textarea.select()
  let ok: boolean
  try {
    ok = document.execCommand('copy')
  } catch {
    ok = false
  }
  textarea.remove()
  return ok
}

export async function copyText(text: string): Promise<CopyResult> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return { ok: true, method: 'clipboard' }
    } catch {
      // Fall through to the legacy path. | 回退到旧版路径。
    }
  }
  const ok = legacyCopyText(text)
  return { ok, method: ok ? 'execCommand' : 'unsupported' }
}

export function canCopyImages(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof ClipboardItem !== 'undefined' &&
    Boolean(navigator.clipboard?.write)
  )
}

export async function copyImage(
  source: Blob | HTMLCanvasElement | string,
): Promise<CopyResult> {
  if (!canCopyImages()) return { ok: false, method: 'unsupported' }
  try {
    let blob: Blob
    if (source instanceof Blob) {
      blob = source
    } else if (typeof HTMLCanvasElement !== 'undefined' && source instanceof HTMLCanvasElement) {
      blob = await new Promise<Blob>((resolve, reject) => {
        source.toBlob((value) => {
          if (value) resolve(value)
          else reject(new Error('canvas export failed | 画布导出失败'))
        }, 'image/png')
      })
    } else {
      const url = source as string
      const response = await fetch(url, { credentials: 'same-origin' })
      if (!response.ok) throw new Error(`image fetch failed: ${response.status}`)
      blob = await response.blob()
    }
    if (!blob.type.startsWith('image/')) {
      throw new Error('source is not an image | 来源不是图像')
    }
    await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })])
    return { ok: true, method: 'clipboard' }
  } catch {
    return { ok: false, method: 'unsupported' }
  }
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.rel = 'noopener'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function downloadText(text: string, filename: string, type = 'text/plain'): void {
  downloadBlob(new Blob([text], { type: `${type};charset=utf-8` }), filename)
}