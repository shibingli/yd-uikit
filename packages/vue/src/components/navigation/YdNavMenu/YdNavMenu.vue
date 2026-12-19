<script setup lang="ts">
/*
 * Horizontal or vertical navigation menu with a collapsible rail and nested items.
 * 支持横向/竖向布局、可折叠侧栏与嵌套项的导航菜单。
 */
import { computed, nextTick, ref, watch } from 'vue'
import { isTypingTarget } from '@yd-uikit/headless'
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
// Horizontal popover state is controlled so a second Enter/Space on the trigger can close it.
// 横向浮层状态受控，使触发器上再次 Enter/Space 能关闭它。
const submenuOpen = ref<Record<string, boolean>>({})
const navRef = ref<HTMLElement | null>(null)
// Sentinel key for the rail toggle so it participates in the single roving tab stop.
// 侧栏开关使用哨兵键，使其参与唯一的漫游 Tab 停靠点。
const RAIL_KEY = '__yd_nav_rail__'
const rovingKey = ref('')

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

interface NavMeta {
  item: YdNavItem
  parentKey: string | null
}

const navIndex = computed(() => {
  const map = new Map<string, NavMeta>()
  const walk = (items: YdNavItem[], parentKey: string | null): void => {
    for (const item of items) {
      map.set(item.key, { item, parentKey })
      if (item.children) walk(item.children, item.key)
    }
  }
  walk(props.items, null)
  return map
})

function isNavigable(item: YdNavItem): boolean {
  return item.kind !== 'group' && item.kind !== 'divider'
}

function firstEnabledKey(items: YdNavItem[]): string {
  for (const item of items) {
    if (isNavigable(item) && !item.disabled) return item.key
  }
  return ''
}

function hasRailToggle(): boolean {
  return props.orientation === 'vertical' && props.collapsible
}

function preferredRovingKey(): string {
  if (props.activeKey) {
    const active = navIndex.value.get(props.activeKey)
    if (active && isNavigable(active.item) && !active.item.disabled) return active.item.key
  }
  return firstEnabledKey(props.items) || (hasRailToggle() ? RAIL_KEY : '')
}

rovingKey.value = preferredRovingKey()

function findNavElement(key: string): HTMLElement | null {
  const root = navRef.value
  if (!root) return null
  for (const element of root.querySelectorAll<HTMLElement>('[data-nav-key]')) {
    if (element.dataset.navKey === key) return element
  }
  return null
}

function entryKey(element: HTMLElement): string {
  return element.dataset.navKey ?? ''
}

function setRoving(key: string): void {
  if (key) rovingKey.value = key
}

function restoreTriggerFocus(key: string): void {
  void nextTick(() => findNavElement(key)?.focus())
}

// A closing teleported panel removes its rows from the document; return the
// roving stop to the trigger so the nav never ends up with zero Tab stops.
// 关闭的浮层面板会移除其行；将漫游停靠点归还触发器，避免导航失去 Tab 停靠点。
function onSubmenuOpenChange(key: string, open: boolean): void {
  if (open) return
  const path = rovingKey.value ? findPath(props.items, rovingKey.value) : null
  if (path && path.includes(key)) rovingKey.value = key
}

function isSubmenuOpen(key: string): boolean {
  return submenuOpen.value[key] === true
}

function setSubmenuOpen(key: string, open: boolean): void {
  submenuOpen.value = { ...submenuOpen.value, [key]: open }
  onSubmenuOpenChange(key, open)
}

/*
 * The popover handles Enter/Space by opening; when its trigger already owns an open
 * panel, toggle it closed and keep focus on the trigger. A capture listener runs before
 * the popover's own trigger handler, so the state read is the pre-keypress state.
 * 浮层自身用 Enter/Space 打开；若触发器已拥有打开的浮层，则改为关闭并把焦点留在触发器上。
 * 捕获阶段监听先于浮层自身的触发器处理执行，读取到的是按键前的状态。
 */
function onSubmenuTriggerKeydown(key: string, event: KeyboardEvent): void {
  if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') return
  if (!isSubmenuOpen(key)) return
  event.preventDefault()
  event.stopImmediatePropagation()
  setSubmenuOpen(key, false)
  rovingKey.value = key
  restoreTriggerFocus(key)
}

/*
 * When a branch collapses while its child owns the roving tab stop, fall back to
 * the nearest visible ancestor so the composite never loses its Tab entry.
 * 分支收起且子项持有漫游停靠点时，回退到最近的可见祖先，确保组合控件不失焦。
 */
