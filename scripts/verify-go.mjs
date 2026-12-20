import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { goMissingMessage, isGoMissing, repoRoot, runGo, serviceDir } from './go-command.mjs'

/*
 * Static and CI gate for the pure-Go workflow-script runtime. It rejects cgo and child process
 * execution, enforces the goja engine dependency, validates seed JSON, then runs vet and tests
 * with CGO_ENABLED=0. `--static-only` skips the Go toolchain so a CI job can run vet and test
 * as separate, visible steps.
 * 纯 Go 工作流脚本运行时的静态与 CI 门禁。拒绝 cgo 与子进程执行，强制使用 goja 引擎依赖，
 * 校验种子 JSON，随后以 CGO_ENABLED=0 运行 vet 与测试。`--static-only` 跳过 Go 工具链，
 * 便于 CI 任务将 vet 与测试作为独立、可见的步骤运行。
 */
const goModPath = join(serviceDir, 'go.mod')
const seedDir = join(serviceDir, 'seed')
const workflowsDir = join(seedDir, 'workflows')
const requiredSeedFiles = ['policy.json', 'functions.json', 'samples.json']
const requiredEngine = 'github.com/dop251/goja'
const workflowSeedMinimum = 2
const skippedDirectories = new Set(['.git', 'node_modules', 'vendor'])

/*
 * Import paths that are never allowed in the sandbox service. net/http stays allowed because
 * the service itself is an HTTP server; outbound-client review belongs in code review rather
 * than in an over-broad static ban.
 * 沙箱服务中永不允许的导入路径。net/http 保持允许，因为服务本身是 HTTP 服务器；
 * 出站客户端审查属于代码评审，不采用过宽的静态禁令。
 */
const forbiddenImports = new Map([
  ['C', 'imports "C", but the service must stay pure Go'],
  ['os/exec', 'imports "os/exec", but child process execution is not allowed'],
  ['plugin', 'imports "plugin", but dynamic plugin loading is not allowed'],
])

/*
 * cgo-backed JavaScript engines and module paths that announce cgo are rejected in favour of
 * the pure-Go goja engine.
 * 拒绝依赖 cgo 的 JavaScript 引擎以及标明 cgo 的模块路径，统一使用纯 Go 的 goja 引擎。
 */
const forbiddenDependencyPattern = /quickjs|v8go|duktape|(?:^|[/_.\s-])cgo(?:$|[/_.\s-])/i
const cgoDirectivePattern = /^\s*\/\/\s*#cgo\b/m

/*
 * Recursively lists files with the given extension, skipping vendor and tool directories.
 * 递归列出指定扩展名的文件，跳过 vendor 与工具目录。
 */
function collectFiles(directory, extension) {
  const files = []
  function walk(current) {
    for (const entry of readdirSync(current)) {
      const path = join(current, entry)
      const stat = statSync(path)
      if (stat.isDirectory()) {
        if (!skippedDirectories.has(entry)) walk(path)
        continue
      }
      if (extname(path).toLowerCase() === extension) files.push(path)
    }
  }
  walk(directory)
  return files
}

/*
 * Extracts import paths from single-line and grouped import declarations. Comments are
 * stripped first so a quoted word in a comment cannot be mistaken for an import.
 * 从单行与分组导入声明中提取导入路径。先去除注释，避免注释中的带引号词被误判为导入。
 */
export function extractGoImports(source) {
  const imports = []
  const collect = (declaration) => {
    const withoutComments = declaration.replace(/\/\/.*$/gm, '')
    for (const match of withoutComments.matchAll(/"([^"\n]+)"/g)) imports.push(match[1])
  }
  for (const match of source.matchAll(/^\s*import\s+(?!\()(.+)$/gm)) collect(match[1])
  for (const match of source.matchAll(/^\s*import\s*\(([\s\S]*?)^\s*\)/gm)) collect(match[1])
  for (const match of source.matchAll(/^\s*import\s*\(([^)\n]*)\)\s*$/gm)) collect(match[1])
  return imports
}

/*
 * Returns module paths declared by require directives in go.mod.
 * 返回 go.mod 中 require 指令声明的模块路径。
 */
export function parseGoModRequires(source) {
  const modules = []
  let inRequireBlock = false
  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.replace(/\/\/.*$/, '').trim()
    if (!line) continue
    if (inRequireBlock) {
      if (line === ')') {
        inRequireBlock = false
        continue
      }
      const [modulePath, version] = line.split(/\s+/)
      if (modulePath && version) modules.push(modulePath)
      continue
    }
    if (/^require\s*\($/.test(line)) {
      inRequireBlock = true
      continue
    }
    const single = line.match(/^require\s+(\S+)\s+\S+$/)
    if (single) modules.push(single[1])
  }
  return modules
}

/*
 * Counts top-level Test, Example and Fuzz functions so the pass line can report a test count
 * even though plain `go test ./...` prints one line per package rather than per test.
 * 统计顶层 Test、Example 与 Fuzz 函数，使通过行能报告测试数量；
 * 因为普通 `go test ./...` 按包输出一行，而非按测试输出。
 */
