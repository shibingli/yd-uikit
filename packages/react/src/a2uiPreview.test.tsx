/*
 * React A2UI FilePreview and Image preview regressions.
 * React A2UI FilePreview 与图片预览回归。
 */
import { createA2uiStore, PREVIEW_ZOOM_MAX, PREVIEW_ZOOM_MIN } from '@yd-uikit/headless'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { YdA2uiRenderer } from './a2ui'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mounted: Array<{ container: HTMLDivElement; root: Root }> = []

async function mount(element: ReturnType<typeof createElement>) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  mounted.push({ container, root })
  await act(async () => root.render(element))
  return container
}

function mountSurface(components: unknown[], dataModel?: unknown) {
  const store = createA2uiStore()
  store.process({
    createSurface: {
      surfaceId: 'preview',
      catalogId: 'basic',
      components,
      dataModel,
    },
  })
  return mount(createElement(YdA2uiRenderer, { store, messages: [] }))
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

async function click(container: ParentNode, label: string): Promise<void> {
  await act(async () => {
    container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)?.click()
  })
}

afterEach(async () => {
  while (mounted.length > 0) {
    const entry = mounted.pop() as { container: HTMLDivElement; root: Root }
    await act(async () => entry.root.unmount())
    entry.container.remove()
  }
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

describe('React A2UI FilePreview', () => {
  it('previews an image inline and zooms within bounds', async () => {
    const container = await mountSurface([
      { id: 'root', component: 'FilePreview', url: '/assets/photo.png', name: 'photo.png' },
    ])
    const preview = container.querySelector('.yd-file-preview') as HTMLElement
    expect(preview.dataset.previewKind).toBe('image')
    expect(container.querySelector('img')?.getAttribute('src')).toBe('/assets/photo.png')
    expect(container.textContent).toContain('photo.png')

    await click(container, '放大')
    expect(preview.dataset.previewZoom).toBe('1.25')
    expect((container.querySelector('img') as HTMLImageElement).style.width).toBe('125%')

    for (let index = 0; index < 20; index += 1) await click(container, '放大')
    expect(preview.dataset.previewZoom).toBe(String(PREVIEW_ZOOM_MAX))
    expect(container.querySelector<HTMLButtonElement>('button[aria-label="放大"]')?.disabled).toBe(
      true,
    )

    for (let index = 0; index < 20; index += 1) await click(container, '缩小')
    expect(preview.dataset.previewZoom).toBe(String(PREVIEW_ZOOM_MIN))
    expect(container.querySelector<HTMLButtonElement>('button[aria-label="缩小"]')?.disabled).toBe(
      true,
    )

    await click(container, '重置缩放')
    expect(preview.dataset.previewZoom).toBe('1')
  })

  it('embeds PDFs with a fit-width hint and scales the frame', async () => {
    const container = await mountSurface([
      {
        id: 'root',
        component: 'FilePreview',
        url: '/files/report.pdf',
        name: 'report.pdf',
        mimeType: 'application/pdf',
      },
    ])
    expect(container.querySelector('.yd-file-preview')?.getAttribute('data-preview-kind')).toBe(
      'pdf',
    )
    expect(container.querySelector('iframe')?.getAttribute('src')).toBe(
      '/files/report.pdf#view=FitH&pagemode=none',
    )

    await click(container, '放大')
    expect((container.querySelector('.yd-file-preview-stage') as HTMLElement).style.width).toBe(
      '125%',
    )
  })

  it('renders fetched text as text, never as HTML', async () => {
    const fetchMock = vi.fn(
      async () => new Response('第一行\n<script>window.__xss = true</script>'),
    )
    vi.stubGlobal('fetch', fetchMock)
    const container = await mountSurface([
      {
        id: 'root',
        component: 'FilePreview',
        url: '/files/notes.txt',
        name: 'notes.txt',
        mimeType: 'text/plain',
      },
    ])
    await settle()

    const pre = container.querySelector('.yd-file-preview-text')
    expect(pre?.textContent).toContain('<script>window.__xss = true</script>')
    expect(container.querySelector('script')).toBeNull()
    expect(fetchMock).toHaveBeenCalledWith(
      '/files/notes.txt',
      expect.objectContaining({ credentials: 'same-origin' }),
    )
  })

  it('degrades unsupported files and unsafe URLs without embedding them', async () => {
    const unsupported = await mountSurface([
      { id: 'root', component: 'FilePreview', url: '/files/archive.zip', name: 'archive.zip' },
    ])
    expect(unsupported.textContent).toContain('暂不支持预览此文件类型')
    expect(unsupported.querySelector('img')).toBeNull()
    expect(unsupported.querySelector('iframe')).toBeNull()
    expect(unsupported.querySelector('button[aria-label="放大"]')).toBeNull()

    const unsafe = await mountSurface([
      { id: 'root', component: 'FilePreview', url: 'javascript:alert(1)', name: 'alert.txt' },
    ])
    expect(unsafe.textContent).toContain('暂不支持预览此文件类型')
    expect(unsafe.querySelector('iframe')).toBeNull()
  })

  it('opens a maximized dialog and restores the inline preview', async () => {
    const container = await mountSurface([
      { id: 'root', component: 'FilePreview', url: '/assets/photo.png', name: 'photo.png' },
    ])
    await click(container, '最大化')
    const dialog = document.querySelector('[role="dialog"]')
    expect(dialog).not.toBeNull()
    expect(dialog?.textContent).toContain('photo.png')
    expect(container.querySelector('.yd-file-preview-viewport')).toBeNull()

    await click(document, '还原')
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(container.querySelector('.yd-file-preview-viewport')).not.toBeNull()
  })
})

describe('React A2UI Image preview', () => {
  it('opens the lightbox only when preview is enabled', async () => {
    const plain = await mountSurface([
      { id: 'root', component: 'Image', url: '/assets/photo.png', description: 'Photo' },
    ])
    expect(plain.querySelector('.yd-a2ui-image-trigger')).toBeNull()

    const container = await mountSurface([
      {
        id: 'root',
        component: 'Image',
        url: '/assets/photo.png',
        description: 'Photo',
        preview: true,
      },
    ])
    const trigger = container.querySelector<HTMLButtonElement>('.yd-a2ui-image-trigger')
    expect(trigger?.querySelector('img')?.getAttribute('src')).toBe('/assets/photo.png')

    await act(async () => {
      trigger?.click()
    })
    const dialog = document.querySelector('[role="dialog"]')
    expect(dialog).not.toBeNull()
    expect(dialog?.textContent).toContain('Photo')
    expect(dialog?.querySelector('img')).not.toBeNull()
  })
})
