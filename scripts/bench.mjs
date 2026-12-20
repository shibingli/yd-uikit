#!/usr/bin/env node
/*
 * Reproducible benchmark suite for framework-neutral YD-UIKit dist modules.
 * 面向 YD-UIKit 框架无关 dist 模块的可复现基准套件。
 *
 * Run `pnpm build:lib` first, then `pnpm bench` (or `node --expose-gc scripts/bench.mjs`).
 * Add `--json` for machine-readable output.
 * 先运行 `pnpm build:lib`，再运行 `pnpm bench`（或 `node --expose-gc scripts/bench.mjs`）。
 * 使用 `--json` 获取机器可读输出。
 *
 * This is an informational benchmark: it has no pass/fail thresholds and only exits
 * non-zero for setup or unexpected runtime errors.
 * 本基准仅用于参考：不设通过/失败阈值，仅在环境准备或意外运行错误时返回非零。
 */
import { existsSync } from 'node:fs'
import os from 'node:os'
import process from 'node:process'
import { performance } from 'node:perf_hooks'
import { fileURLToPath } from 'node:url'

const JSON_OUTPUT = process.argv.includes('--json')
const ROOT_URL = new URL('../', import.meta.url)
const NUMBER_FORMAT = new Intl.NumberFormat('en-US')

const DIST_ENTRIES = [
  ['headless', new URL('packages/headless/dist/index.js', ROOT_URL)],
  ['icons', new URL('packages/icons/dist/index.js', ROOT_URL)],
  ['vue', new URL('packages/vue/dist/index.js', ROOT_URL)],
  ['vue-resolver', new URL('packages/vue/dist/resolver.js', ROOT_URL)],
]

const missingDist = DIST_ENTRIES.filter(([, url]) => !existsSync(url)).map(
  ([name, url]) => `${name}: ${fileURLToPath(url)}`,
)
if (missingDist.length > 0) {
  console.error('Missing built dist output:')
  for (const entry of missingDist) console.error(`  - ${entry}`)
  console.error('Run `pnpm build:lib` before `pnpm bench`.')
  process.exit(1)
}

/*
 * The main Vue entry imports `vue` and component code, so only its neutral resolver is loaded.
 * Vue 主入口会导入 `vue` 与组件代码，因此这里只加载其中框架无关的 resolver 模块。
 */
const headless = await import(new URL('packages/headless/dist/index.js', ROOT_URL).href)
const icons = await import(new URL('packages/icons/dist/index.js', ROOT_URL).href)
const vueResolver = await import(new URL('packages/vue/dist/resolver.js', ROOT_URL).href)

const gcAvailable = typeof globalThis.gc === 'function'

// Force a major collection so heap deltas describe retained state rather than garbage. | 强制执行主回收，使堆增量描述保留状态而不是垃圾对象。
function collectHeap() {
  if (gcAvailable) {
    globalThis.gc()
    globalThis.gc()
  }
  return process.memoryUsage().heapUsed
}

const benchmarkRows = []
// Retain each benchmark's last output so heap deltas include its footprint. | 保留每个基准的最后输出，使堆增量包含其占用。
const retainedResults = []

function round(value, digits) {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function percentile(sorted, ratio) {
  if (sorted.length === 0) return 0
  const position = (sorted.length - 1) * ratio
  const lower = Math.floor(position)
  const upper = Math.ceil(position)
  if (lower === upper) return sorted[lower]
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower)
}

function summarize(spec, samples, heapBefore, heapAfter, keep) {
  const sorted = [...samples].sort((left, right) => left - right)
  const batchSize = spec.batchSize ?? 1
  const medianMs = percentile(sorted, 0.5)
  const p95Ms = percentile(sorted, 0.95)
  const row = {
    group: spec.group,
    name: spec.name,
    case: spec.caseName,
    note: spec.note ?? '',
    warmup: spec.warmup ?? 0,
    iterations: spec.iterations,
    batchSize,
    totalOperations: spec.iterations * batchSize,
    medianMs: round(medianMs, 6),
    p95Ms: round(p95Ms, 6),
    medianMsPerOperation: round(medianMs / batchSize, 9),
    heapDeltaBytes: heapAfter - heapBefore,
    heapBeforeBytes: heapBefore,
    heapAfterBytes: heapAfter,
    meta: spec.meta ?? null,
  }
  benchmarkRows.push(row)
  retainedResults.push(keep)
  return row
}

