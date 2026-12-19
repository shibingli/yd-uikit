<script setup lang="ts">
/*
 * Recursive vertical navigation branch used by YdNavMenu and its dropdown panels.
 * YdNavMenu 及其下拉面板使用的递归竖向导航分支。
 */
import type { YdNavItem } from '../../../types'
import YdBadge from '../../primitives/YdBadge/YdBadge.vue'
import YdIcon from '../../primitives/YdIcon/YdIcon.vue'

const props = withDefaults(
  defineProps<{
    items: YdNavItem[]
    level?: number
    collapsed?: boolean
    activeKey?: string
    expandedKeys: string[]
    rovingKey?: string
    showIcons?: boolean
    ariaLabel?: string
    /** Menu role when rendered inside a popover panel. | 浮层面板内的菜单角色。 */
    itemRole?: 'menuitem'
  }>(),
  {
    level: 0,
    collapsed: false,
    activeKey: undefined,
    rovingKey: undefined,
    showIcons: true,
    ariaLabel: undefined,
    itemRole: undefined,
  },
)

const emit = defineEmits<{
  select: [item: YdNavItem]
  toggle: [key: string]
  'expand-rail': [key: string]
  'focus-key': [key: string]
}>()

function isActive(item: YdNavItem): boolean {
  return item.active === true || (props.activeKey !== undefined && item.key === props.activeKey)
}

function isExpanded(item: YdNavItem): boolean {
  return props.expandedKeys.includes(item.key)
}

function onParentClick(item: YdNavItem): void {
  if (props.collapsed) emit('expand-rail', item.key)
  else emit('toggle', item.key)
}

function onSelect(item: YdNavItem): void {
  if (item.disabled) return
  emit('select', item)
}

function onLinkClick(item: YdNavItem, event: MouseEvent): void {
  if (item.disabled) {
    event.preventDefault()
    return
  }
  onSelect(item)
}

// Only the roving entry keeps a Tab stop; disabled rows never take it.
// 仅漫游项保留 Tab 停靠点；禁用项永不获取。
function tabIndexFor(item: YdNavItem): number {
  return props.rovingKey === item.key && !item.disabled ? 0 : -1
}
</script>

<template>
  <div
    class="yd-nav"
    :class="level > 0 ? 'mt-1 border-l border-border pl-2' : undefined"
    role="group"
    :aria-label="ariaLabel"
  >
    <template v-for="item in items" :key="item.key">
      <hr v-if="item.kind === 'divider'" class="yd-divider my-1.5" />
      <p
        v-else-if="item.kind === 'group'"
        v-show="!collapsed"
        class="yd-nav-group"
      >
        {{ item.label }}
      </p>
      <template v-else>
        <button
          v-if="item.children?.length"
          type="button"
          class="yd-nav-item"
          :data-active="isActive(item) ? 'true' : undefined"
          :data-collapsed="collapsed ? 'true' : undefined"
          :data-nav-key="item.key"
          :role="itemRole"
          :disabled="item.disabled"
          :tabindex="tabIndexFor(item)"
          :title="collapsed ? item.label : undefined"
          :aria-current="isActive(item) ? 'page' : undefined"
          :aria-expanded="collapsed ? undefined : isExpanded(item) ? 'true' : 'false'"
          @focus="emit('focus-key', item.key)"
          @click="onParentClick(item)"
        >
          <YdIcon v-if="showIcons && item.icon" :name="item.icon" :size="17" decorative class="shrink-0" />
          <span v-if="!collapsed" class="min-w-0 flex-1 truncate text-left">{{ item.label }}</span>
          <YdBadge
            v-if="!collapsed && item.badge !== undefined"
            :count="Number(item.badge) || undefined"
            :label="typeof item.badge === 'string' ? item.badge : undefined"
            tone="primary"
            variant="soft"
          />
          <YdIcon
            v-if="!collapsed"
            name="chevron-right"
            :size="14"
            decorative
            class="shrink-0 text-subtle transition-transform"
            :class="isExpanded(item) ? 'rotate-90' : undefined"
          />
        </button>
        <a
          v-else-if="item.href"
          :href="item.href"
          class="yd-nav-item"
          :data-active="isActive(item) ? 'true' : undefined"
          :data-collapsed="collapsed ? 'true' : undefined"
          :data-nav-key="item.key"
          :role="itemRole"
          :aria-current="isActive(item) ? 'page' : undefined"
          :aria-disabled="item.disabled ? 'true' : undefined"
          :tabindex="tabIndexFor(item)"
          :title="collapsed ? item.label : undefined"
          @focus="emit('focus-key', item.key)"
          @click="onLinkClick(item, $event)"
        >
          <YdIcon v-if="showIcons && item.icon" :name="item.icon" :size="17" decorative class="shrink-0" />
          <span v-if="!collapsed" class="min-w-0 flex-1 truncate">{{ item.label }}</span>
          <YdBadge
            v-if="!collapsed && item.badge !== undefined"
            :count="Number(item.badge) || undefined"
            :label="typeof item.badge === 'string' ? item.badge : undefined"
            tone="primary"
            variant="soft"
          />
        </a>
        <button
          v-else
          type="button"
          class="yd-nav-item"
          :data-active="isActive(item) ? 'true' : undefined"
          :data-collapsed="collapsed ? 'true' : undefined"
          :data-nav-key="item.key"
          :role="itemRole"
          :disabled="item.disabled"
          :tabindex="tabIndexFor(item)"
          :aria-current="isActive(item) ? 'page' : undefined"
          :title="collapsed ? item.label : undefined"
          @focus="emit('focus-key', item.key)"
          @click="onSelect(item)"
        >
          <YdIcon v-if="showIcons && item.icon" :name="item.icon" :size="17" decorative class="shrink-0" />
          <span v-if="!collapsed" class="min-w-0 flex-1 truncate text-left">{{ item.label }}</span>
          <YdBadge
            v-if="!collapsed && item.badge !== undefined"
            :count="Number(item.badge) || undefined"
            :label="typeof item.badge === 'string' ? item.badge : undefined"
            tone="primary"
            variant="soft"
          />
        </button>
        <div
          v-if="item.children?.length && isExpanded(item) && !collapsed"
          class="mt-0.5"
        >
          <YdNavBranch
            :items="item.children"
            :level="level + 1"
            :collapsed="false"
            :active-key="activeKey"
            :expanded-keys="expandedKeys"
            :roving-key="rovingKey"
            :show-icons="showIcons"
            :item-role="itemRole"
            @select="emit('select', $event)"
            @toggle="emit('toggle', $event)"
            @expand-rail="emit('expand-rail', $event)"
            @focus-key="emit('focus-key', $event)"
          />
        </div>
      </template>
    </template>
  </div>
</template>