import { describe, expect, it } from 'vitest'
import { isSafeLinkUrl, safeMediaUrl } from './url'

describe('isSafeLinkUrl', () => {
  it('accepts http, https and relative links', () => {
    expect(isSafeLinkUrl('https://example.com/doc')).toBe(true)
    expect(isSafeLinkUrl('http://example.com/doc')).toBe(true)
    expect(isSafeLinkUrl('/docs/getting-started')).toBe(true)
    expect(isSafeLinkUrl('docs/getting-started')).toBe(true)
  })

  it('rejects script and data protocols', () => {
    expect(isSafeLinkUrl('javascript:alert(1)')).toBe(false)
    expect(isSafeLinkUrl('JaVaScRiPt:alert(1)')).toBe(false)
    expect(isSafeLinkUrl('data:text/html,<script>alert(1)</script>')).toBe(false)
    expect(isSafeLinkUrl('vbscript:msgbox(1)')).toBe(false)
    expect(isSafeLinkUrl('file:///etc/passwd')).toBe(false)
  })

  it('accepts only allowed media sources', () => {
    expect(safeMediaUrl('https://example.com/a.png')).toBe('https://example.com/a.png')
    expect(safeMediaUrl('/media/a.mp4')).toBe('/media/a.mp4')
    expect(safeMediaUrl('blob:https://example.com/1')).toBe('blob:https://example.com/1')
    expect(safeMediaUrl('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA')
    expect(safeMediaUrl('javascript:alert(1)')).toBe('')
    expect(safeMediaUrl('data:text/html,<script>')).toBe('')
    expect(safeMediaUrl('')).toBe('')
  })

  it('rejects obfuscated and malformed values', () => {
    expect(isSafeLinkUrl('java\nscript:alert(1)')).toBe(false)
    expect(isSafeLinkUrl('\\javascript:alert(1)')).toBe(false)
    expect(isSafeLinkUrl('')).toBe(false)
    expect(isSafeLinkUrl(null)).toBe(false)
    expect(isSafeLinkUrl(undefined)).toBe(false)
  })
})