function countTestFunctions(goSources) {
  let count = 0
  for (const file of goSources) {
    if (!file.path.endsWith('_test.go')) continue
    const pattern = /^\s*func\s+(?:Test|Example|Fuzz)[A-Za-z0-9_]*\s*\(/gm
    count += (file.source.match(pattern) ?? []).length
  }
  return count
}

function checkJsonFile(path, failures) {
  const displayPath = relative(repoRoot, path)
  try {
    JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    failures.push(`${displayPath} is not valid JSON: ${error.message}`)
  }
}

function checkSeeds(failures) {
  if (!existsSync(seedDir)) {
    failures.push('seed directory is missing: seed/')
    return
  }
  for (const name of requiredSeedFiles) {
    const path = join(seedDir, name)
    if (!existsSync(path)) failures.push(`seed file is missing: seed/${name}`)
    else checkJsonFile(path, failures)
  }
  if (!existsSync(workflowsDir)) {
    failures.push('seed workflows directory is missing: seed/workflows/')
    return
  }
  const workflowFiles = collectFiles(workflowsDir, '.json')
  if (workflowFiles.length < workflowSeedMinimum) {
    failures.push(
      `seed/workflows/ must contain at least ${workflowSeedMinimum} JSON files ` +
        `(found ${workflowFiles.length})`,
    )
  }
  for (const path of workflowFiles) checkJsonFile(path, failures)
}

function printFailures(failures) {
  if (failures.length === 0) return
  console.error('go: verification failed:')
  for (const failure of failures) console.error(`  - ${failure}`)
}

function forwardOutput(result) {
  if (result.stdout) process.stdout.write(result.stdout)
  if (result.stderr) process.stderr.write(result.stderr)
}

/*
 * Runs one tooling step, forwards its output, and records a failure instead of exiting so the
 * gate can report every problem in one pass. A missing Go toolchain exits with 127.
 * 运行单个工具链步骤，转发输出并记录失败而不立即退出，使门禁一次报告全部问题。
 * 缺少 Go 工具链时以 127 退出。
 */
function runToolingStep(args, label, failures) {
  const result = runGo(args, { stdio: ['ignore', 'pipe', 'pipe'] })
  if (isGoMissing(result)) {
    printFailures(failures)
    console.error(goMissingMessage)
    process.exit(127)
  }
  forwardOutput(result)
  if (result.error) {
    failures.push(`${label} failed to start: ${result.error.message}`)
  } else if (result.status !== 0) {
    failures.push(`${label} failed with exit code ${result.status}`)
  }
  return result
}

function main() {
  const staticOnly = process.argv.includes('--static-only')
  const failures = []

  if (!existsSync(serviceDir)) {
    console.error(`go: service directory not found: ${serviceDir}`)
    process.exit(1)
  }

  const goFiles = collectFiles(serviceDir, '.go')
  if (goFiles.length === 0) {
    failures.push('no .go files found under services/workflow-script-runtime')
  }
  const goSources = goFiles.map((path) => ({ path, source: readFileSync(path, 'utf8') }))

  for (const file of goSources) {
    const displayPath = relative(repoRoot, file.path)
    for (const importPath of extractGoImports(file.source)) {
      const message = forbiddenImports.get(importPath)
      if (message) failures.push(`${displayPath} ${message}`)
    }
    if (cgoDirectivePattern.test(file.source)) {
      failures.push(`${displayPath} contains a // #cgo directive`)
    }
  }

  const goModExists = existsSync(goModPath)
  if (!goModExists) {
    failures.push('go.mod is missing')
  } else {
    const goModSource = readFileSync(goModPath, 'utf8')
    if (!parseGoModRequires(goModSource).includes(requiredEngine)) {
      failures.push(`go.mod must require ${requiredEngine}`)
    }
    goModSource
      .replace(/\/\/.*$/gm, '')
      .split(/\r?\n/)
      .forEach((line, index) => {
        if (forbiddenDependencyPattern.test(line)) {
          failures.push(`go.mod line ${index + 1} requires a cgo-backed engine: ${line.trim()}`)
        }
      })
  }

  checkSeeds(failures)

  const testCount = countTestFunctions(goSources)
  let testedPackages = 0
  if (!staticOnly && goFiles.length > 0 && goModExists) {
    runToolingStep(['vet', './...'], 'go vet ./...', failures)
    const testResult = runToolingStep(['test', './...'], 'go test ./...', failures)
    if (!testResult.error && testResult.status === 0) {
      testedPackages = (testResult.stdout?.match(/^ok\s+\S+/gm) ?? []).length
    }
  }

  if (failures.length > 0) {
    printFailures(failures)
    process.exit(1)
  }

  if (staticOnly) {
    const functionLabel = testCount === 1 ? 'function' : 'functions'
    console.log(`go: static gate passed (${testCount} test ${functionLabel} discovered)`)
    return
  }

  const details = []
  if (testCount > 0) details.push(`${testCount} ${testCount === 1 ? 'test' : 'tests'}`)
  if (testedPackages > 0) {
    details.push(`${testedPackages} ${testedPackages === 1 ? 'package' : 'packages'}`)
  }
  console.log(`go: verify passed${details.length > 0 ? ` (${details.join(', ')})` : ''}`)
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : ''
if (invokedPath === import.meta.url) main()
