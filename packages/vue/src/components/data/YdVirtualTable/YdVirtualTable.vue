<script setup lang="ts">
/*
 * High-performance table entry: always virtualizes rows, forwards every slot.
 * 高性能表格入口：始终虚拟化行，并透传全部插槽。
 */
import YdTable from '../YdTable/YdTable.vue'
import type { YdTableColumn } from '../../../types'

defineOptions({ inheritAttrs: false })
withDefaults(
  defineProps<{
    columns: YdTableColumn<Record<string, unknown>>[]
    rows: Record<string, unknown>[]
    height?: string | number
    rowHeight?: number
  }>(),
  {
    height: '26rem',
    rowHeight: 40,
  },
)
</script>

<template>
  <YdTable
    v-bind="$attrs"
    :columns="columns"
    :rows="rows"
    virtual
    :height="height"
    :row-height="rowHeight"
  >
    <template v-for="(_, name) in $slots" #[name]="scope">
      <slot :name="name" v-bind="scope" />
    </template>
  </YdTable>
</template>