import js from '@eslint/js'
import pluginVue from 'eslint-plugin-vue'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import vueParser from 'vue-eslint-parser'

/*
 * Flat ESLint configuration for the YD-UIKit monorepo.
 * YD-UIKit 单仓的扁平 ESLint 配置。
 */
export default [
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '**/coverage/**',
      '.cache/**',
      'scripts/**',
      '**/*.d.ts',
      'apps/**/vite.config.ts',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...pluginVue.configs['flat/recommended'],
  {
    files: ['**/*.{ts,tsx,vue}'],
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
      },
      parser: vueParser,
      parserOptions: {
        parser: tseslint.parser,
        ecmaVersion: 'latest',
        sourceType: 'module',
        extraFileExtensions: ['.vue'],
      },
    },
    rules: {
      'vue/multi-word-component-names': 'off',
      'vue/no-v-html': 'error',
      'vue/require-default-prop': 'off',
      'vue/attributes-order': 'off',
      'vue/max-attributes-per-line': 'off',
      'vue/html-self-closing': 'off',
      'vue/singleline-html-element-content-newline': 'off',
      'vue/multiline-html-element-content-newline': 'off',
      'vue/html-indent': 'off',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.name='eval'], NewExpression[callee.name='Function']",
          message: 'eval/new Function are forbidden by the security baseline. | 安全基线禁止 eval。',
        },
      ],
    },
  },
  {
    files: ['packages/vue/src/**/*.vue', 'packages/react/src/**/*.tsx'],
    rules: {
      // Component internals may use raw elements; product pages must use components.
      // 组件内部允许原生元素；业务页面必须使用组件。
      'vue/no-restricted-html-elements': 'off',
    },
  },
  {
    files: ['**/scripts/**/*.mjs', 'apps/*/public/**/*.js'],
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.browser,
      },
    },
    rules: {
      'no-undef': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { caughtErrors: 'none' }],
    },
  },
  {
    files: ['apps/**/*.{ts,vue,tsx}'],
    rules: {
      'vue/no-restricted-html-elements': [
        'error',
        { element: 'button', message: 'Use YdButton from @yd-uikit/vue instead.' },
        { element: 'input', message: 'Use YdInput from @yd-uikit/vue instead.' },
        { element: 'select', message: 'Use YdSelect from @yd-uikit/vue instead.' },
        { element: 'textarea', message: 'Use YdTextarea from @yd-uikit/vue instead.' },
      ],
    },
  },
]