<script setup lang="ts">
import { vYdStyle } from '@/directives/ydStyle'
/*
 * Flattened tree menu with filtering, selection, cascading checks and roving keyboard focus.
 * 扁平化渲染的菜单树，支持筛选、选择、级联勾选与漫游键盘焦点。
 */
import { fuzzyScore } from '@yd-uikit/headless'
import { computed, nextTick, onMounted, ref, watch, type CSSProperties } from 'vue'
import { useVirtualizer } from '../../../composables/useVirtualizer'
import { useYdI18n } from '../../../config'
import type { YdTreeNode } from '../../../types'
import YdButton from '../../primitives/YdButton/YdButton.vue'
import YdCheckbox from '../../primitives/YdCheckbox/YdCheckbox.vue'
import YdIcon from '../../primitives/YdIcon/YdIcon.vue'
import YdInput from '../../primitives/YdInput/YdInput.vue'
import YdSpinner from '../../primitives/YdSpinner/YdSpinner.vue'
import { createTreeCheckIndex, type TreeCheckState } from './checkIndex'

const props = withDefaults(
  defineProps<{
    nodes: YdTreeNode[]
    selectable?: boolean
    checkable?: boolean
    searchable?: boolean
    defaultExpandAll?: boolean
    loading?: boolean
    emptyText?: string
    ariaLabel?: string
    showExpandControls?: boolean
  }>(),
  {
    selectable: true,
    checkable: false,
    searchable: false,
    defaultExpandAll: false,
    loading: false,
    emptyText: '',
    ariaLabel: undefined,
    showExpandControls: false,
  },
)

const selected = defineModel<string>()
const expandedKeys = defineModel<string[]>('expandedKeys', { default: () => [] })
const checkedKeys = defineModel<string[]>('checkedKeys', { default: () => [] })
const emit = defineEmits<{
  select: [node: YdTreeNode]
  check: [keys: string[]]
  expand: [keys: string[]]
}>()

const { t } = useYdI18n()
const query = ref('')
const focusedKey = ref<string>('')

interface FlatNode {
  node: YdTreeNode
  level: number
  parentKey: string | null
  hasChildren: boolean
  expanded: boolean
}

const nodeMap = computed(() => {
  const map = new Map<string, { node: YdTreeNode; parent: YdTreeNode | null }>()
  // Iterative walk keeps reactive tracking without recursion hazards.
  // 迭代遍历保留响应式追踪且避免递归风险。
  const stack: Array<{ node: YdTreeNode; parent: YdTreeNode | null }> = []
  for (let index = props.nodes.length - 1; index >= 0; index -= 1) {
    const node = props.nodes[index]
    if (node) stack.push({ node, parent: null })
  }
  while (stack.length > 0) {
    const frame = stack.pop()
    if (!frame) break
    map.set(frame.node.key, { node: frame.node, parent: frame.parent })
    const children = frame.node.children ?? []
    for (let index = children.length - 1; index >= 0; index -= 1) {
      const child = children[index]
      if (child) stack.push({ node: child, parent: frame.node })
    }
  }
  return map
})
const parentKeys = computed(() =>
  [...nodeMap.value.values()]
    .filter((entry) => entry.node.children?.length)
    .map((entry) => entry.node.key),
)

function matches(node: YdTreeNode): boolean {
  if (!query.value.trim()) return true
  return fuzzyScore(query.value, `${node.label} ${node.keywords ?? ''}`) >= 0
}

interface TreeNodeMatch {
  node: YdTreeNode
  children: TreeNodeMatch[]
}

function filterNode(node: YdTreeNode): TreeNodeMatch | null {
  const children = (node.children ?? [])
    .map(filterNode)
    .filter((entry): entry is TreeNodeMatch => entry !== null)
  if (!matches(node) && children.length === 0) return null
  return { node, children }
}

