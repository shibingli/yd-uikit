/*
 * Document preview helpers: kind detection, zoom bounds and bounded text loading.
 * 文档预览辅助：类型识别、缩放边界与有界文本加载。
 */
import { describe, expect, it, vi } from 'vitest'
import {
  clampPreviewZoom,
  formatPreviewZoom,
  previewFileName,
  previewPdfUrl,
  readPreviewText,
  resolvePreviewKind,
  stepPreviewZoom,
} from './preview.js'

describe('preview kind detection', () => {
  it('detects supported images by MIME type', () => {
    expect(resolvePreviewKind({ mimeType: 'image/png' })).toBe('image')
    expect(resolvePreviewKind({ mimeType: 'image/jpeg' })).toBe('image')
    expect(resolvePreviewKind({ mimeType: 'image/gif' })).toBe('image')
    expect(resolvePreviewKind({ mimeType: 'image/webp' })).toBe('image')
    expect(resolvePreviewKind({ mimeType: 'IMAGE/AVIF; charset=binary' })).toBe('image')
  })

  it('detects images, PDFs and text by file extension', () => {
    expect(resolvePreviewKind({ url: '/assets/photo.PNG?size=large' })).toBe('image')
    expect(resolvePreviewKind({ url: 'https://example.com/a/b/report.pdf#page=2' })).toBe('pdf')
    expect(resolvePreviewKind({ name: 'notes.txt' })).toBe('text')
    expect(resolvePreviewKind({ url: 'data:image/png;base64,iVBORw0KGgo=' })).toBe('image')
  })

  it('prefers an explicit MIME type over the extension', () => {
    expect(resolvePreviewKind({ url: '/files/report.pdf', mimeType: 'image/png' })).toBe('image')
    expect(resolvePreviewKind({ url: '/files/image.png', mimeType: 'application/pdf' })).toBe('pdf')
    expect(resolvePreviewKind({ url: '/files/report.pdf', mimeType: 'text/plain' })).toBe('text')
  })

  it('falls back to the extension when the MIME type is unknown', () => {
    expect(
      resolvePreviewKind({ url: '/files/report.pdf', mimeType: 'application/octet-stream' }),
    ).toBe('pdf')
    expect(
      resolvePreviewKind({ url: '/files/notes.txt', mimeType: 'application/octet-stream' }),
    ).toBe('text')
  })

  it('marks unknown files as unsupported', () => {
    expect(resolvePreviewKind({ url: '/files/archive.zip' })).toBe('unsupported')
    expect(resolvePreviewKind({ url: '/files/document.docx' })).toBe('unsupported')
    expect(resolvePreviewKind({})).toBe('unsupported')
  })

  it('derives a display name from the URL without query or hash', () => {
    expect(previewFileName({ name: ' Quarterly Report.pdf ' })).toBe('Quarterly Report.pdf')
    expect(previewFileName({ url: '/files/notes.txt?download=1#top' })).toBe('notes.txt')
    expect(previewFileName({ url: 'https://example.com/a/b/photo%20one.png' })).toBe(
      'photo one.png',
    )
    expect(previewFileName({})).toBe('')
  })
})

describe('preview zoom', () => {
  it('clamps and steps within the supported range', () => {
    expect(clampPreviewZoom(0.1)).toBe(0.5)
    expect(clampPreviewZoom(9)).toBe(3)
    expect(clampPreviewZoom(Number.NaN)).toBe(1)
    expect(stepPreviewZoom(1, 1)).toBe(1.25)
    expect(stepPreviewZoom(3, 1)).toBe(3)
    expect(stepPreviewZoom(0.5, -1)).toBe(0.5)
  })

  it('formats a rounded percentage', () => {
    expect(formatPreviewZoom(1)).toBe('100%')
    expect(formatPreviewZoom(1.25)).toBe('125%')
    expect(formatPreviewZoom(9)).toBe('300%')
  })
})

describe('preview PDF URL', () => {
  it('fits the page and hides the outline panel by default', () => {
    expect(previewPdfUrl('/files/report.pdf')).toBe(
      '/files/report.pdf#view=FitH&pagemode=none',
    )
  })

  it('preserves explicit parameters and adds only missing defaults', () => {
    expect(previewPdfUrl('/files/report.pdf#page=2')).toBe(
      '/files/report.pdf#page=2&view=FitH&pagemode=none',
    )
    expect(previewPdfUrl('/files/report.pdf#zoom=150&pagemode=thumbs')).toBe(
      '/files/report.pdf#zoom=150&pagemode=thumbs',
    )
    expect(previewPdfUrl('/files/report.pdf#view=FitH')).toBe(
      '/files/report.pdf#view=FitH&pagemode=none',
    )
    expect(previewPdfUrl('')).toBe('')
  })
})

describe('readPreviewText', () => {
  it('reads plain text with a bounded request', async () => {
    const fetchMock = vi.fn(async () => new Response('hello preview'))
    const result = await readPreviewText('/files/notes.txt', { fetchImpl: fetchMock })
    expect(result).toEqual({ text: 'hello preview', truncated: false, bytes: 13 })
    expect(fetchMock).toHaveBeenCalledWith(
      '/files/notes.txt',
      expect.objectContaining({ credentials: 'same-origin' }),
    )
  })

  it('stops reading after the byte budget and keeps valid UTF-8', async () => {
    const encoder = new TextEncoder()
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('你好'))
        controller.enqueue(encoder.encode('世界'))
        controller.close()
      },
    })
    const fetchMock = vi.fn(
      async () => new Response(body, { headers: { 'content-type': 'text/plain' } }),
    )
    const result = await readPreviewText('/notes.txt', {
      fetchImpl: fetchMock,
      maxBytes: 4,
    })
    expect(result.truncated).toBe(true)
    expect(result.text).toBe('你')
    expect(result.bytes).toBe(4)
  })

  it('rejects unsafe URLs without calling fetch', async () => {
    const fetchMock = vi.fn(async () => new Response('unsafe'))
    await expect(
      readPreviewText('javascript:alert(1)', { fetchImpl: fetchMock }),
    ).rejects.toMatchObject({ code: 'preview_url_invalid' })
    expect(fetchMock).not.toHaveBeenCalled()
    await expect(
      readPreviewText('data:text/plain;base64,aGVsbG8=', { fetchImpl: fetchMock }),
    ).rejects.toMatchObject({ code: 'preview_url_invalid' })
  })

  it('reports HTTP failures with a stable error code', async () => {
    const fetchMock = vi.fn(async () => new Response('denied', { status: 403 }))
    await expect(
      readPreviewText('/files/notes.txt', { fetchImpl: fetchMock }),
    ).rejects.toMatchObject({ code: 'preview_http_error' })
  })
})
