<script setup lang="ts">
/*
 * Breadcrumb trail; the final item is announced as the current page.
 * 面包屑导航；最后一项标记为当前页面。
 */
import { useYdI18n } from '../../../config'
import YdIcon from '../../primitives/YdIcon/YdIcon.vue'
import type { YdBreadcrumbItem } from './types'

withDefaults(
  defineProps<{
    items: YdBreadcrumbItem[]
    ariaLabel?: string
    separatorIcon?: string
  }>(),
  {
    ariaLabel: undefined,
    separatorIcon: 'chevron-right',
  },
)

const emit = defineEmits<{ select: [item: YdBreadcrumbItem, index: number] }>()
const { t } = useYdI18n()
</script>

<template>
  <nav :aria-label="ariaLabel || t('breadcrumb.label')">
    <ol class="flex flex-wrap items-center gap-1 text-xs text-muted">
      <li v-for="(item, index) in items" :key="item.key ?? `${item.label}-${index}`" class="flex items-center gap-1">
        <YdIcon
          v-if="index > 0"
          :name="separatorIcon"
          :size="12"
          decorative
          class="shrink-0 text-subtle"
        />
        <a
          v-if="item.href && index < items.length - 1"
          :href="item.href"
          class="inline-flex items-center gap-1 rounded-sm px-0.5 focus-visible:outline-2 focus-visible:outline-primary"
          @click="emit('select', item, index)"
        >
          <YdIcon v-if="item.icon" :name="item.icon" :size="12" decorative />
          {{ item.label }}
        </a>
        <span
          v-else
          class="inline-flex items-center gap-1 px-0.5"
          :class="index === items.length - 1 ? 'font-medium text-foreground' : undefined"
          :aria-current="index === items.length - 1 ? 'page' : undefined"
        >
          <YdIcon v-if="item.icon" :name="item.icon" :size="12" decorative />
          {{ item.label }}
        </span>
      </li>
    </ol>
  </nav>
</template>