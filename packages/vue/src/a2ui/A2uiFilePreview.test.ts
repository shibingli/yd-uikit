/*
 * A2UI FilePreview and Image preview regressions: kinds, zoom, text isolation and maximize.
 * A2UI FilePreview 与图片预览回归：类型、缩放、文本隔离与最大化。
 */
import { createA2uiStore, PREVIEW_ZOOM_MAX, PREVIEW_ZOOM_MIN } from '@yd-uikit/headless'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import YdA2uiSurface from './YdA2uiSurface.vue'

const mounted: Array<ReturnType<typeof mount>> = []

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
  const wrapper = mount(YdA2uiSurface, {
    props: { store, surfaceId: 'preview' },
    attachTo: document.body,
  })
  mounted.push(wrapper)
  return wrapper
}

function button(wrapper: ReturnType<typeof mount>, label: string) {
  return wrapper.get(`button[aria-label="${label}"]`)
}

afterEach(() => {
  while (mounted.length > 0) mounted.pop()?.unmount()
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

describe('A2UI FilePreview', () => {
  it('previews an image inline and zooms within bounds', async () => {
    const wrapper = mountSurface([
      {
        id: 'root',
        component: 'FilePreview',
        url: '/assets/photo.png',
        name: 'photo.png',
      },
    ])

    const preview = wrapper.get('.yd-file-preview')
    expect(preview.attributes('data-preview-kind')).toBe('image')
    expect(wrapper.get('img').attributes('src')).toBe('/assets/photo.png')
    expect(wrapper.text()).toContain('photo.png')

    await button(wrapper, '放大').trigger('click')
    await nextTick()
    expect(preview.attributes('data-preview-zoom')).toBe('1.25')
    expect((wrapper.get('img').element as HTMLImageElement).style.width).toBe('125%')

    for (let index = 0; index < 20; index += 1) {
      await button(wrapper, '放大').trigger('click')
    }
    expect(preview.attributes('data-preview-zoom')).toBe(String(PREVIEW_ZOOM_MAX))
    expect(button(wrapper, '放大').attributes('disabled')).toBeDefined()

    for (let index = 0; index < 20; index += 1) {
      await button(wrapper, '缩小').trigger('click')
    }
    expect(preview.attributes('data-preview-zoom')).toBe(String(PREVIEW_ZOOM_MIN))
    expect(button(wrapper, '缩小').attributes('disabled')).toBeDefined()

    await button(wrapper, '重置缩放').trigger('click')
    expect(preview.attributes('data-preview-zoom')).toBe('1')
  })

  it('embeds PDFs with a fit-width hint and scales the frame', async () => {
    const wrapper = mountSurface([
      {
        id: 'root',
        component: 'FilePreview',
        url: '/files/report.pdf',
        name: 'report.pdf',
        mimeType: 'application/pdf',
      },
    ])

    expect(wrapper.get('.yd-file-preview').attributes('data-preview-kind')).toBe('pdf')
    expect(wrapper.get('iframe').attributes('src')).toBe(
      '/files/report.pdf#view=FitH&pagemode=none',
    )

    await button(wrapper, '放大').trigger('click')
    await nextTick()
    expect((wrapper.get('.yd-file-preview-stage').element as HTMLElement).style.width).toBe('125%')
  })

  it('renders fetched text as text, never as HTML', async () => {
    const fetchMock = vi.fn(
      async () => new Response('第一行\n<script>window.__xss = true</script>'),
    )
    vi.stubGlobal('fetch', fetchMock)
    const wrapper = mountSurface([
      {
        id: 'root',
        component: 'FilePreview',
        url: '/files/notes.txt',
        name: 'notes.txt',
        mimeType: 'text/plain',
      },
    ])
    await flushPromises()

    const pre = wrapper.get('.yd-file-preview-text')
    expect(pre.text()).toContain('<script>window.__xss = true</script>')
    expect(wrapper.find('script').exists()).toBe(false)
    expect(fetchMock).toHaveBeenCalledWith(
      '/files/notes.txt',
      expect.objectContaining({ credentials: 'same-origin' }),
    )
  })

  it('shows a retry state when text loading fails', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('denied', { status: 403 }))
      .mockResolvedValueOnce(new Response('recovered'))
    vi.stubGlobal('fetch', fetchMock)
    const wrapper = mountSurface([
      {
        id: 'root',
        component: 'FilePreview',
        url: '/files/notes.txt',
        name: 'notes.txt',
        mimeType: 'text/plain',
      },
    ])
    await flushPromises()

    expect(wrapper.text()).toContain('文件加载失败')
    await wrapper.get('.yd-file-preview-state button').trigger('click')
    await flushPromises()
    expect(wrapper.get('.yd-file-preview-text').text()).toBe('recovered')
  })

  it('degrades unsupported and unsafe files visibly without embedding them', () => {
    const wrapper = mountSurface([
      { id: 'root', component: 'FilePreview', url: '/files/archive.zip', name: 'archive.zip' },
    ])
    expect(wrapper.text()).toContain('暂不支持预览此文件类型')
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.find('iframe').exists()).toBe(false)
    expect(wrapper.find('button[aria-label="放大"]').exists()).toBe(false)

    const unsafe = mountSurface([
      { id: 'root', component: 'FilePreview', url: 'javascript:alert(1)', name: 'alert.txt' },
    ])
    expect(unsafe.text()).toContain('暂不支持预览此文件类型')
    expect(unsafe.find('iframe').exists()).toBe(false)
  })

  it('opens a maximized dialog and restores the inline preview', async () => {
    const wrapper = mountSurface([
      {
        id: 'root',
        component: 'FilePreview',
        url: '/assets/photo.png',
        name: 'photo.png',
      },
    ])
    await button(wrapper, '最大化').trigger('click')
    await nextTick()

    const dialog = document.querySelector('[role="dialog"]')
    expect(dialog).not.toBeNull()
    expect(dialog?.textContent).toContain('photo.png')
    expect(wrapper.find('.yd-file-preview-viewport').exists()).toBe(false)

    const restore = document.querySelector<HTMLButtonElement>('button[aria-label="还原"]')
    expect(restore).not.toBeNull()
    restore?.click()
    await nextTick()
    await nextTick()
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(wrapper.find('.yd-file-preview-viewport').exists()).toBe(true)
  })

  it('resolves dynamic URL, name and MIME values through the data model', () => {
    const wrapper = mountSurface(
      [
        {
          id: 'root',
          component: 'FilePreview',
          url: { '@path': '/file/url' },
          name: { '@path': '/file/name' },
          mimeType: { '@path': '/file/type' },
        },
      ],
      {
        file: {
          url: 'data:image/png;base64,iVBORw0KGgo=',
          name: 'inline.png',
          type: 'image/png',
        },
      },
    )

    expect(wrapper.get('.yd-file-preview').attributes('data-preview-kind')).toBe('image')
    expect(wrapper.get('img').attributes('src')).toContain('data:image/png')
    expect(wrapper.text()).toContain('inline.png')
  })
})

describe('A2UI Image preview', () => {
  it('keeps the inline image and opens the lightbox only when preview is enabled', async () => {
    const plain = mountSurface([
      { id: 'root', component: 'Image', url: '/assets/photo.png', description: 'Photo' },
    ])
    expect(plain.find('.yd-a2ui-image-trigger').exists()).toBe(false)

    const wrapper = mountSurface([
      {
        id: 'root',
        component: 'Image',
        url: '/assets/photo.png',
        description: 'Photo',
        preview: true,
      },
    ])
    const trigger = wrapper.get('.yd-a2ui-image-trigger')
    expect(trigger.find('img').attributes('src')).toBe('/assets/photo.png')

    await trigger.trigger('click')
    await nextTick()
    const dialog = document.querySelector('[role="dialog"]')
    expect(dialog).not.toBeNull()
    expect(dialog?.textContent).toContain('Photo')
    expect(dialog?.querySelector('img')).not.toBeNull()
  })
})