function ensureRovingVisible(): void {
  if (!navRef.value) return
  if (rovingKey.value && findNavElement(rovingKey.value)) return
  const path = rovingKey.value ? findPath(props.items, rovingKey.value) : null
  if (path) {
    for (let index = path.length - 1; index >= 0; index -= 1) {
      const key = path[index]
      if (key && findNavElement(key)) {
        rovingKey.value = key
        return
      }
    }
  }
  const fallback = firstEnabledKey(props.items)
  if (fallback) rovingKey.value = fallback
  else rovingKey.value = hasRailToggle() ? RAIL_KEY : ''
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

watch(
  () => props.items,
  () => {
    const entry = navIndex.value.get(rovingKey.value)
    if (!entry || entry.item.disabled) rovingKey.value = preferredRovingKey()
    void nextTick(ensureRovingVisible)
  },
  { deep: false },
)

watch(
  expandedKeys,
  () => {
    void nextTick(ensureRovingVisible)
  },
  { flush: 'post' },
)

watch(
  () => [props.orientation, props.collapsible],
  () => {
    if (rovingKey.value === RAIL_KEY && !hasRailToggle()) rovingKey.value = preferredRovingKey()
    void nextTick(ensureRovingVisible)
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

/*
 * Strict roving tabindex: exactly one visible entry carries tabindex="0";
 * every other entry stays at -1 and arrows/Home/End move both focus and the stop.
 * 严格漫游 tabindex：可见项中仅一个携带 tabindex="0"，其余为 -1，
 * 方向键与 Home/End 同时移动焦点与停靠点。
 */
function visibleEntries(): HTMLElement[] {
  const root = navRef.value
  if (!root) return []
  const candidates = root.querySelectorAll<HTMLElement>(
    'button.yd-nav-item:not(:disabled), a.yd-nav-item:not([aria-disabled="true"])',
  )
  return Array.from(candidates).filter((element) => !element.closest('[aria-hidden="true"]'))
}

function firstChildEntry(element: HTMLElement): HTMLElement | null {
  const branch = element.nextElementSibling
  if (!branch) return null
  return branch.querySelector<HTMLElement>(
    'button.yd-nav-item:not(:disabled), a.yd-nav-item:not([aria-disabled="true"])',
  )
}

function parentEntry(key: string): HTMLElement | null {
  const parentKey = navIndex.value.get(key)?.parentKey
  return parentKey ? findNavElement(parentKey) : null
}

function focusEntry(element: HTMLElement | undefined | null): void {
  if (!element) return
  const key = entryKey(element)
  if (key) rovingKey.value = key
  element.focus()
}

function activateEntry(element: HTMLElement): void {
  // Click delegation keeps links, buttons and disclosure recursion in one path.
  // 通过 click 复用链接、按钮与展开递归的既有路径。
  element.click()
}

function onNavKeydown(event: KeyboardEvent): void {
  if (isTypingTarget(event.target)) return
  // Trigger-level handlers (for example the horizontal popover) win first.
  // 触发器自身的处理（如水平浮层）优先。
  if (event.defaultPrevented) return
  const key = event.key
  const vertical = props.orientation === 'vertical'
  const entries = visibleEntries()
  if (entries.length === 0) return

  const active = document.activeElement
  let currentIndex = entries.findIndex(
    (entry) => entry === active || (active instanceof Node && entry.contains(active)),
  )
  if (currentIndex < 0) currentIndex = entries.findIndex((entry) => entryKey(entry) === rovingKey.value)
  const current = currentIndex >= 0 ? entries[currentIndex] : null
  const currentKey = current ? entryKey(current) : ''
  const currentItem = currentKey ? navIndex.value.get(currentKey)?.item : undefined

  if (key === 'ArrowDown' || key === 'ArrowUp') {
    if (!vertical && key === 'ArrowDown' && current?.getAttribute('aria-haspopup')) return
    event.preventDefault()
    const step = key === 'ArrowDown' ? 1 : -1
    const nextIndex =
      currentIndex < 0
        ? step > 0
          ? 0
          : entries.length - 1
        : (currentIndex + step + entries.length) % entries.length
    focusEntry(entries[nextIndex])
    return
  }

  if (key === 'ArrowRight' || key === 'ArrowLeft') {
    event.preventDefault()
    if (!vertical) {
      const step = key === 'ArrowRight' ? 1 : -1
      const nextIndex =
        currentIndex < 0
          ? step > 0
            ? 0
            : entries.length - 1
          : (currentIndex + step + entries.length) % entries.length
      focusEntry(entries[nextIndex])
      return
    }
    if (!currentItem) return
    const hasChildren = Boolean(currentItem.children?.length)
    const expanded = expandedKeys.value.includes(currentItem.key)
    if (key === 'ArrowRight') {
      if (!hasChildren) return
      if (!expanded) {
        toggle(currentItem.key)
        return
      }
      focusEntry(firstChildEntry(current ?? entries[currentIndex]))
      return
    }
    if (hasChildren && expanded) {
      toggle(currentItem.key)
      focusEntry(current)
      return
    }
    focusEntry(parentEntry(currentKey))
    return
  }

  if (key === 'Home' || key === 'End') {
    event.preventDefault()
    focusEntry(key === 'Home' ? entries[0] : entries[entries.length - 1])
    return
  }

  if (key === 'Enter' || key === ' ' || key === 'Spacebar') {
    if (!current) return
    // Horizontal submenu triggers are opened by YdPopover's own key handler.
    // 水平子菜单触发器由 YdPopover 自身的键盘处理打开。
    if (!vertical && current.getAttribute('aria-haspopup')) return
    event.preventDefault()
    activateEntry(current)
    return
  }

  if (key === 'Escape' && vertical) {
    if (!currentKey) return
    const parent = navIndex.value.get(currentKey)?.parentKey
    if (!parent) return
    event.preventDefault()
    if (expandedKeys.value.includes(parent)) toggle(parent)
    focusEntry(findNavElement(parent))
  }
}
</script>

<template>
  <nav
    ref="navRef"
    class="flex min-w-0 flex-col gap-1"
    :class="orientation === 'horizontal' ? 'flex-row items-center' : undefined"
    :aria-label="navLabel"
    @keydown="onNavKeydown"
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
        :roving-key="rovingKey"
        :show-icons="showIcons"
        :aria-label="navLabel"
        @select="select"
        @toggle="toggle"
        @expand-rail="expandRail"
        @focus-key="setRoving"
      />
    </div>
    <div v-else class="yd-nav yd-nav-horizontal min-w-0 flex-1">
      <template v-for="item in items" :key="item.key">
        <hr v-if="item.kind === 'divider'" class="mx-1 h-5 w-px shrink-0 border-0 bg-border" />
        <span v-else-if="item.kind === 'group'" class="px-2 text-xs font-semibold text-subtle">{{ item.label }}</span>
        <YdPopover
          v-else-if="item.children?.length"
          placement="bottom-start"
          :title="item.label"
          :open="isSubmenuOpen(item.key)"
          @update:open="setSubmenuOpen(item.key, $event)"
        >
          <template #trigger="{ attrs }">
            <button
              type="button"
              class="yd-nav-item w-auto"
              :data-active="isActive(item) ? 'true' : undefined"
              :data-nav-key="item.key"
              :aria-current="isActive(item) ? 'page' : undefined"
              :tabindex="rovingKey === item.key ? 0 : -1"
              :disabled="item.disabled"
              v-bind="attrs"
              @focus="setRoving(item.key)"
              @keydown.capture="onSubmenuTriggerKeydown(item.key, $event)"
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
              :roving-key="rovingKey"
              :show-icons="showIcons"
              item-role="menuitem"
              @select="
                (selected) => {
                  select(selected)
                  close()
                  restoreTriggerFocus(item.key)
                }
              "
              @toggle="toggle"
              @expand-rail="expandRail"
              @focus-key="setRoving"
            />
          </template>
        </YdPopover>
        <a
          v-else-if="item.href"
          :href="item.href"
          class="yd-nav-item w-auto"
          :data-active="isActive(item) ? 'true' : undefined"
          :data-nav-key="item.key"
          :aria-current="isActive(item) ? 'page' : undefined"
          :aria-disabled="item.disabled ? 'true' : undefined"
          :tabindex="rovingKey === item.key && !item.disabled ? 0 : -1"
          @click="onLinkClick(item, $event)"
          @focus="setRoving(item.key)"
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
          :data-nav-key="item.key"
          :disabled="item.disabled"
          :tabindex="rovingKey === item.key ? 0 : -1"
          :aria-current="isActive(item) ? 'page' : undefined"
          @click="select(item)"
          @focus="setRoving(item.key)"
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
      :data-nav-key="RAIL_KEY"
      :tabindex="rovingKey === RAIL_KEY ? 0 : -1"
      :aria-label="collapsed ? t('nav.expand') : t('nav.collapse')"
      :title="collapsed ? t('nav.expand') : t('nav.collapse')"
      :data-collapsed="collapsed ? 'true' : undefined"
      @focus="setRoving(RAIL_KEY)"
      @click="toggleCollapsed"
    >
      <YdIcon :name="collapsed ? 'panel-left-open' : 'panel-left-close'" :size="16" decorative />
      <span v-if="!collapsed">{{ t('nav.collapse') }}</span>
    </button>
  </nav>
</template>