function measureSync(spec) {
  // Warmup results are discarded so the heap baseline only reflects setup. | 预热结果直接丢弃，使堆基线只反映准备数据。
  for (let index = 0; index < (spec.warmup ?? 0); index += 1) spec.run(index)
  const heapBefore = collectHeap()
  const samples = new Array(spec.iterations)
  let last
  for (let index = 0; index < spec.iterations; index += 1) {
    const started = performance.now()
    last = spec.run(index)
    samples[index] = performance.now() - started
  }
  const heapAfter = collectHeap()
  return summarize(spec, samples, heapBefore, heapAfter, last)
}

async function measureAsync(spec) {
  // Warmup results are discarded so the heap baseline only reflects setup. | 预热结果直接丢弃，使堆基线只反映准备数据。
  for (let index = 0; index < (spec.warmup ?? 0); index += 1) await spec.run(index)
  const heapBefore = collectHeap()
  const samples = new Array(spec.iterations)
  let last
  for (let index = 0; index < spec.iterations; index += 1) {
    const started = performance.now()
    last = await spec.run(index)
    samples[index] = performance.now() - started
  }
  const heapAfter = collectHeap()
  return summarize(spec, samples, heapBefore, heapAfter, last)
}

function benchVirtualizer() {
  const viewportSize = 800
  const rangeBatch = 100
  for (const count of [1_000, 10_000, 100_000]) {
    for (const mode of ['fixed', 'dynamic']) {
      const options =
        mode === 'fixed'
          ? { count, estimateSize: 48, overscan: 4 }
          : { count, estimateSize: (index) => 36 + (index % 5) * 12, overscan: 4 }
      const virtualizer = headless.createVirtualizer(options)
      virtualizer.setViewportSize(viewportSize)
      // Build estimated prefix sums outside the measured range. | 在测量区间外构建估算前缀和。
      const totalSize = virtualizer.getTotalSize()
      const initialItems = virtualizer.getVirtualItems()
      if (initialItems.length === 0) {
        throw new Error(`Virtualizer returned no items for ${count}/${mode}.`)
      }
      const scrollable = Math.max(1, Math.floor(totalSize - viewportSize))
      measureSync({
        group: 'Virtualizer',
        name: 'getVirtualItems',
        caseName: `${NUMBER_FORMAT.format(count)} items · ${mode} ${
          mode === 'fixed' ? '48 px' : 'estimate'
        }`,
        warmup: 10,
        iterations: 50,
        batchSize: rangeBatch,
        note: `${NUMBER_FORMAT.format(rangeBatch)} range queries/iter; setup excluded`,
        meta: { count, mode, viewportPx: viewportSize },
        run: (iteration) => {
          let items = initialItems
          for (let index = 0; index < rangeBatch; index += 1) {
            const step = iteration * rangeBatch + index
            virtualizer.setScrollOffset((step * 7919) % scrollable)
            items = virtualizer.getVirtualItems()
          }
          return items
        },
      })
    }
  }
}

function benchFuzzy() {
  const labelCount = 10_000
  const labels = Array.from({ length: labelCount }, (_, index) =>
    index % 2 === 0 ? `User settings item ${index}` : `Billing report row ${index}`,
  )
  const getText = (label) => label
  const matches = headless.filterFuzzy(labels, 'user settings', getText)
  if (matches.length === 0) throw new Error('Fuzzy benchmark produced no matches.')
  measureSync({
    group: 'Fuzzy filter',
    name: 'filterFuzzy',
    caseName: `${NUMBER_FORMAT.format(labelCount)} labels · query "user settings"`,
    warmup: 3,
    iterations: 15,
    note: `${NUMBER_FORMAT.format(labelCount)} labels/iter`,
    meta: { labels: labelCount, query: 'user settings', matches: matches.length },
    run: () => headless.filterFuzzy(labels, 'user settings', getText),
  })
}

