/// <reference types="vite/client" />

declare module '*.vue' {
  import type { DefineComponent } from 'vue'

  // SFC module shim for TypeScript and vue-tsc. | TypeScript 与 vue-tsc 的 SFC 模块声明。
  const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>
  export default component
}

declare module '*.css'