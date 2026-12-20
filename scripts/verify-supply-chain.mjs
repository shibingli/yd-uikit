import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/*
 * Offline supply-chain gate: published manifests must only reference registry semver ranges,
 * never workspaces, local paths, git URLs or tarball URLs. Metadata completeness is reported
 * as a warning so an out-of-scope package can be filed without blocking the build.
 * 离线供应链门禁：发布清单只能引用注册表 semver 范围，不得出现 workspace、本地路径、
 * git 地址或 tarball 地址。元数据完整性以告警形式报告，使越界包可另行登记而不阻塞构建。
 */
const sections = ['dependencies', 'optionalDependencies', 'peerDependencies', 'devDependencies']
const forbiddenProtocol =
  /^(?:workspace:|file:|link:|portal:|git\+|github:|gitlab:|bitbucket:|https?:)/i

const packagesRoot = resolve('packages')
const manifests = readdirSync(packagesRoot, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => ({
    name: entry.name,
    path: resolve(packagesRoot, entry.name, 'package.json'),
  }))

const failures = []
const warnings = []
let published = 0

for (const { name, path } of manifests) {
  const manifest = JSON.parse(readFileSync(path, 'utf8'))
  if (manifest.private === true) continue
  published += 1

  for (const section of sections) {
    for (const [dependency, specifier] of Object.entries(manifest[section] ?? {})) {
      if (typeof specifier !== 'string' || forbiddenProtocol.test(specifier)) {
        failures.push(
          `${name}: ${section}.${dependency} uses a non-registry specifier: ${specifier}`,
        )
      }
    }
  }

  if (!manifest.repository) warnings.push(`${name}: repository metadata is missing`)
  if (!manifest.homepage) warnings.push(`${name}: homepage metadata is missing`)
  if (manifest.publishConfig?.access !== 'public') {
    warnings.push(`${name}: publishConfig.access is not "public"`)
  }
}

if (published === 0) failures.push('no published package manifests were found')

if (warnings.length > 0) {
  console.warn('supply-chain: metadata warnings')
  for (const warning of warnings) console.warn(`  - ${warning}`)
}

if (failures.length > 0) {
  console.error('supply-chain: verification failed')
  for (const failure of failures) console.error(`  - ${failure}`)
  process.exit(1)
}

console.log(`supply-chain: ${published} published manifests use registry specs only`)
