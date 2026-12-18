import { rmSync } from 'node:fs'
import { resolve } from 'node:path'

/*
 * Removes generated build output only. Dependencies and source are preserved.
 * 仅删除生成产物；保留依赖与源码。
 */
for (const path of [
  'packages/tokens/dist',
  'packages/icons/dist',
  'packages/headless/dist',
  'packages/vue/dist',
  'packages/react/dist',
  'apps/playground/dist',
  '.cache',
]) {
  rmSync(resolve(path), { recursive: true, force: true })
}
console.log('clean: generated output removed')