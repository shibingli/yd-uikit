<script setup lang="ts">
import { vYdStyle } from '@/directives/ydStyle'
/*
 * Classic application layout with optional header, aside, content and footer.
 * 经典应用布局，支持可选页眉、侧栏、内容与页脚。
 */
import { computed, useSlots } from 'vue'

const props = withDefaults(
  defineProps<{
    headerHeight?: string
    asideWidth?: string
    collapsedWidth?: string
    collapsed?: boolean
    stickyHeader?: boolean
    stickyAside?: boolean
    asidePosition?: 'left' | 'right'
    contentPadding?: string
  }>(),
  {
    headerHeight: '3.5rem',
    asideWidth: '16rem',
    collapsedWidth: '3.5rem',
    collapsed: false,
    stickyHeader: true,
    stickyAside: true,
    asidePosition: 'left',
    contentPadding: '1.25rem',
  },
)

const slots = useSlots()
const toCss = (value: string): string => (/^\d+$/.test(value) ? `${value}px` : value)
const style = computed(() => ({
  '--yd-layout-header-height': toCss(props.headerHeight),
  '--yd-layout-aside-width': toCss(props.collapsed ? props.collapsedWidth : props.asideWidth),
  '--yd-layout-content-padding': toCss(props.contentPadding),
}))
const hasAside = computed(() => Boolean(slots.aside))
</script>

<template>
  <div class="yd-layout" v-yd-style="style">
    <header v-if="$slots.header" class="yd-layout-header" :class="stickyHeader ? 'sticky top-0' : undefined">
      <slot name="header" :collapsed="collapsed" />
    </header>
    <div class="yd-layout-body">
      <aside
        v-if="hasAside"
        class="yd-layout-aside"
        :class="[
          stickyAside ? 'sticky' : undefined,
          asidePosition === 'right' ? 'order-2' : 'order-1',
        ]"
        :data-collapsed="collapsed ? 'true' : undefined"
      >
        <slot name="aside" :collapsed="collapsed" />
      </aside>
      <div class="yd-layout-main" :class="asidePosition === 'right' ? 'order-1' : 'order-2'">
        <main class="yd-layout-content" tabindex="-1">
          <slot :collapsed="collapsed" />
        </main>
        <footer v-if="$slots.footer" class="yd-layout-footer">
          <slot name="footer" />
        </footer>
      </div>
    </div>
  </div>
</template>