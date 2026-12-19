import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import dts from 'vite-plugin-dts'

/*
 * Library build with separate entries so BaklavaJS, Markdown and A2UI code stay optional.
 * The `cjs` mode is a second pass that writes `.cjs` files, keeps the ESM output and bundles
 * BaklavaJS (an ESM-only graph in this package) so `require('@yd-uikit/vue/flow')` never
 * reaches a runtime ESM require. Declarations are emitted once by the first pass.
 * 多入口库构建，使 BaklavaJS、Markdown 与 A2UI 代码保持可选、可按需加载。
 * `cjs` 模式为第二遍构建，输出 `.cjs`、保留 ESM 产物，并内联本包使用的 ESM-only
 * BaklavaJS 依赖图，避免 `require('@yd-uikit/vue/flow')` 在运行时触发 ESM require。
 * 声明文件仅由第一遍构建生成。
 */
export default defineConfig(({ mode }) => {
  const cjs = mode === 'cjs'
  const baklavaExternals = [/^@baklavajs\//, 'baklavajs', 'baklavajs/dist/esm/index.js']

  return {
    plugins: [
      vue(),
      ...(cjs
        ? []
        : [
            dts({
              include: ['src'],
              exclude: ['src/**/*.test.ts'],
              entryRoot: 'src',
              insertTypesEntry: true,
              clearPureImport: true,
              copyDtsFiles: true,
              compilerOptions: { declarationMap: false },
              aliasesExclude: [/^@yd-uikit\//],
            }),
          ]),
    ],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    build: {
      target: 'es2022',
      sourcemap: false,
      cssCodeSplit: false,
      emptyOutDir: !cjs,
      lib: {
        entry: {
          index: fileURLToPath(new URL('./src/index.ts', import.meta.url)),
          flow: fileURLToPath(new URL('./src/flow/index.ts', import.meta.url)),
          a2ui: fileURLToPath(new URL('./src/a2ui/index.ts', import.meta.url)),
          markdown: fileURLToPath(new URL('./src/markdown/index.ts', import.meta.url)),
          resolver: fileURLToPath(new URL('./src/resolver/index.ts', import.meta.url)),
        },
        formats: cjs ? ['cjs'] : ['es'],
      },
      rollupOptions: {
        external: [
          'vue',
          /^@yd-uikit\//,
          ...(cjs ? [] : baklavaExternals),
          'markdown-it',
          'katex',
          'dompurify',
          'highlight.js',
          'mermaid',
        ],
        output: {
          ...(cjs ? { exports: 'named' as const } : {}),
          entryFileNames: cjs ? '[name].cjs' : '[name].js',
          chunkFileNames: cjs ? 'chunks/[name]-[hash].cjs' : 'chunks/[name]-[hash].js',
          assetFileNames: '[name][extname]',
        },
      },
    },
  }
})