function benchPagination() {
  const totalItems = 1_000_000
  const pageSize = 50
  const windowSize = 9
  const callsPerIteration = 1_000
  const pageCount = headless.getPageCount(totalItems, pageSize)
  const sampleItems = headless.buildPaginationItems({
    page: 10_000,
    pageCount,
    siblingCount: 1,
    boundaryCount: 1,
  })
  const sampleWindow = headless.getPageWindow(10_000, pageCount, windowSize)
  if (pageCount !== 20_000 || sampleItems.length === 0 || sampleWindow.length !== windowSize) {
    throw new Error('Pagination benchmark inputs produced unexpected output.')
  }
  measureSync({
    group: 'Pagination',
    name: 'buildPaginationItems + getPageWindow',
    caseName: `${NUMBER_FORMAT.format(totalItems)} items · ${pageSize} per page`,
    warmup: 5,
    iterations: 50,
    batchSize: callsPerIteration,
    note: `${NUMBER_FORMAT.format(callsPerIteration)} page windows/iter · ${NUMBER_FORMAT.format(
      pageCount,
    )} pages`,
    meta: { totalItems, pageSize, pageCount, windowSize },
    run: (iteration) => {
      let lastWindow = sampleWindow
      for (let index = 0; index < callsPerIteration; index += 1) {
        const page = 1 + ((iteration * callsPerIteration + index) % pageCount)
        const items = headless.buildPaginationItems({
          page,
          pageCount,
          siblingCount: 1,
          boundaryCount: 1,
        })
        if (items.length === 0) throw new Error('Pagination benchmark produced no items.')
        lastWindow = headless.getPageWindow(page, pageCount, windowSize)
      }
      return lastWindow
    },
  })
}

function createWorkflowNodes(count) {
  const nodes = []
  for (let index = 0; index < count; index += 1) {
    const type = index === 0 ? 'start' : index === count - 1 ? 'end' : 'action'
    nodes.push({
      id: `n${index}`,
      type,
      title: `Node ${index}`,
      position: { x: (index % 20) * 260, y: Math.floor(index / 20) * 140 },
      config: type === 'action' ? { name: `No-op ${index}`, params: '{}' } : {},
    })
  }
  return nodes
}

function createDenseWorkflowGraph() {
  const nodes = createWorkflowNodes(500)
  const edges = []
  let edgeId = 0
  // Offsets 1-4 produce 1,990 unique forward edges; ten offset-5 edges reach 2,000. | 偏移 1-4 生成 1,990 条唯一前向边；再补 10 条偏移 5 的边达到 2,000 条。
  for (const offset of [1, 2, 3, 4]) {
    for (let index = 0; index + offset < nodes.length; index += 1) {
      edges.push({
        id: `e${edgeId++}`,
        source: `n${index}`,
        sourcePort: 'out',
        target: `n${index + offset}`,
        targetPort: 'in',
      })
    }
  }
  for (let index = 0; index < 10; index += 1) {
    edges.push({
      id: `e${edgeId++}`,
      source: `n${index}`,
      sourcePort: 'out',
      target: `n${index + 5}`,
      targetPort: 'in',
    })
  }
  return { version: 1, id: 'bench-dense', name: 'Dense benchmark graph', nodes, edges }
}

function createChainWorkflowGraph() {
  const nodes = createWorkflowNodes(500)
  const edges = nodes.slice(1).map((node, index) => ({
    id: `c${index}`,
    source: `n${index}`,
    sourcePort: 'out',
    target: node.id,
    targetPort: 'in',
  }))
  return { version: 1, id: 'bench-chain', name: 'Chain benchmark graph', nodes, edges }
}

function benchWorkflowValidation() {
  const graph = createDenseWorkflowGraph()
  const issues = headless.validateWorkflowGraph(graph)
  const errors = issues.filter((issue) => issue.severity === 'error')
  if (errors.length > 0) {
    throw new Error(`Workflow validation benchmark graph is invalid: ${errors[0].code}`)
  }
  measureSync({
    group: 'Workflow',
    name: 'validateWorkflowGraph',
    caseName: '500 nodes · 2,000 edges',
    warmup: 3,
    iterations: 20,
    note: 'full structural validation/iter',
    meta: {
      nodes: graph.nodes.length,
      edges: graph.edges.length,
      errors: errors.length,
      findings: issues.length,
    },
    run: () => headless.validateWorkflowGraph(graph),
  })
}

