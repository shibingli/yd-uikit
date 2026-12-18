import { cpSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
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
console.log('react: copied KaTeX WOFF2 fonts')