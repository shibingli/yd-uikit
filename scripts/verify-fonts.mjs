/*
 * Verifies every shipped stylesheet references only local WOFF2 fonts that exist.
 * 校验所有发布样式只引用存在且随包的本地 WOFF2 字体。
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const fail = (message) => console.error(`fonts: ${message}`)

const stylesheets = []
function walk(directory) {
  if (!existsSync(directory)) return
  for (const entry of readdirSync(directory)) {
    const path = join(directory, entry)
    const stat = statSync(path)
    if (stat.isDirectory()) walk(path)
    else if (extname(path).toLowerCase() === '.css') stylesheets.push(path)
  }
}
walk(resolve(root, 'packages/vue/dist'))
walk(resolve(root, 'packages/react/dist'))

if (stylesheets.length === 0) {
  fail('no built stylesheets found')
  process.exit(1)
}

let failed = false
let checked = 0
const fontExtension = /\.(?:woff2?|ttf|otf|eot)(?:[?#].*)?$/i

for (const stylesheetPath of stylesheets) {
  const relativePath = relative(root, stylesheetPath)
  const css = readFileSync(stylesheetPath, 'utf8')
  const urls = [...css.matchAll(/url\(([^)]+)\)/g)].map((match) =>
    match[1].replace(/["']/g, '').trim(),
  )
  for (const url of new Set(urls)) {
    if (!fontExtension.test(url)) continue
    checked += 1
    if (/^(?:https?:|data:)/i.test(url)) {
      fail(`${relativePath} references a remote or embedded font ${url}`)
      failed = true
      continue
    }
    if (!url.toLowerCase().endsWith('.woff2')) {
      fail(`${relativePath} references unshipped fallback ${url}`)
      failed = true
      continue
    }
    const fontPath = resolve(dirname(stylesheetPath), url.split(/[?#]/)[0])
    if (!existsSync(fontPath)) {
      fail(`${relativePath} references missing font ${url}`)
      failed = true
    }
  }
}

if (checked === 0) {
  fail('no local font references found')
  failed = true
}
if (failed) process.exit(1)
console.log(`fonts: verified ${checked} local WOFF2 references across ${stylesheets.length} stylesheets`)