async function benchWorkflowRun() {
  const graph = createChainWorkflowGraph()
  const executor = () => ({ status: 'success', output: { ok: true } })
  const check = await headless.runWorkflowGraph(graph, { executor, maxParallel: 1 })
  if (check.status !== 'success' || Object.keys(check.nodes).length !== graph.nodes.length) {
    throw new Error('Workflow run benchmark did not execute every node successfully.')
  }
  await measureAsync({
    group: 'Workflow',
    name: 'runWorkflowGraph',
    caseName: '500 nodes · no-op executor',
    warmup: 2,
    iterations: 10,
    note: 'sequential chain · no-op executor/iter',
    meta: { nodes: graph.nodes.length, edges: graph.edges.length, maxParallel: 1 },
    run: () => headless.runWorkflowGraph(graph, { executor, maxParallel: 1 }),
  })
}

const A2UI_SURFACE_ID = 'bench-surface'
const A2UI_COMPONENT_COUNT = 2_000
const A2UI_TEMPLATE_ITEMS = 1_000

function createA2uiMessage() {
  const components = [
    {
      id: 'root',
      component: 'List',
      children: { componentId: 'item', path: '/items' },
    },
    { id: 'item', component: 'Text', text: { '@path': 'label' } },
  ]
  for (let index = 2; index < A2UI_COMPONENT_COUNT; index += 1) {
    components.push({ id: `text-${index}`, component: 'Text', text: `Label ${index}` })
  }
  return {
    version: '1.0',
    createSurface: {
      surfaceId: A2UI_SURFACE_ID,
      catalogId: 'basic',
      components,
      dataModel: {
        items: Array.from({ length: A2UI_TEMPLATE_ITEMS }, (_, index) => ({
          label: `Item ${index}`,
        })),
      },
    },
  }
}

function benchA2ui() {
  const message = createA2uiMessage()
  const template = { componentId: 'item', path: '/items' }
  const checkStore = headless.createA2uiStore()
  const checkResult = checkStore.process(message)
  const checkSurface = checkStore.getSurface(A2UI_SURFACE_ID)
  const checkRefs = checkSurface ? checkStore.childRefs(checkSurface, template) : []
  if (
    checkResult.errors.length > 0 ||
    !checkSurface ||
    checkSurface.components.size !== A2UI_COMPONENT_COUNT ||
    checkRefs.length !== A2UI_TEMPLATE_ITEMS
  ) {
    throw new Error('A2UI benchmark inputs produced unexpected output.')
  }
  measureSync({
    group: 'A2UI',
    name: 'process createSurface',
    caseName: `${NUMBER_FORMAT.format(A2UI_COMPONENT_COUNT)} components · ${NUMBER_FORMAT.format(
      A2UI_TEMPLATE_ITEMS,
    )} template items`,
    warmup: 2,
    iterations: 10,
    note: 'fresh store/iter · data model included',
    meta: {
      components: A2UI_COMPONENT_COUNT,
      templateItems: A2UI_TEMPLATE_ITEMS,
      refs: checkRefs.length,
    },
    run: () => {
      const store = headless.createA2uiStore()
      const result = store.process(message)
      if (result.errors.length > 0) throw new Error(result.errors[0])
      return { store, result }
    },
  })

  const refsStore = headless.createA2uiStore()
  refsStore.process(message)
  const surface = refsStore.getSurface(A2UI_SURFACE_ID)
  if (!surface) throw new Error('A2UI refs benchmark surface was not created.')
  measureSync({
    group: 'A2UI',
    name: 'childRefs template expansion',
    caseName: `${NUMBER_FORMAT.format(A2UI_TEMPLATE_ITEMS)} template items`,
    warmup: 20,
    iterations: 200,
    note: `${NUMBER_FORMAT.format(A2UI_TEMPLATE_ITEMS)} refs/iter`,
    meta: { templateItems: A2UI_TEMPLATE_ITEMS, refs: checkRefs.length },
    run: () => refsStore.childRefs(surface, template),
  })
}

