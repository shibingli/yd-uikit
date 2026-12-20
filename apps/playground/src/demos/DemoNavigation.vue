<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  YdBadge,
  YdBreadcrumb,
  YdButton,
  YdCard,
  YdCol,
  YdFormField,
  YdInput,
  YdLayout,
  YdMenuTree,
  YdNavMenu,
  YdPageHeader,
  YdRow,
  YdSwitch,
  YdTabs,
  YdTag,
  YdWizard,
  useToast,
} from '@yd-uikit/vue'
import type {
  YdBreadcrumbItem,
  YdNavItem,
  YdTabItem,
  YdTreeNode,
  YdWizardStep,
} from '@yd-uikit/vue'
import { usePlaygroundI18n } from '../i18n'

const { t } = usePlaygroundI18n()
const toast = useToast()
const tab = ref('overview')
const dockTab = ref('')
const hideWizardNav = ref(false)
const wizardIndex = ref(0)
const workspace = ref('')
const invited = ref('')
const menuOpen = ref(true)
const layoutCollapsed = ref(false)
const selectedNode = ref('projects')
const checkedNodes = ref<string[]>(['read', 'write'])
const expandedNodes = ref<string[]>(['workspace', 'projects'])

const tabs = computed<YdTabItem[]>(() => [
  { key: 'overview', label: t('navigation.tab_overview'), icon: 'layout-grid' },
  { key: 'activity', label: t('navigation.tab_activity'), icon: 'activity', badge: 8 },
  { key: 'members', label: t('navigation.tab_members'), icon: 'users' },
  { key: 'settings', label: t('navigation.tab_settings'), icon: 'settings' },
])
const dockTabs = computed<YdTabItem[]>(() => [
  { key: 'all', label: t('navigation.dock_all'), icon: 'layout-grid' },
  { key: 'running', label: t('navigation.dock_running'), icon: 'play' },
  { key: 'failed', label: t('navigation.dock_failed'), icon: 'circle-x' },
])
const dockLabel = computed(
  () =>
    dockTabs.value.find((item) => item.key === dockTab.value)?.label ??
    t('navigation.dock_unselected'),
)
const activityItems = computed(() => [
  t('navigation.activity_updated'),
  t('navigation.activity_members'),
  t('navigation.activity_release'),
])

const steps = computed<YdWizardStep[]>(() => [
  {
    key: 'workspace',
    title: t('navigation.step_workspace'),
    description: t('navigation.step_workspace_desc'),
    validate: () => (workspace.value.trim() ? true : t('navigation.workspace_required')),
  },
  {
    key: 'invite',
    title: t('navigation.step_invite'),
    description: t('navigation.step_invite_desc'),
    optional: true,
  },
  { key: 'done', title: t('navigation.step_done'), description: t('navigation.step_done_desc') },
])

const breadcrumbs = computed<YdBreadcrumbItem[]>(() => [
  { key: 'home', label: t('navigation.breadcrumb_home'), href: '/', icon: 'house' },
  { key: 'org', label: t('app.tenant_enterprise'), href: '/org' },
  { key: 'projects', label: t('navigation.breadcrumb_projects') },
])

const treeNodes = computed<YdTreeNode[]>(() => [
  {
    key: 'workspace',
    label: t('navigation.tree_workspace'),
    icon: 'layout-grid',
    children: [
      {
        key: 'projects',
        label: t('navigation.tree_projects'),
        icon: 'folder',
        children: [
          { key: 'read', label: t('navigation.tree_view'), icon: 'eye' },
          { key: 'write', label: t('navigation.tree_edit'), icon: 'pencil' },
          {
            key: 'deploy',
            label: t('navigation.tree_deploy'),
            icon: 'sparkles',
            disabled: true,
          },
        ],
      },
      {
        key: 'members',
        label: t('navigation.tree_members'),
        icon: 'users',
        children: [
          { key: 'invite', label: t('navigation.tree_invite'), icon: 'user-check' },
          { key: 'roles', label: t('navigation.tree_roles'), icon: 'shield' },
        ],
      },
    ],
  },
  {
    key: 'billing',
    label: t('navigation.tree_billing'),
    icon: 'credit-card',
    children: [
      { key: 'usage', label: t('navigation.tree_usage'), icon: 'chart-line' },
      { key: 'invoice', label: t('navigation.tree_invoice'), icon: 'receipt' },
    ],
  },
  { key: 'audit', label: t('navigation.tree_audit'), icon: 'history' },
])

