/// <reference types="vite/client" />

declare module '*.vue' {
  import type { DefineComponent } from 'vue'

  // SFC module shim for TypeScript and vue-tsc. | TypeScript 与 vue-tsc 的 SFC 模块声明。
  const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>
  export default component
}

/*
 * BaklavaJS publishes an ESM build under dist/esm but has no exports map, so Node ESM
 * resolves the CJS main entry and cannot link its named exports. The flow entry imports
 * the ESM file directly and reuses the official declarations from the package root.
 * BaklavaJS 在 dist/esm 提供 ESM 构建但无 exports 映射，Node ESM 会解析 CJS 主入口，
 * 无法链接命名导出。flow 入口直接导入 ESM 文件，并复用包根的类型声明。
 */
declare module 'baklavajs/dist/esm/index.js' {
  export * from 'baklavajs'
}

declare module '*.css'