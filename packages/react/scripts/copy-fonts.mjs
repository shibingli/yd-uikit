import { cpSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const katexDir = dirname(require.resolve('katex/package.json'))
mkdirSync(resolve(packageDir, 'dist/fonts'), { recursive: true })
cpSync(resolve(katexDir, 'dist/fonts'), resolve(packageDir, 'dist/fonts'), { recursive: true })
console.log('react: copied KaTeX fonts')