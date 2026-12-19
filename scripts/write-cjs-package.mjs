import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

/*
 * Mark a tsc-emitted CJS directory as CommonJS inside a `"type": "module"` package.
 * 在 `"type": "module"` 包内将被 tsc 输出的 CJS 目录标记为 CommonJS。
 */
const target = resolve(process.argv[2] ?? 'dist/cjs')
mkdirSync(target, { recursive: true })
writeFileSync(resolve(target, 'package.json'), `${JSON.stringify({ type: 'commonjs' }, null, 2)}\n`)
console.log(`write-cjs-package: ${target}`)