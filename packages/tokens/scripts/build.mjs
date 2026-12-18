import { cpSync, mkdirSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const dist = resolve(packageDir, 'dist')

rmSync(dist, { recursive: true, force: true })
mkdirSync(dist, { recursive: true })

const tsc = spawnSync(process.execPath, [
  resolve(packageDir, '../../node_modules/typescript/bin/tsc'),
  '-p',
  resolve(packageDir, 'tsconfig.build.json'),
], { stdio: 'inherit' })
if (tsc.status !== 0) process.exit(tsc.status ?? 1)

cpSync(resolve(packageDir, 'src/theme.css'), resolve(dist, 'theme.css'))
cpSync(resolve(packageDir, 'src/base.css'), resolve(dist, 'base.css'))
cpSync(resolve(packageDir, 'src/components.css'), resolve(dist, 'components.css'))
console.log('tokens: built dist')