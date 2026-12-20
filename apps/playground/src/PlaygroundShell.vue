<script setup lang="ts">
/*
 * Playground shell that consumes the provider context supplied by App.vue.
 * 演练场外壳，消费 App.vue 提供的配置上下文。
 */
import { computed, nextTick, ref, watchEffect } from 'vue'
import {
  YdAppShell,
  YdBadge,
  YdIcon,
  YdLocaleSwitch,
  YdLogoutButton,
  YdNavMenu,
  YdPage,
  YdTenantSwitch,
  YdThemeSwitch,
  useToast,
  type YdNavItem,
  type YdTenant,
} from '@yd-uikit/vue'
import DemoOverview from './demos/DemoOverview.vue'
import DemoForms from './demos/DemoForms.vue'
import DemoData from './demos/DemoData.vue'
import DemoFeedback from './demos/DemoFeedback.vue'
import DemoNavigation from './demos/DemoNavigation.vue'
import DemoAdvanced from './demos/DemoAdvanced.vue'
import { usePlaygroundI18n } from './i18n'

const { t } = usePlaygroundI18n()
// Keep the document title in sync with the active locale. | 让文档标题跟随当前语言。
watchEffect(() => {
  if (typeof document !== 'undefined') document.title = t('app.document_title')
})
const collapsed = ref(false)
const shellRef = ref<InstanceType<typeof YdAppShell> | null>(null)
const active = ref('overview')
const tenant = ref('yd-enterprise')
const toast = useToast()

const navItems = computed<YdNavItem[]>(() => [
  { key: 'group-foundation', label: t('app.nav_group_foundation'), kind: 'group' },
  { key: 'overview', label: t('app.nav_overview'), icon: 'layout-grid' },
  { key: 'forms', label: t('app.nav_forms'), icon: 'type' },
  { key: 'group-data', label: t('app.nav_group_data'), kind: 'group' },
  { key: 'data', label: t('app.nav_data'), icon: 'table-2' },
  { key: 'feedback', label: t('app.nav_feedback'), icon: 'message-square' },
  { key: 'group-patterns', label: t('app.nav_group_patterns'), kind: 'group' },
  { key: 'navigation', label: t('app.nav_navigation'), icon: 'workflow' },
  { key: 'advanced', label: t('app.nav_advanced'), icon: 'sparkles' },
])

const tenants = computed<YdTenant[]>(() => [
  {
    value: 'yd-enterprise',
    label: t('app.tenant_enterprise'),
    description: t('app.tenant_enterprise_desc'),
  },
  { value: 'yd-lab', label: t('app.tenant_lab'), description: t('app.tenant_lab_desc') },
  { value: 'yd-demo', label: t('app.tenant_demo'), description: t('app.tenant_demo_desc') },
])

const demos: Record<string, unknown> = {
  overview: DemoOverview,
  forms: DemoForms,
  data: DemoData,
  feedback: DemoFeedback,
  navigation: DemoNavigation,
  advanced: DemoAdvanced,
}
const activeDemo = computed(() => demos[active.value] ?? DemoOverview)

function onNavSelect(item: YdNavItem): void {
  active.value = item.key
  shellRef.value?.closeMobile()
  // Each demo starts at the top of the window. | 每个演示页从窗口顶部开始。
  void nextTick(() => window.scrollTo({ top: 0, left: 0, behavior: 'auto' }))
}

function onLogout(): void {
  toast.success(t('app.logout_message'), t('app.logout_title'))
}
</script>

<template>
  <YdAppShell
    ref="shellRef"
    v-model:collapsed="collapsed"
    sidebar-width="15rem"
    header-height="3.5rem"
    :aria-label="t('app.aria_label')"
  >
    <template #brand="{ collapsed: isCollapsed }">
      <span class="yd-shell-brand-mark">YD</span>
      <span v-if="!isCollapsed" class="min-w-0">
        <span class="block truncate text-sm font-semibold">YD-UIKit</span>
        <span class="block text-[10px] text-subtle">{{ t('app.brand_subtitle') }}</span>
      </span>
    </template>
    <template #sidebar="{ collapsed: isCollapsed }">
      <YdNavMenu
        :items="navItems"
        :active-key="active"
        :collapsed="isCollapsed"
        :collapsible="false"
        @select="onNavSelect"
      />
    </template>
    <template #header>
      <div class="flex min-w-0 items-center gap-2">
        <span class="truncate text-sm font-semibold text-foreground">{{ t('app.header_title') }}</span>
        <YdBadge tone="primary" variant="soft">v0.1.0</YdBadge>
        <span class="hidden items-center gap-1 text-xs text-subtle md:flex">
          <YdIcon name="check-circle" :size="12" decorative />
          {{ t('app.header_meta') }}
        </span>
      </div>
    </template>
    <template #header-actions>
      <YdTenantSwitch v-model="tenant" :tenants="tenants" class="shrink-0" />
      <YdLocaleSwitch variant="dropdown" />
      <YdThemeSwitch variant="dropdown" />
      <YdLogoutButton :confirm="true" @logout="onLogout" />
    </template>
    <YdPage max-width="full" padding="md" gap="md">
      <component :is="activeDemo" />
    </YdPage>
    <template #footer>
      {{ t('app.footer') }}
    </template>
  </YdAppShell>
</template>