const filteredNodes = computed<TreeNodeMatch[]>(() => {
  if (!query.value.trim()) {
    return props.nodes.map((node) => ({ node, children: [] }))
  }
  return props.nodes.map(filterNode).filter((entry): entry is TreeNodeMatch => entry !== null)
})

const rows = computed<FlatNode[]>(() => {
  const result: FlatNode[] = []
  const expandedSet = new Set(expandedKeys.value)
  const walk = (entries: TreeNodeMatch[], level: number, parentKey: string | null): void => {
    for (const entry of entries) {
      const hasChildren = Boolean(entry.node.children?.length)
      const expanded = query.value.trim() ? true : expandedSet.has(entry.node.key)
      result.push({ node: entry.node, level, parentKey, hasChildren, expanded })
      if (hasChildren && expanded) {
        const childMatches = query.value.trim()
          ? entry.children
          : (entry.node.children ?? []).map((node) => ({ node, children: [] }))
        walk(childMatches, level + 1, entry.node.key)
      }
    }
  }
  walk(filteredNodes.value, 0, null)
  return result
})

/*
 * Large visible windows are virtualized with a fixed row height; small trees keep normal flow.
 * 大量可见行使用固定行高虚拟化，小树保持原有文档流。
 */
const VIRTUALIZE_THRESHOLD = 200
const VIRTUAL_ROW_HEIGHT = 36
const VIRTUAL_OVERSCAN = 5
const VIRTUAL_MAX_HEIGHT = '20rem'

const virtualized = computed(() => rows.value.length > VIRTUALIZE_THRESHOLD)
const {
  containerRef,
  virtualizer,
  items: virtualItems,
  totalSize,
  onScroll,
  refresh,
} = useVirtualizer({
  count: () => rows.value.length,
  estimateSize: VIRTUAL_ROW_HEIGHT,
  overscan: VIRTUAL_OVERSCAN,
})

interface RenderedRow extends FlatNode {
  index: number
  start: number
  positioned: boolean
}

// Key-to-index lookup keeps focus and scroll work O(1) for thousands of rows.
// 键到索引的映射让数千行场景下的焦点与滚动定位保持 O(1)。
const rowIndexByKey = computed(() => {
  const map = new Map<string, number>()
  rows.value.forEach((row, index) => map.set(row.node.key, index))
  return map
})

const renderedRows = computed<RenderedRow[]>(() => {
  if (!virtualized.value) {
    return rows.value.map((row, index) => ({ ...row, index, start: 0, positioned: false }))
  }
  const list: RenderedRow[] = []
  const mounted = new Set<number>()
  for (const item of virtualItems.value) {
    const row = rows.value[item.index]
    if (!row) continue
    mounted.add(item.index)
    list.push({ ...row, index: item.index, start: item.start, positioned: true })
  }
  // Keep the roving-tabindex row mounted while it is scrolled outside the window.
  // 漫游焦点行滚出窗口时继续挂载，避免 tabindex 目标消失。
  const focusedIndex = rowIndexByKey.value.get(focusedKey.value) ?? -1
  if (focusedIndex >= 0 && !mounted.has(focusedIndex)) {
    list.push({
      ...rows.value[focusedIndex],
      index: focusedIndex,
      start: virtualizer.getOffsetForIndex(focusedIndex),
      positioned: true,
    })
  }
  list.sort((left, right) => left.index - right.index)
  return list
})

const containerStyle = computed<CSSProperties | undefined>(() =>
  virtualized.value
    ? {
        maxHeight: VIRTUAL_MAX_HEIGHT,
        overflowY: 'auto',
        overscrollBehavior: 'contain',
      }
    : undefined,
)

function rowStyle(row: RenderedRow): CSSProperties {
  const paddingLeft = `${0.5 + row.level * 1.125}rem`
  if (!row.positioned) return { paddingLeft }
  return {
    paddingLeft,
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: `${VIRTUAL_ROW_HEIGHT}px`,
    minHeight: `${VIRTUAL_ROW_HEIGHT}px`,
    transform: `translateY(${row.start}px)`,
  }
}

