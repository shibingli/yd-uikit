import { cpSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = resolve(packageDir, 'dist/collections')
mkdirSync(outDir, { recursive: true })
cpSync(resolve(packageDir, 'src/collections'), outDir, { recursive: true })
console.log('icons: copied collection assets to dist')