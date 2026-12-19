/*
 * URL safety helpers for untrusted model output and user-provided links.
 * 面向不可信模型输出与用户链接的 URL 安全辅助函数。
 */

const SAFE_PROTOCOLS = new Set(['http:', 'https:'])
// Control characters and backslashes can be normalized by browsers into a scheme.
// 控制字符与反斜杠可能被浏览器归一化进协议部分。
// eslint-disable-next-line no-control-regex
const UNSAFE_CHARACTERS = /[\u0000-\u001f\u007f\\]/

/**
 * Returns true only for absolute or relative HTTP(S) links.
 * `javascript:`, `data:`, `vbscript:`, `file:` and malformed values are rejected.
 * 仅接受绝对或相对 HTTP(S) 链接；拒绝 javascript:/data:/vbscript:/file: 与畸形值。
 */
const MEDIA_URL = /^(https?:\/\/|\/|\.\/|\.\.\/|blob:|data:(image|video|audio)\/)/i

/**
 * Returns the URL when it is an allowed media source, otherwise an empty string.
 * Allows HTTP(S), same-origin relative, blob and image/video/audio data URLs.
 * 返回允许的媒体地址；不允许时返回空串。允许 HTTP(S)、同源相对、blob 与图片/视频/音频 data URL。
 */
export function safeMediaUrl(value: string | null | undefined): string {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  if (!trimmed || UNSAFE_CHARACTERS.test(trimmed)) return ''
  return MEDIA_URL.test(trimmed) ? trimmed : ''
}

export function isSafeLinkUrl(value: string | null | undefined): boolean {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  if (!trimmed || UNSAFE_CHARACTERS.test(trimmed)) return false
  try {
    const base = typeof location !== 'undefined' ? location.href : 'http://localhost/'
    const url = new URL(trimmed, base)
    return SAFE_PROTOCOLS.has(url.protocol)
  } catch {
    return false
  }
}