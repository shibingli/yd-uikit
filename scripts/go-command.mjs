import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

/*
 * Cross-platform Go command runner for the workflow-script runtime. Every command runs with
 * CGO_ENABLED=0 inside the service directory, without a shell, and inherits stdio so package
 * scripts and CI show the toolchain output verbatim.
 * 工作流脚本运行时的跨平台 Go 命令运行器。所有命令都在服务目录内以 CGO_ENABLED=0 执行，
 * 不经过 shell，并继承标准输入输出，使包脚本与 CI 原样展示工具链输出。
 */
export const repoRoot = resolve(import.meta.dirname, '..')
export const serviceDir = resolve(repoRoot, 'services/workflow-script-runtime')
export const goExecutable = process.platform === 'win32' ? 'go.exe' : 'go'
export const buildOutput = resolve(
  repoRoot,
  '.cache',
  `go-workflow-script-runtime${process.platform === 'win32' ? '.exe' : ''}`,
)

export const goMissingMessage =
  'go: Go toolchain not found on PATH. Install Go 1.27 or newer and retry.'

/*
 * Copies the environment and forces cgo off so a local shell setting cannot weaken the
 * pure-Go contract.
 * 复制环境变量并强制关闭 cgo，防止本地 shell 设置削弱纯 Go 契约。
 */
export function createGoEnv(baseEnv = process.env) {
  return { ...baseEnv, CGO_ENABLED: '0' }
}

/*
 * Runs the Go executable without a shell. ENOENT maps to 127 so callers can distinguish a
 * missing toolchain; any other spawn error, signal or null status maps to a nonzero code.
 * 不经过 shell 运行 Go 可执行文件。ENOENT 映射为 127，便于调用方区分缺少工具链；
 * 其他启动错误、信号或空状态码均映射为非零状态码。
 */
export function runGo(args, { cwd = serviceDir, stdio = 'inherit' } = {}) {
  const result = spawnSync(goExecutable, args, {
    cwd,
    env: createGoEnv(),
    stdio,
    shell: false,
    encoding: 'utf8',
  })
  const status = result.error ? (result.error.code === 'ENOENT' ? 127 : 1) : (result.status ?? 1)
  return { ...result, status }
}

export function isGoMissing(result) {
  return result.error?.code === 'ENOENT'
}

/*
 * Runs one Go command and exits with its status when it fails, forwarding buffered output
 * first so failures are diagnosable in CI logs.
 * 运行单个 Go 命令，失败时以其状态码退出；退出前转发已缓冲的输出，便于在 CI 日志中诊断。
 */
function runOrExit(args, options) {
  const result = runGo(args, options)
  if (isGoMissing(result)) {
    console.error(goMissingMessage)
    process.exit(127)
  }
  if (result.error) {
    console.error(`go: failed to start the Go toolchain: ${result.error.message}`)
    process.exit(1)
  }
  if (result.status !== 0) {
    if (result.stdout) process.stdout.write(result.stdout)
    if (result.stderr) process.stderr.write(result.stderr)
    process.exit(result.status)
  }
  return result
}

function ensureServiceReady() {
  if (!existsSync(serviceDir)) {
    console.error(`go: service directory not found: ${serviceDir}`)
    return false
  }
  if (!existsSync(resolve(serviceDir, 'go.mod'))) {
    console.error(`go: go.mod not found in ${serviceDir}`)
    return false
  }
  return true
}

/*
 * `go build -o <file> ./...` cannot target a file when the module also contains library
 * packages, so resolve main packages first and build the first one deterministically.
 * 当模块同时包含库包时，`go build -o <file> ./...` 无法写入单个文件，因此先解析主包，
 * 并按确定顺序构建第一个主包。
 */
function listMainPackages() {
  const result = runOrExit(
    ['list', '-f', '{{if eq .Name "main"}}{{.ImportPath}}{{end}}', './...'],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  )
  return [
    ...new Set(
      (result.stdout ?? '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0),
    ),
  ]
}

function build() {
  const mainPackages = listMainPackages()
  if (mainPackages.length === 0) {
    console.error(`go: no main package found in ${serviceDir}; expected a package declared main`)
    process.exit(1)
  }
  const [target, ...others] = mainPackages
  if (others.length > 0) {
    console.warn(
      `go: multiple main packages found; building ${target} and skipping ${others.join(', ')}`,
    )
  }
  mkdirSync(dirname(buildOutput), { recursive: true })
  runOrExit(['build', '-trimpath', '-o', buildOutput, target])
  console.log(`go: built ${buildOutput}`)
}

/*
 * Full verification order: vet, test, build. Each step stops the chain on failure.
 * 完整验证顺序：vet、test、build。任一步失败即终止后续步骤。
 */
function verify() {
  runOrExit(['vet', './...'])
  runOrExit(['test', './...'])
  build()
  console.log('go: verify passed (vet, test, build)')
}

const commands = {
  test: () => runOrExit(['test', './...']),
  vet: () => runOrExit(['vet', './...']),
  bench: () => runOrExit(['test', '-run', '^$', '-bench', '.', '-benchmem', './...']),
  build,
  verify,
}

function main() {
  if (!ensureServiceReady()) process.exit(1)
  const command = process.argv[2] ?? ''
  if (!Object.hasOwn(commands, command)) {
    console.error(`go: unknown command "${command}"`)
    console.error('usage: node scripts/go-command.mjs <test|vet|bench|build|verify>')
    process.exit(2)
  }
  commands[command]()
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : ''
if (invokedPath === import.meta.url) main()
