import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import dts from 'vite-plugin-dts'

/*
 * Library build with separate entries so BaklavaJS, Markdown and A2UI code stay optional.
 * 多入口库构建，使 BaklavaJS、Markdown 与 A2UI 代码保持可选、可按需加载。
 */
export default defineConfig({
  plugins: [
    vue(),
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
    lib: {
      entry: {
        index: fileURLToPath(new URL('./src/index.ts', import.meta.url)),
        flow: fileURLToPath(new URL('./src/flow/index.ts', import.meta.url)),
        a2ui: fileURLToPath(new URL('./src/a2ui/index.ts', import.meta.url)),
        markdown: fileURLToPath(new URL('./src/markdown/index.ts', import.meta.url)),
        resolver: fileURLToPath(new URL('./src/resolver/index.ts', import.meta.url)),
      },
      formats: ['es'],
    },
    rollupOptions: {
      external: [
        'vue',
        /^@yd-uikit\//,
        /^@baklavajs\//,
        'baklavajs',
        'baklavajs/dist/esm/index.js',
        'markdown-it',
        'katex',
        'dompurify',
        'highlight.js',
        'mermaid',
      ],
      output: {
        entryFileNames: '[name].js',
        chunkFileNames: 'chunks/[name]-[hash].js',
        assetFileNames: '[name][extname]',
      },
    },
  },
})