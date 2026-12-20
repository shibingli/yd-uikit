import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import dts from 'vite-plugin-dts'

/*
 * React library build with optional Flow, A2UI and Markdown entries. The `cjs` mode is a
 * second pass that writes `.cjs` files next to the ESM output; declarations come from the
 * first pass. The core entry never re-exports the workflow designer.
 * React 库构建，Flow、A2UI 与 Markdown 为可选入口。`cjs` 模式为第二遍构建，在 ESM
 * 产物旁输出 `.cjs` 文件；声明文件由第一遍构建生成。核心入口不再重导出工作流设计器。
 */
export default defineConfig(({ mode }) => {
  const cjs = mode === 'cjs'

  return {
    plugins: [
      react(),
      ...(cjs
        ? []
        : [
            dts({
              include: ['src'],
              exclude: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
              entryRoot: 'src',
              insertTypesEntry: true,
              clearPureImport: true,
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
          a2ui: fileURLToPath(new URL('./src/a2ui/index.tsx', import.meta.url)),
          markdown: fileURLToPath(new URL('./src/markdown/index.tsx', import.meta.url)),
        },
        formats: cjs ? ['cjs'] : ['es'],
      },
      rollupOptions: {
        external: [
          'react',
          'react-dom',
          'react/jsx-runtime',
          /^@yd-uikit\//,
          'markdown-it',
          'katex',
          'dompurify',
          'highlight.js',
          'mermaid',
        ],
        output: {
          entryFileNames: cjs ? '[name].cjs' : '[name].js',
          chunkFileNames: cjs ? 'chunks/[name]-[hash].cjs' : 'chunks/[name]-[hash].js',
          assetFileNames: '[name][extname]',
        },
      },
    },
  }
})
