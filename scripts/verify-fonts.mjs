/*
 * Verifies published CSS only references font files that ship in the package.
 * 校验发布 CSS 只引用随包提供的字体文件。
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const stylesheets = [
  'packages/vue/dist/markdown.css',
  'packages/react/dist/markdown.css',
]

let failed = false
let checked = 0

for (const relativePath of stylesheets) {
  const stylesheetPath = resolve(root, relativePath)
  if (!existsSync(stylesheetPath)) {
    console.error(`fonts: missing built stylesheet ${relativePath}`)
    failed = true
    continue
  }
  const css = readFileSync(stylesheetPath, 'utf8')
  const urls = [...css.matchAll(/url\(([^)]+)\)/g)].map((match) =>
    match[1].replace(/["']/g, '').trim(),
  )
  const fontUrls = [...new Set(urls.filter((url) => url.startsWith('fonts/')))]
  for (const url of fontUrls) {
    checked += 1
    if (!url.endsWith('.woff2')) {
      console.error(`fonts: ${relativePath} references unshipped fallback ${url}`)
      failed = true
      continue
    }
    const fontPath = resolve(dirname(stylesheetPath), url)
    if (!existsSync(fontPath)) {
      console.error(`fonts: ${relativePath} references missing font ${url}`)
      failed = true
    }
  }
}

if (checked === 0) {
  console.error('fonts: no local font references found')
  failed = true
}

if (failed) process.exit(1)
console.log(`fonts: verified ${checked} local WOFF2 references`)