function benchIcons() {
  const iconName = 'search'
  const callsPerIteration = 10_000
  const renderOptions = { size: 16, strokeWidth: 2 }
  if (!icons.getYdIcon(iconName) || !icons.renderYdIcon(iconName, renderOptions)) {
    throw new Error(`Icon benchmark icon "${iconName}" is unavailable.`)
  }
  measureSync({
    group: 'Icons',
    name: 'getYdIcon',
    caseName: `"${iconName}" · ${NUMBER_FORMAT.format(callsPerIteration)} lookups/iter`,
    warmup: 2,
    iterations: 10,
    batchSize: callsPerIteration,
    note: `${NUMBER_FORMAT.format(callsPerIteration)} lookups/iteration`,
    meta: { icon: iconName },
    run: () => {
      let last = null
      for (let index = 0; index < callsPerIteration; index += 1) {
        last = icons.getYdIcon(iconName)
      }
      return last
    },
  })
  measureSync({
    group: 'Icons',
    name: 'renderYdIcon',
    caseName: `"${iconName}" · ${NUMBER_FORMAT.format(callsPerIteration)} renders/iter`,
    warmup: 2,
    iterations: 10,
    batchSize: callsPerIteration,
    note: `${NUMBER_FORMAT.format(callsPerIteration)} renders/iteration`,
    meta: { icon: iconName, size: renderOptions.size },
    run: () => {
      let last = null
      for (let index = 0; index < callsPerIteration; index += 1) {
        last = icons.renderYdIcon(iconName, renderOptions)
      }
      return last
    },
  })
}

function benchVueResolver() {
  const callsPerIteration = 10_000
  const names = [
    'YdButton',
    'YdTable',
    'YdWorkflowDesigner',
    'YdA2uiRenderer',
    'YdMarkdownRenderer',
    'PlainWidget',
  ]
  const sample = vueResolver.YdResolver('YdButton')
  if (!sample || sample.name !== 'YdButton' || sample.from !== '@yd-uikit/vue') {
    throw new Error('Vue resolver benchmark returned an unexpected mapping.')
  }
  measureSync({
    group: 'Vue resolver',
    name: 'YdResolver',
    caseName: `${NUMBER_FORMAT.format(callsPerIteration)} lookups/iter · ${names.length} names`,
    warmup: 2,
    iterations: 10,
    batchSize: callsPerIteration,
    note: 'framework-neutral resolver · no Vue runtime',
    meta: { names },
    run: () => {
      let last = null
      for (let index = 0; index < callsPerIteration; index += 1) {
        last = vueResolver.YdResolver(names[index % names.length])
      }
      return last
    },
  })
}

function benchChatParser() {
  const payloadsPerIteration = 1_000
  const iterations = 100
  const payloads = Array.from({ length: payloadsPerIteration }, (_, index) =>
    JSON.stringify({ choices: [{ delta: { content: `token-${index}` } }] }),
  )
  const sample = headless.defaultChatStreamParser(payloads[0])
  if (!sample || Array.isArray(sample) || sample.type !== 'delta') {
    throw new Error('Chat parser benchmark payload did not parse into a delta event.')
  }
  measureSync({
    group: 'Chat stream',
    name: 'defaultChatStreamParser',
    caseName: `SSE JSON deltas · ${NUMBER_FORMAT.format(payloadsPerIteration)} payloads/iter`,
    warmup: 5,
    iterations,
    batchSize: payloadsPerIteration,
    note: `${NUMBER_FORMAT.format(
      payloadsPerIteration * iterations,
    )} measured payload parses · no network`,
    meta: { format: 'SSE JSON delta', payloadsPerIteration, measuredPayloads: 100_000 },
    run: () => {
      const events = new Array(payloadsPerIteration)
      for (let index = 0; index < payloadsPerIteration; index += 1) {
        events[index] = headless.defaultChatStreamParser(payloads[index])
      }
      return events
    },
  })
}

