<script setup lang="ts">
import { vYdStyle } from '@/directives/ydStyle'
/*
 * Responsive application shell: collapsible desktop sidebar, mobile drawer and header.
 * 响应式应用外壳：可折叠桌面侧栏、移动端抽屉与页眉。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { createFocusTrap, lockBodyScroll } from '@yd-uikit/headless'
import { useYdI18n } from '../../../config'
import YdIcon from '../../primitives/YdIcon/YdIcon.vue'

const props = withDefaults(
  defineProps<{
    sidebarWidth?: string
    collapsedWidth?: string
    headerHeight?: string
    mobileBreakpoint?: number
    showToggle?: boolean
    ariaLabel?: string
    brandLabel?: string
  }>(),
  {
    sidebarWidth: '16rem',
    collapsedWidth: '3.75rem',
    headerHeight: '3.5rem',
    mobileBreakpoint: 768,
    showToggle: true,
    ariaLabel: undefined,
    brandLabel: 'YD',
  },
)

const collapsed = defineModel<boolean>('collapsed', { default: false })
const { t } = useYdI18n()
const isMobile = ref(false)
const mobileOpen = ref(false)
const drawerRef = ref<HTMLElement | null>(null)
let releaseTrap: (() => void) | null = null
let media: MediaQueryList | null = null
let releaseScroll: (() => void) | null = null

function toCss(value: string): string {
  return /^\d+$/.test(value) ? `${value}px` : value
}

const style = computed(() => ({
  '--yd-shell-sidebar-width': toCss(collapsed.value ? props.collapsedWidth : props.sidebarWidth),
  '--yd-shell-header-height': toCss(props.headerHeight),
}))

const shellLabel = computed(() => props.ariaLabel || t('layout.label'))

function syncMedia(event?: MediaQueryListEvent): void {
  isMobile.value = event ? event.matches : Boolean(media?.matches)
  if (!isMobile.value) closeMobile()
}

function toggleSidebar(): void {
  if (isMobile.value) {
    mobileOpen.value = !mobileOpen.value
    if (mobileOpen.value) releaseScroll = lockBodyScroll()
    else releaseScroll?.()
  } else {
    collapsed.value = !collapsed.value
  }
}

function closeMobile(): void {
  if (!mobileOpen.value) return
  mobileOpen.value = false
  releaseScroll?.()
  releaseScroll = null
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && mobileOpen.value) closeMobile()
}

onMounted(() => {
  media = window.matchMedia(`(max-width: ${props.mobileBreakpoint - 1}px)`)
  syncMedia()
  media.addEventListener?.('change', syncMedia)
  document.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  media?.removeEventListener?.('change', syncMedia)
  document.removeEventListener('keydown', onKeydown)
  releaseTrap?.()
  releaseTrap = null
  releaseScroll?.()
})

watch(mobileOpen, (open) => {
  if (open) {
    releaseScroll ??= lockBodyScroll()
    void nextTick(() => {
      if (!drawerRef.value) return
      releaseTrap = createFocusTrap(drawerRef.value, {
        onEscape: closeMobile,
      })
    })
  } else {
    releaseTrap?.()
    releaseTrap = null
    releaseScroll?.()
    releaseScroll = null
  }
})

defineExpose({ toggleSidebar, closeMobile, isMobile })
</script>

<template>
  <div class="yd-app-shell" v-yd-style="style" :aria-label="shellLabel">
    <aside
      v-if="!isMobile"
      class="yd-shell-sidebar"
      :data-collapsed="collapsed ? 'true' : undefined"
      :aria-label="t('nav.label')"
    >
      <div class="yd-shell-brand">
        <slot name="brand" :collapsed="collapsed">
          <span class="yd-shell-brand-mark">{{ brandLabel.slice(0, 2) }}</span>
          <span v-if="!collapsed" class="truncate text-sm font-semibold">{{ brandLabel }}</span>
        </slot>
      </div>
      <div class="yd-shell-sidebar-scroll">
        <slot name="sidebar" :collapsed="collapsed" />
      </div>
      <div v-if="$slots['sidebar-footer']" class="border-t border-border p-2">
        <slot name="sidebar-footer" :collapsed="collapsed" />
      </div>
    </aside>

    <div class="yd-shell-main">
      <header class="yd-shell-header">
        <button
          v-if="showToggle"
          type="button"
          class="yd-page-btn"
          :aria-label="
            isMobile
              ? mobileOpen
                ? t('layout.close_sidebar')
                : t('layout.open_sidebar')
              : collapsed
                ? t('nav.expand')
                : t('nav.collapse')
          "
          :title="collapsed ? t('nav.expand') : t('nav.collapse')"
          :aria-expanded="isMobile ? mobileOpen : !collapsed"
          @click="toggleSidebar"
        >
          <YdIcon
            :name="isMobile ? 'menu' : collapsed ? 'panel-left-open' : 'panel-left-close'"
            :size="17"
            decorative
          />
        </button>
        <div class="min-w-0 flex-1">
          <slot name="header" :toggle="toggleSidebar" :collapsed="collapsed" :mobile="isMobile" />
        </div>
        <div v-if="$slots['header-actions']" class="flex min-w-0 flex-wrap items-center justify-end gap-1.5">
          <slot name="header-actions" />
        </div>
      </header>
      <main id="yd-main-content" class="yd-shell-content" tabindex="-1">
        <slot :collapsed="collapsed" :mobile="isMobile" />
      </main>
      <footer v-if="$slots.footer" class="yd-shell-footer">
        <slot name="footer" />
      </footer>
    </div>

    <Teleport to="body">
      <div v-if="isMobile && mobileOpen" class="yd-overlay" data-drawer="true" @click.self="closeMobile">
        <aside
          ref="drawerRef"
          class="yd-drawer yd-shell-mobile-drawer"
          data-placement="left"
          role="dialog"
          aria-modal="true"
          :aria-label="t('nav.label')"
        >
          <header class="flex items-center justify-between gap-2 border-b border-border px-3 py-2.5">
            <slot name="brand" :collapsed="false">
              <span class="text-sm font-semibold">{{ brandLabel }}</span>
            </slot>
            <button
              type="button"
              class="yd-page-btn"
              :aria-label="t('layout.close_sidebar')"
              @click="closeMobile"
            >
              <YdIcon name="x" :size="16" decorative />
            </button>
          </header>
          <div class="min-h-0 flex-1 overflow-y-auto p-2">
            <slot name="sidebar" :collapsed="false" />
          </div>
        </aside>
      </div>
    </Teleport>
  </div>
</template>