function handleScroll(event: Event): void {
  if (!virtualized.value) return
  onScroll(event)
}

function syncVirtualWindow(): void {
  const element = containerRef.value
  if (!element) {
    refresh()
    return
  }
  const maxOffset = Math.max(0, totalSize.value - element.clientHeight)
  if (element.scrollTop > maxOffset) element.scrollTop = maxOffset
  virtualizer.setViewportSize(element.clientHeight)
  virtualizer.setScrollOffset(element.scrollTop)
  refresh()
}

function findRowElement(key: string): HTMLElement | null {
  const element = containerRef.value
  if (!element) return null
  for (const row of element.querySelectorAll<HTMLElement>('[data-tree-key]')) {
    if (row.dataset.treeKey === key) return row
  }
  return null
}

/*
 * Cascade checks are maintained by an incremental index: a toggle touches only
 * the subtree plus the ancestor chain, while state queries stay O(1).
 * 级联勾选由增量索引维护：切换只触达子树与祖先链，状态查询保持 O(1)。
 */
let checkIndex = createTreeCheckIndex(props.nodes)
checkIndex.rebuild(checkedKeys.value)
const checkRevision = ref(0)
let internalKeys: Set<string> | null = null

function sameKeySet(keys: readonly string[]): boolean {
  if (!internalKeys || keys.length !== internalKeys.size) return false
  for (const key of keys) {
    if (!internalKeys.has(key)) return false
  }
  return true
}

watch(
  nodeMap,
  () => {
    // Deep mutations recreate the map, so replace the index and its counters.
    // 深层变更会重建映射，因此同时替换索引与计数。
    checkIndex = createTreeCheckIndex(props.nodes)
    checkIndex.rebuild(checkedKeys.value)
    internalKeys = null
    checkRevision.value += 1
  },
  { deep: false },
)

watch(
  checkedKeys,
  (keys) => {
    // Echoes of our own toggle already live in the index; skip the O(n) rebuild.
    // 自身切换回写的值已在索引中，跳过 O(n) 重建。
    if (sameKeySet(keys)) {
      internalKeys = null
      return
    }
    internalKeys = null
    checkIndex.rebuild(keys)
    checkRevision.value += 1
  },
  { deep: false },
)

const checkStates = computed(() => {
  // The revision invalidates the cache when keys or topology change; only the
  // mounted window needs states, so large expanded trees stay O(visible).
  // 键或树结构变化时通过版本号使缓存失效；仅挂载窗口需要状态，
  // 因此大型展开树保持 O(可见行)。
  void checkRevision.value
  const map = new Map<string, TreeCheckState>()
  for (const row of renderedRows.value) map.set(row.node.key, checkIndex.state(row.node.key))
  return map
})

function checkState(node: YdTreeNode): TreeCheckState {
  return checkStates.value.get(node.key) ?? checkIndex.state(node.key)
}

watch(
  () => props.defaultExpandAll,
  (expandAll) => {
    if (expandAll) expandedKeys.value = parentKeys.value
  },
  { immediate: true },
)

watch(
  () => props.nodes,
  () => {
    if (props.defaultExpandAll && expandedKeys.value.length === 0) {
      expandedKeys.value = parentKeys.value
    }
  },
  { deep: false },
)

watch(rows, (list) => {
  if (list.length === 0) {
    focusedKey.value = ''
  } else if (!list.some((row) => row.node.key === focusedKey.value)) {
    focusedKey.value = list[0].node.key
  }
  // Filter, expand and collapse change the window; re-clamp and re-measure it.
  // 筛选、展开与折叠会改变窗口，需要重新钳制滚动位置并测量。
  if (virtualized.value) {
    void nextTick(syncVirtualWindow)
  } else {
    virtualizer.setScrollOffset(0)
    if (containerRef.value) containerRef.value.scrollTop = 0
  }
})