function formatMs(value) {
  if (value >= 1_000) return value.toFixed(0)
  if (value >= 100) return value.toFixed(1)
  if (value >= 1) return value.toFixed(2)
  if (value >= 0.01) return value.toFixed(3)
  return value.toFixed(4)
}

function formatBytes(bytes, signed = true) {
  const sign = signed ? (bytes > 0 ? '+' : bytes < 0 ? '-' : '') : ''
  const absolute = Math.abs(bytes)
  if (absolute >= 1024 ** 3) return `${sign}${(absolute / 1024 ** 3).toFixed(1)} GiB`
  if (absolute >= 1024 ** 2) return `${sign}${(absolute / 1024 ** 2).toFixed(2)} MiB`
  if (absolute >= 1024) return `${sign}${(absolute / 1024).toFixed(1)} KiB`
  return `${sign}${absolute} B`
}

function formatIterations(row) {
  const base = `${NUMBER_FORMAT.format(row.iterations)}`
  const batch = row.batchSize > 1 ? ` × ${NUMBER_FORMAT.format(row.batchSize)}` : ''
  return `${base}${batch} (warmup ${NUMBER_FORMAT.format(row.warmup)})`
}

function escapeCell(value) {
  return String(value).replace(/\|/g, '\\|')
}

function renderMarkdown(report) {
  const lines = [
    '# YD-UIKit benchmark results',
    '',
    '## Environment',
    '',
    `- Node: \`${report.environment.node}\``,
    `- Platform: \`${report.environment.platform} ${report.environment.arch}\` (${report.environment.release})`,
    `- CPU: ${report.environment.cpu} (${report.environment.cpuCores} logical cores)`,
    `- Total memory: ${formatBytes(report.environment.totalMemoryBytes, false)}`,
    `- Heap measurement: ${report.environment.heapMeasurement}`,
    `- Total benchmark wall time: ${formatMs(report.wallTimeMs)} ms`,
    '',
    '| Benchmark | Case | Iterations | Median (ms) | p95 (ms) | Heap Δ | Notes |',
    '| --- | --- | ---: | ---: | ---: | ---: | --- |',
  ]
  for (const row of report.benchmarks) {
    lines.push(
      `| ${escapeCell(`${row.group} · ${row.name}`)} | ${escapeCell(row.case)} | ${formatIterations(
        row,
      )} | ${formatMs(row.medianMs)} | ${formatMs(row.p95Ms)} | ${formatBytes(
        row.heapDeltaBytes,
      )} | ${escapeCell(row.note)} |`,
    )
  }
  lines.push(
    '',
    '_Informational only — no thresholds are enforced. Heap Δ is retained heap after forced GC when `--expose-gc` is available; otherwise GC is not forced. Negative values mean the run released more setup memory than it retained (GC/cache noise)._',
    '',
  )
  return lines.join('\n')
}

async function main() {
  const startedAt = performance.now()
  benchVirtualizer()
  benchFuzzy()
  benchPagination()
  benchWorkflowValidation()
  await benchWorkflowRun()
  benchA2ui()
  benchIcons()
  benchVueResolver()
  benchChatParser()
  const wallTimeMs = performance.now() - startedAt

  const environment = {
    node: process.version,
    platform: os.platform(),
    arch: os.arch(),
    release: os.release(),
    cpu: os.cpus()[0]?.model?.trim() || 'unknown',
    cpuCores: os.cpus().length,
    totalMemoryBytes: os.totalmem(),
    gcForced: gcAvailable,
    heapMeasurement: gcAvailable
      ? 'retained heap delta after forced GC'
      : 'retained heap delta without forced GC (run with --expose-gc for stable values)',
  }
  const report = {
    schemaVersion: 1,
    environment,
    wallTimeMs: round(wallTimeMs, 3),
    benchmarks: benchmarkRows,
  }

  if (JSON_OUTPUT) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
  } else {
    process.stdout.write(renderMarkdown(report))
  }
}

main().catch((error) => {
  console.error('Benchmark failed unexpectedly:')
  console.error(error)
  process.exitCode = 1
})
