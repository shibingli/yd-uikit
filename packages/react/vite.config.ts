import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import dts from 'vite-plugin-dts'

/*
 * React library build with optional A2UI and Markdown entries.
 * React 库构建，A2UI 与 Markdown 为可选入口。
 */
export default defineConfig({
  plugins: [
    react(),
    dts({
      include: ['src'],
      exclude: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
      entryRoot: 'src',
      insertTypesEntry: true,
      clearPureImport: true,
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
        a2ui: fileURLToPath(new URL('./src/a2ui/index.tsx', import.meta.url)),
        markdown: fileURLToPath(new URL('./src/markdown/index.tsx', import.meta.url)),
      },
      formats: ['es'],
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
        entryFileNames: '[name].js',
        chunkFileNames: 'chunks/[name]-[hash].js',
        assetFileNames: '[name][extname]',
      },
    },
  },
})