onMounted(() => {
  if (!focusedKey.value && rows.value.length > 0) focusedKey.value = rows.value[0].node.key
})

function isDisabled(node: YdTreeNode): boolean {
  return Boolean(node.disabled)
}

function selectNode(node: YdTreeNode): void {
  if (!props.selectable || isDisabled(node) || node.selectable === false) return
  selected.value = node.key
  emit('select', node)
}

function toggleExpand(node: YdTreeNode): void {
  if (!node.children?.length || isDisabled(node)) return
  const set = new Set(expandedKeys.value)
  if (set.has(node.key)) set.delete(node.key)
  else set.add(node.key)
  expandedKeys.value = [...set]
  emit('expand', expandedKeys.value)
}

function toggleCheck(node: YdTreeNode, checked: boolean): void {
  if (!props.checkable || isDisabled(node)) return
  const next = checkIndex.toggle(node.key, checked)
  internalKeys = new Set(next)
  checkRevision.value += 1
  checkedKeys.value = next
  emit('check', next)
}

function expandAll(): void {
  expandedKeys.value = [...parentKeys.value]
  emit('expand', expandedKeys.value)
}

function collapseAll(): void {
  expandedKeys.value = []
  emit('expand', expandedKeys.value)
}

function focusRow(key: string): void {
  focusedKey.value = key
  if (virtualized.value) {
    const index = rowIndexByKey.value.get(key) ?? -1
    if (index >= 0) {
      const offset = Math.max(0, virtualizer.getScrollOffsetForIndex(index))
      const element = containerRef.value
      if (element) element.scrollTop = offset
      virtualizer.setScrollOffset(offset)
      refresh()
    }
  }
  void nextTick(() => {
    findRowElement(key)?.focus({ preventScroll: virtualized.value })
  })
}

function onKeydown(event: KeyboardEvent): void {
  const list = rows.value
  if (list.length === 0) return
  if (
    event.target instanceof HTMLElement &&
    event.target.closest('input, button, [role="checkbox"]')
  ) {
    return
  }
  const index = rowIndexByKey.value.get(focusedKey.value) ?? -1
  const current = list[index]
  if (!current) return
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    focusRow(list[Math.min(list.length - 1, index + 1)].node.key)
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    focusRow(list[Math.max(0, index - 1)].node.key)
  } else if (event.key === 'Home') {
    event.preventDefault()
    focusRow(list[0].node.key)
  } else if (event.key === 'End') {
    event.preventDefault()
    focusRow(list[list.length - 1].node.key)
  } else if (event.key === 'ArrowRight') {
    event.preventDefault()
    if (current.hasChildren && !current.expanded) toggleExpand(current.node)
    else if (current.hasChildren) {
      const child = list[index + 1]
      if (child) focusRow(child.node.key)
    }
  } else if (event.key === 'ArrowLeft') {
    event.preventDefault()
    if (current.hasChildren && current.expanded) toggleExpand(current.node)
    else if (current.parentKey) focusRow(current.parentKey)
  } else if (event.key === 'Enter') {
    event.preventDefault()
    selectNode(current.node)
  } else if (event.key === ' ') {
    event.preventDefault()
    if (props.checkable) toggleCheck(current.node, checkState(current.node) !== 'checked')
    else selectNode(current.node)
  }
}

function onRowClick(event: MouseEvent, node: YdTreeNode): void {
  const target = event.target
  if (target instanceof Element && target.closest('button, input, [role="checkbox"]')) return
  selectNode(node)
  focusedKey.value = node.key
}

const treeLabel = computed(() => props.ariaLabel || t('tree.label'))
</script>

