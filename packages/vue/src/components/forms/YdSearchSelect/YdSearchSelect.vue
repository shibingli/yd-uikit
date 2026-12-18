<script setup lang="ts">
/*
 * Searchable select convenience wrapper; async search is optional.
 * 可检索选择器便捷封装；异步检索可选。
 */
import YdSelect from '../YdSelect/YdSelect.vue'
import type { YdSelectOption } from '../../../types'

defineOptions({ inheritAttrs: false })
defineProps<{ options: YdSelectOption[] }>()
</script>

<template>
  <YdSelect v-bind="$attrs" :options="options" searchable>
    <template v-for="(_, name) in $slots" #[name]="scope">
      <slot :name="name" v-bind="scope" />
    </template>
  </YdSelect>
</template>