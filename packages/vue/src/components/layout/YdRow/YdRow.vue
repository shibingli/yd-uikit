<script setup lang="ts">
import { vYdStyle } from '@/directives/ydStyle'
/*
 * 24-column responsive grid row. Columns may reflow at xs/sm/md/lg/xl/2xl.
 * 24 列响应式网格行，列可在 xs/sm/md/lg/xl/2xl 断点重排。
 */
import { computed } from 'vue'

const props = withDefaults(
  defineProps<{
    gutter?: number | string
    rowGutter?: number | string
    align?: 'start' | 'center' | 'end' | 'stretch'
    justify?: 'start' | 'center' | 'end' | 'space-between' | 'space-around'
    as?: string
  }>(),
  {
    gutter: 16,
    rowGutter: 16,
    align: 'stretch',
    justify: 'start',
    as: 'div',
  },
)

const toCss = (value: number | string): string =>
  typeof value === 'number' ? `${value}px` : value
const style = computed(() => ({
  '--yd-row-gap': toCss(props.gutter),
  '--yd-row-row-gap': toCss(props.rowGutter),
  '--yd-row-align': props.align,
  '--yd-row-justify': props.justify,
}))
</script>

<template>
  <component :is="as" class="yd-row" v-yd-style="style">
    <slot />
  </component>
</template>