const horizontalNav = computed<YdNavItem[]>(() => [
  { key: 'home', label: t('navigation.nav_home'), icon: 'house', active: true },
  { key: 'projects', label: t('navigation.nav_projects'), icon: 'folder' },
  {
    key: 'resources',
    label: t('navigation.nav_resources'),
    icon: 'boxes',
    children: [
      { key: 'agents', label: t('navigation.nav_agents'), icon: 'bot' },
      { key: 'tools', label: t('navigation.nav_tools'), icon: 'wrench' },
      { key: 'models', label: t('navigation.nav_models'), icon: 'cpu' },
    ],
  },
  { key: 'settings', label: t('navigation.nav_settings'), icon: 'settings' },
])

function finishWizard(): void {
  toast.success(
    t('navigation.finish_message', { name: workspace.value || t('navigation.unnamed') }),
    t('navigation.finish_title'),
  )
}

function selectHorizontal(item: YdNavItem): void {
  toast.info(t('navigation.nav_toast', { label: item.label }))
}

function selectLayout(label: string): void {
  toast.info(t('navigation.nav_toast', { label }))
}
</script>

<template>
  <div class="demo-section">
    <YdPageHeader :title="t('navigation.title')" :description="t('navigation.description')">
      <template #breadcrumb>
        <YdBreadcrumb :items="breadcrumbs" />
      </template>
      <template #actions>
        <YdButton variant="outline" tone="neutral" icon="plus">
          {{ t('navigation.new') }}
        </YdButton>
        <YdButton icon="save">{{ t('navigation.save') }}</YdButton>
      </template>
    </YdPageHeader>

    <YdCard :title="t('navigation.tabs_title')">
      <YdTabs v-model="tab" :items="tabs">
        <template #default="{ active }">
          <div v-if="active === 'overview'" class="yd-card p-4">
            <h4 class="text-sm font-semibold">{{ t('navigation.overview_title') }}</h4>
            <p class="mt-1 text-xs text-muted">{{ t('navigation.overview_text') }}</p>
          </div>
          <div v-else-if="active === 'activity'" class="yd-card p-4">
            <ul class="flex flex-col gap-2 text-sm">
              <li v-for="item in activityItems" :key="item" class="flex items-center gap-2">
                <span class="size-1.5 rounded-full bg-primary" />
                {{ item }}
              </li>
            </ul>
          </div>
          <div v-else-if="active === 'members'" class="yd-card p-4 text-sm text-muted">
            {{ t('navigation.members_placeholder') }}
          </div>
          <div v-else class="yd-card p-4 text-sm text-muted">
            {{ t('navigation.settings_placeholder') }}
          </div>
        </template>
      </YdTabs>
    </YdCard>

    <YdCard :title="t('navigation.dock_title')" :description="t('navigation.dock_desc')">
      <div class="yd-surface overflow-x-auto p-2">
        <YdTabs
          v-model="dockTab"
          :items="dockTabs"
          variant="segment"
          :auto-select="false"
          :panel="false"
          :aria-label="t('navigation.dock_aria')"
        />
      </div>
      <p class="mt-3 text-xs text-muted" aria-live="polite">
        {{ t('navigation.dock_status', { label: dockLabel }) }}
      </p>
      <p class="mt-1 text-xs text-subtle">{{ t('navigation.dock_note') }}</p>
    </YdCard>

    <YdRow :gutter="16" :row-gutter="16">
      <YdCol :span="24" :lg="14">
        <YdCard :title="t('navigation.wizard_title')" :description="t('navigation.wizard_desc')">
          <div
            class="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-control bg-surface-2 px-3 py-2"
          >
            <p class="text-xs text-muted">{{ t('navigation.hide_nav_hint') }}</p>
            <YdSwitch v-model="hideWizardNav" :label="t('navigation.hide_nav')" size="sm" />
          </div>
          <YdWizard
            v-model="wizardIndex"
            :steps="steps"
            :hide-nav="hideWizardNav"
            @finish="finishWizard"
          >
            <template #default="{ index }">
              <div v-if="index === 0" class="flex flex-col gap-3">
                <YdFormField :label="t('navigation.workspace_name')" required>
                  <template #default="{ id }">
                    <YdInput
                      :id="id"
                      v-model="workspace"
                      :placeholder="t('navigation.workspace_placeholder')"
                    />
                  </template>
                </YdFormField>
                <YdSwitch v-model="menuOpen" :label="t('navigation.create_menu')" />
              </div>
              <div v-else-if="index === 1" class="flex flex-col gap-3">
                <YdFormField
                  :label="t('navigation.invite_label')"
                  :hint="t('navigation.invite_hint')"
                >
                  <template #default="{ id }">
                    <YdInput :id="id" v-model="invited" placeholder="name@company.com" />
                  </template>
                </YdFormField>
              </div>
              <div v-else class="flex flex-col gap-2">
                <p class="text-sm font-medium">{{ t('navigation.summary_title') }}</p>
                <div class="yd-card p-3 text-xs text-muted">
                  <p>{{ t('navigation.summary_name') }}{{ workspace || t('navigation.summary_empty') }}</p>
                  <p>{{ t('navigation.summary_invite') }}{{ invited || t('navigation.summary_none') }}</p>
                  <p>
                    {{ t('navigation.summary_nav') }}{{ menuOpen ? t('navigation.enabled') : t('navigation.disabled') }}
                  </p>
                </div>
              </div>
            </template>
          </YdWizard>
        </YdCard>
      </YdCol>

      <YdCol :span="24" :lg="10">
        <YdCard :title="t('navigation.tree_title')" :description="t('navigation.tree_desc')">
          <YdMenuTree
            v-model="selectedNode"
            v-model:checked-keys="checkedNodes"
            v-model:expanded-keys="expandedNodes"
            :nodes="treeNodes"
            checkable
            searchable
            show-expand-controls
          />
          <template #footer>
            <div class="flex flex-wrap items-center gap-2 text-xs text-subtle">
              <YdTag>{{ t('navigation.selected', { value: selectedNode }) }}</YdTag>
              <YdTag>{{ t('navigation.checked', { count: checkedNodes.length }) }}</YdTag>
            </div>
          </template>
        </YdCard>
      </YdCol>
    </YdRow>

    <YdCard :title="t('navigation.menu_title')" :description="t('navigation.menu_desc')">
      <div class="flex flex-col gap-4">
        <div class="yd-surface p-2">
          <YdNavMenu
            :items="horizontalNav"
            orientation="horizontal"
            active-key="home"
            @select="selectHorizontal"
          />
        </div>
        <div class="grid gap-3 md:grid-cols-2">
          <div class="yd-surface p-2">
            <YdNavMenu
              :items="horizontalNav"
              orientation="vertical"
              active-key="projects"
              @select="selectHorizontal"
            />
          </div>
          <div class="yd-surface w-16 p-2">
            <YdNavMenu
              :items="horizontalNav"
              orientation="vertical"
              active-key="settings"
              collapsible
              collapsed
              @select="selectHorizontal"
            />
          </div>
        </div>
      </div>
    </YdCard>

    <YdCard :title="t('navigation.layout_title')" :description="t('navigation.layout_desc')">
      <div class="layout-demo overflow-hidden rounded-card border border-border">
        <YdLayout
          :collapsed="layoutCollapsed"
          header-height="2.75rem"
          aside-width="11rem"
          collapsed-width="3.25rem"
          content-padding="0.75rem"
          :sticky-header="false"
          :sticky-aside="false"
        >
          <template #header>
            <div class="flex w-full items-center justify-between gap-2">
              <span class="truncate text-xs font-semibold text-foreground">
                {{ t('navigation.tree_workspace') }}
              </span>
              <YdButton
                size="xs"
                variant="ghost"
                tone="neutral"
                :icon="layoutCollapsed ? 'panel-left-open' : 'panel-left-close'"
                icon-only
                :aria-label="t('navigation.layout_collapse')"
                :aria-pressed="layoutCollapsed ? 'true' : 'false'"
                @click="layoutCollapsed = !layoutCollapsed"
              />
            </div>
          </template>
          <template #aside>
            <nav class="flex flex-col gap-1 p-2" :aria-label="t('navigation.layout_nav_aria')">
              <YdButton
                size="sm"
                variant="ghost"
                tone="neutral"
                icon="house"
                block
                @click="selectLayout(t('navigation.nav_home'))"
              >
                {{ t('navigation.nav_home') }}
              </YdButton>
              <YdButton
                size="sm"
                variant="ghost"
                tone="neutral"
                icon="users"
                block
                @click="selectLayout(t('navigation.tab_members'))"
              >
                {{ t('navigation.tab_members') }}
              </YdButton>
              <YdButton
                size="sm"
                variant="ghost"
                tone="neutral"
                icon="settings"
                block
                @click="selectLayout(t('navigation.nav_settings'))"
              >
                {{ t('navigation.nav_settings') }}
              </YdButton>
            </nav>
          </template>
          <div class="rounded-control bg-surface-2 p-3">
            <p class="text-sm font-semibold text-foreground">{{ t('navigation.overview_title') }}</p>
            <p class="mt-1 text-xs text-muted">{{ t('navigation.overview_text') }}</p>
          </div>
          <template #footer>
            <span class="text-xs text-subtle">
              {{ t('navigation.layout_footer') }} · {{ t('navigation.synced') }}
            </span>
          </template>
        </YdLayout>
      </div>
    </YdCard>

    <YdCard :title="t('navigation.grid_title')">
      <YdRow :gutter="12" :row-gutter="12">
        <YdCol :span="24" :md="12" :lg="8">
          <div class="rounded-card bg-primary-soft p-4 text-sm text-primary">span 24 / md 12 / lg 8</div>
        </YdCol>
        <YdCol :span="12" :md="6" :lg="8">
          <div class="rounded-card bg-success-soft p-4 text-sm text-success">span 12 / md 6 / lg 8</div>
        </YdCol>
        <YdCol :span="12" :md="6" :lg="8">
          <div class="rounded-card bg-warning-soft p-4 text-sm text-warning">span 12 / md 6 / lg 8</div>
        </YdCol>
        <YdCol :span="24" :md="8" :lg="6">
          <div class="rounded-card bg-surface-2 p-4 text-sm text-muted">span 24 / md 8 / lg 6</div>
        </YdCol>
        <YdCol :span="24" :md="16" :lg="18">
          <div class="rounded-card bg-info-soft p-4 text-sm text-info">span 24 / md 16 / lg 18</div>
        </YdCol>
      </YdRow>
    </YdCard>

    <YdCard :title="t('navigation.breadcrumb_title')">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <YdBreadcrumb :items="breadcrumbs" />
        <div class="flex items-center gap-2">
          <YdBadge tone="primary" variant="soft">{{ t('navigation.current_page') }}</YdBadge>
          <YdBadge tone="success" variant="soft">{{ t('navigation.synced') }}</YdBadge>
        </div>
      </div>
    </YdCard>
  </div>
</template>

<style scoped>
/* Keep the embedded layout demo compact instead of filling the viewport. | 让内嵌布局示例保持紧凑，而非占满视口。 */
.layout-demo :deep(.yd-layout) {
  min-height: 22rem;
}
</style>
