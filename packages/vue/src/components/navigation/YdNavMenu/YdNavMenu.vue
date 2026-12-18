<script setup lang="ts">
/*
 * Horizontal or vertical navigation menu with a collapsible rail and nested items.
 * 支持横向/竖向布局、可折叠侧栏与嵌套项的导航菜单。
 */
import { computed, ref, watch } from 'vue'
import { useYdI18n } from '../../../config'
import type { YdNavItem } from '../../../types'
import YdBadge from '../../primitives/YdBadge/YdBadge.vue'
import YdIcon from '../../primitives/YdIcon/YdIcon.vue'
import YdPopover from '../../overlays/YdPopover/YdPopover.vue'
import YdNavBranch from './YdNavBranch.vue'

const props = withDefaults(
  defineProps<{
    items: YdNavItem[]
    orientation?: 'horizontal' | 'vertical'
    activeKey?: string
    showIcons?: boolean
    collapsible?: boolean
    defaultExpandedKeys?: string[]
    ariaLabel?: string
  }>(),
  {
    orientation: 'vertical',
    activeKey: undefined,
    showIcons: true,
    collapsible: true,
    defaultExpandedKeys: undefined,
    ariaLabel: undefined,
  },
)

const collapsed = defineModel<boolean>('collapsed', { default: false })
const emit = defineEmits<{ select: [item: YdNavItem] }>()
const { t } = useYdI18n()
const navLabel = computed(() => props.ariaLabel || t('nav.label'))
const expandedKeys = ref<string[]>(props.defaultExpandedKeys ?? [])

function findPath(items: YdNavItem[], target: string, path: string[] = []): string[] | null {
  for (const item of items) {
    if (item.key === target) return path
    if (item.children) {
      const found = findPath(item.children, target, [...path, item.key])
      if (found) return found
    }
  }
  return null
}

watch(
  () => props.activeKey,
  (key) => {
    if (!key) return
    const path = findPath(props.items, key)
    if (!path) return
    expandedKeys.value = [...new Set([...expandedKeys.value, ...path])]
  },
  { immediate: true },
)

watch(
  () => props.defaultExpandedKeys,
  (keys) => {
    if (keys) expandedKeys.value = [...keys]
  },
)

function toggle(key: string): void {
  const set = new Set(expandedKeys.value)
  if (set.has(key)) set.delete(key)
  else set.add(key)
  expandedKeys.value = [...set]
}

function select(item: YdNavItem): void {
  if (item.disabled) return
  emit('select', item)
}

function onLinkClick(item: YdNavItem, event: MouseEvent): void {
  if (item.disabled) {
    event.preventDefault()
    return
  }
  select(item)
}

function expandRail(key: string): void {
  collapsed.value = false
  if (!expandedKeys.value.includes(key)) toggle(key)
}

function toggleCollapsed(): void {
  collapsed.value = !collapsed.value
}

function isActive(item: YdNavItem): boolean {
  return item.active === true || (props.activeKey !== undefined && item.key === props.activeKey)
}
</script>

<template>
  <nav
    class="flex min-w-0 flex-col gap-1"
    :class="orientation === 'horizontal' ? 'flex-row items-center' : undefined"
    :aria-label="navLabel"
  >
    <div
      v-if="orientation === 'vertical'"
      class="min-w-0 flex-1"
    >
      <YdNavBranch
        :items="items"
        :collapsed="collapsed"
        :active-key="activeKey"
        :expanded-keys="expandedKeys"
        :show-icons="showIcons"
        :aria-label="navLabel"
        @select="select"
        @toggle="toggle"
        @expand-rail="expandRail"
      />
    </div>
    <div v-else class="yd-nav yd-nav-horizontal min-w-0 flex-1">
      <template v-for="item in items" :key="item.key">
        <hr v-if="item.kind === 'divider'" class="mx-1 h-5 w-px shrink-0 border-0 bg-border" />
        <span v-else-if="item.kind === 'group'" class="px-2 text-[11px] font-semibold text-subtle">{{ item.label }}</span>
        <YdPopover
          v-else-if="item.children?.length"
          placement="bottom-start"
          :title="item.label"
        >
          <template #trigger="{ attrs }">
            <button
              type="button"
              class="yd-nav-item w-auto"
              :data-active="isActive(item) ? 'true' : undefined"
              :disabled="item.disabled"
              v-bind="attrs"
            >
              <YdIcon v-if="showIcons && item.icon" :name="item.icon" :size="16" decorative />
              <span>{{ item.label }}</span>
              <YdIcon name="chevron-down" :size="13" decorative class="text-subtle" />
            </button>
          </template>
          <template #default="{ close }">
            <YdNavBranch
              :items="item.children"
              :active-key="activeKey"
              :expanded-keys="expandedKeys"
              :show-icons="showIcons"
              @select="
                (selected) => {
                  select(selected)
                  close()
                }
              "
              @toggle="toggle"
              @expand-rail="expandRail"
            />
          </template>
        </YdPopover>
        <a
          v-else-if="item.href"
          :href="item.href"
          class="yd-nav-item w-auto"
          :data-active="isActive(item) ? 'true' : undefined"
          :aria-current="isActive(item) ? 'page' : undefined"
          :aria-disabled="item.disabled ? 'true' : undefined"
          :tabindex="item.disabled ? -1 : undefined"
          @click="onLinkClick(item, $event)"
        >
          <YdIcon v-if="showIcons && item.icon" :name="item.icon" :size="16" decorative />
          <span>{{ item.label }}</span>
          <YdBadge
            v-if="item.badge !== undefined"
            :count="Number(item.badge) || undefined"
            :label="typeof item.badge === 'string' ? item.badge : undefined"
            tone="primary"
            variant="soft"
          />
        </a>
        <button
          v-else
          type="button"
          class="yd-nav-item w-auto"
          :data-active="isActive(item) ? 'true' : undefined"
          :disabled="item.disabled"
          :aria-current="isActive(item) ? 'page' : undefined"
          @click="select(item)"
        >
          <YdIcon v-if="showIcons && item.icon" :name="item.icon" :size="16" decorative />
          <span>{{ item.label }}</span>
          <YdBadge
            v-if="item.badge !== undefined"
            :count="Number(item.badge) || undefined"
            :label="typeof item.badge === 'string' ? item.badge : undefined"
            tone="primary"
            variant="soft"
          />
        </button>
      </template>
    </div>
    <button
      v-if="orientation === 'vertical' && collapsible"
      type="button"
      class="yd-nav-item mt-1 border-t border-border pt-2"
      :aria-label="collapsed ? t('nav.expand') : t('nav.collapse')"
      :title="collapsed ? t('nav.expand') : t('nav.collapse')"
      :data-collapsed="collapsed ? 'true' : undefined"
      @click="toggleCollapsed"
    >
      <YdIcon :name="collapsed ? 'panel-left-open' : 'panel-left-close'" :size="16" decorative />
      <span v-if="!collapsed">{{ t('nav.collapse') }}</span>
    </button>
  </nav>
</template>