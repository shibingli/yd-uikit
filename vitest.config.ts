import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vitest/config'

/*
 * Root test configuration. Unit tests cover the framework-neutral core plus Vue SFCs.
 * 根测试配置。单元测试覆盖框架无关核心与 Vue SFC。
 */
export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./packages/vue/src', import.meta.url)),
      '@yd-uikit/headless': fileURLToPath(new URL('./packages/headless/src/index.ts', import.meta.url)),
      '@yd-uikit/icons': fileURLToPath(new URL('./packages/icons/src/index.ts', import.meta.url)),
      '@yd-uikit/tokens': fileURLToPath(new URL('./packages/tokens/src/index.ts', import.meta.url)),
      '@yd-uikit/vue': fileURLToPath(new URL('./packages/vue/src/index.ts', import.meta.url)),
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./test/setup.ts'],
    include: ['packages/**/*.test.ts', 'packages/**/*.test.tsx'],
    css: false,
    restoreMocks: true,
    testTimeout: 15000,
  },
})