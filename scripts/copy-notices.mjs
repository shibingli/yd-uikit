import { copyFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/*
 * Copies the consolidated third-party notice into every published package so the file
 * referenced by NOTICE is present in the npm tarball.
 * 将第三方声明汇总复制到每个发布包，确保 NOTICE 引用的文件随 npm tarball 提供。
 */
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const source = resolve(root, 'THIRD-PARTY-NOTICES.md')
for (const name of ['headless', 'icons', 'react', 'tokens', 'vue']) {
  copyFileSync(source, resolve(root, 'packages', name, 'THIRD-PARTY-NOTICES.md'))
}
console.log('notices: copied THIRD-PARTY-NOTICES.md into published packages')