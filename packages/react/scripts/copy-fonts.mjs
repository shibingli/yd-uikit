import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/*
 * Copies local KaTeX fonts next to the compiled CSS so formulas never request a CDN.
 * Only WOFF2 is shipped: supported by all target browsers and ~5x smaller than TTF.
 * 将本地 KaTeX 字体复制到编译 CSS 旁，确保公式不请求 CDN。
 * 仅随包发布 WOFF2：目标浏览器均支持，且体积约为 TTF 的 1/5。
 */
const require = createRequire(import.meta.url)
const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const katexDir = dirname(require.resolve('katex/package.json'))
const sourceDir = resolve(katexDir, 'dist/fonts')
const targetDir = resolve(packageDir, 'dist/fonts')
rmSync(targetDir, { recursive: true, force: true })
mkdirSync(targetDir, { recursive: true })
for (const file of readdirSync(sourceDir)) {
  if (!file.endsWith('.woff2')) continue
  cpSync(resolve(sourceDir, file), resolve(targetDir, file))
}

const markdownCssPath = resolve(packageDir, 'dist/markdown.css')
if (existsSync(markdownCssPath)) {
  const css = readFileSync(markdownCssPath, 'utf8')
  const stripped = css.replace(
    /,\s*url\(["']?fonts\/KaTeX_[^)"']+\.(?:woff|ttf)["']?\)\s*format\(["']?(?:woff|truetype)["']?\)/g,
    '',
  )
  const remaining = [...stripped.matchAll(/url\(([^)]+)\)/g)]
    .map((match) => match[1].replace(/["']/g, '').trim())
    .filter((url) => url.startsWith('fonts/'))
  for (const url of remaining) {
    if (!url.endsWith('.woff2') || !existsSync(resolve(packageDir, 'dist', url))) {
      throw new Error(`react: invalid KaTeX font reference in markdown.css: ${url}`)
    }
  }
  if (stripped !== css) writeFileSync(markdownCssPath, stripped)
}
console.log('react: copied KaTeX WOFF2 fonts and removed unused fallback references')