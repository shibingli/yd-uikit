import { cpSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/*
 * Copies local KaTeX fonts next to the compiled CSS so formulas never request a CDN.
 * 将本地 KaTeX 字体复制到编译 CSS 旁，确保公式不请求 CDN。
 */
const require = createRequire(import.meta.url)
const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const katexDir = dirname(require.resolve('katex/package.json'))
mkdirSync(resolve(packageDir, 'dist/fonts'), { recursive: true })
cpSync(resolve(katexDir, 'dist/fonts'), resolve(packageDir, 'dist/fonts'), {
  recursive: true,
})
console.log('vue: copied KaTeX fonts')