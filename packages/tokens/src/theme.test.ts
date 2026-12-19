/*
 * Contrast regression for the semantic text tokens.
 * 语义文本 Token 的对比度回归测试。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(resolve(process.cwd(), 'packages/tokens/src/theme.css'), 'utf8')
const themeStart = css.indexOf('@theme {')
const darkStart = css.indexOf("[data-theme='dark'] {", themeStart)
const lightBlock = css.slice(themeStart, darkStart)
const darkBlock = css.slice(darkStart, css.indexOf(':root {', darkStart))

function color(block: string, name: string): string {
  const match = block.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`))
  if (!match?.[1]) throw new Error(`Missing token --${name}`)
  return match[1]
}

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255)
  const linear = channels.map((channel) =>
    channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  )
  return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!
}

function ratio(foreground: string, background: string): number {
  const first = luminance(foreground)
  const second = luminance(background)
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
}

describe('semantic text token contrast', () => {
  it.each(['background', 'surface', 'surface-2', 'surface-3'])(
    'keeps light subtle text at WCAG AA on %s',
    (surface) => {
      expect(ratio(color(lightBlock, 'color-subtle'), color(lightBlock, `color-${surface}`))).toBeGreaterThanOrEqual(4.5)
    },
  )

  it.each(['background', 'surface', 'surface-2', 'surface-3'])(
    'keeps dark subtle text at WCAG AA on %s',
    (surface) => {
      expect(ratio(color(darkBlock, 'color-subtle'), color(darkBlock, `color-${surface}`))).toBeGreaterThanOrEqual(4.5)
    },
  )
})