<template>
  <section class="flex min-w-0 flex-col gap-2" :aria-label="treeLabel">
    <div v-if="searchable || showExpandControls" class="flex items-center gap-1">
      <YdInput
        v-if="searchable"
        v-model="query"
        size="sm"
        prefix-icon="search"
        :placeholder="t('tree.search')"
        :aria-label="t('tree.search')"
        clearable
      />
      <YdButton
        v-if="showExpandControls"
        variant="ghost"
        size="sm"
        icon-only
        icon="chevrons-down"
        :aria-label="t('common.expand')"
        :title="t('common.expand')"
        @click="expandAll"
      />
      <YdButton
        v-if="showExpandControls"
        variant="ghost"
        size="sm"
        icon-only
        icon="chevrons-up"
        :aria-label="t('common.collapse')"
        :title="t('common.collapse')"
        @click="collapseAll"
      />
    </div>
    <div
      v-if="loading"
      class="flex items-center justify-center gap-2 py-8 text-sm text-muted"
      role="status"
    >
      <YdSpinner :size="16" />
      {{ t('tree.loading') }}
    </div>
    <div v-else-if="rows.length === 0" class="py-6 text-center text-sm text-subtle" role="status">
      {{ emptyText || t('tree.empty') }}
    </div>
    <div
      v-else
      ref="containerRef"
      class="yd-tree"
      role="tree"
      :aria-label="treeLabel"
      :aria-multiselectable="checkable ? 'true' : undefined"
      v-yd-style="containerStyle"
      @keydown="onKeydown"
      @scroll.passive="handleScroll"
    >
      <div
        data-tree-spacer
        role="none"
        :class="virtualized ? undefined : 'flex flex-col gap-0.5'"
        v-yd-style="
          virtualized
            ? { position: 'relative', height: `${totalSize}px`, flexShrink: 0 }
            : undefined
        "
      >
        <div
          v-for="row in renderedRows"
          :key="row.node.key"
          class="yd-tree-row"
          :data-tree-key="row.node.key"
          :data-selected="selected === row.node.key ? 'true' : undefined"
          :data-disabled="isDisabled(row.node) ? 'true' : undefined"
          v-yd-style="rowStyle(row)"
          role="treeitem"
          :aria-level="row.level + 1"
          :aria-expanded="row.hasChildren ? (row.expanded ? 'true' : 'false') : undefined"
          :aria-selected="selectable ? (selected === row.node.key ? 'true' : 'false') : undefined"
          :aria-checked="
            checkable
              ? checkState(row.node) === 'checked'
                ? 'true'
                : checkState(row.node) === 'indeterminate'
                  ? 'mixed'
                  : 'false'
              : undefined
          "
          :aria-disabled="isDisabled(row.node) ? 'true' : undefined"
          :tabindex="focusedKey === row.node.key ? 0 : -1"
          @click="onRowClick($event, row.node)"
          @focus="focusedKey = row.node.key"
        >
          <button
            v-if="row.hasChildren"
            type="button"
            class="yd-tree-toggle"
            :aria-label="row.expanded ? t('tree.collapse') : t('tree.expand')"
            tabindex="-1"
            @click.stop="toggleExpand(row.node)"
          >
            <YdIcon
              name="chevron-right"
              :size="14"
              decorative
              class="transition-transform"
              :class="row.expanded ? 'rotate-90' : undefined"
            />
          </button>
          <span v-else class="w-5 shrink-0" />
          <YdCheckbox
            v-if="checkable"
            :model-value="checkState(row.node) === 'checked'"
            :indeterminate="checkState(row.node) === 'indeterminate'"
            hide-label
            :label="row.node.label"
            :disabled="isDisabled(row.node)"
            :tabindex="-1"
            @click.stop
            @update:model-value="(checked) => toggleCheck(row.node, checked)"
          />
          <YdIcon
            v-if="row.node.icon"
            :name="row.node.icon"
            :size="15"
            decorative
            class="shrink-0 text-subtle"
          />
          <span class="min-w-0 flex-1 truncate">
            <slot name="label" :node="row.node" :level="row.level">{{ row.node.label }}</slot>
          </span>
          <slot name="actions" :node="row.node" />
        </div>
      </div>
    </div>
  </section>
</template>
