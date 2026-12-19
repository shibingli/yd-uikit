<script setup lang="ts">
/*
 * Searchable command palette with roving active item and keyboard execution.
 * 可检索命令面板，支持活动项漫游与键盘执行。
 */
import { filterFuzzy } from '@yd-uikit/headless'
import { computed, nextTick, ref, useId, watch } from 'vue'
import { useYdConfig, useYdI18n } from '../../../config'
import type { YdCommandItem } from '../../../types'
import { useOverlay } from '../../../composables/useOverlay'
import YdIcon from '../../primitives/YdIcon/YdIcon.vue'

const props = withDefaults(
  defineProps<{
    items: YdCommandItem[]
    placeholder?: string
    emptyText?: string
    ariaLabel?: string
    closeOnSelect?: boolean
  }>(),
  {
    placeholder: undefined,
    emptyText: undefined,
    ariaLabel: undefined,
    closeOnSelect: true,
  },
)

const open = defineModel<boolean>({ default: false })
const emit = defineEmits<{ select: [item: YdCommandItem] }>()
const { t } = useYdI18n()
const config = useYdConfig()
const autoId = useId()
const listboxId = `yd-command-list-${autoId}`
const query = ref('')
const activeIndex = ref(0)
const panelRef = ref<HTMLElement | null>(null)
const inputRef = ref<HTMLInputElement | null>(null)
const teleportTarget = computed(() => config.teleportTo.value ?? 'body')

const filtered = computed(() =>
  filterFuzzy(props.items, query.value, (item) => [
    item.label,
    item.description ?? '',
    item.keywords ?? '',
    item.group ?? '',
  ]),
)
const groups = computed(() => {
  const result: Array<{ group: string; items: Array<{ item: YdCommandItem; index: number }> }> = []
  filtered.value.forEach((item, index) => {
    const group = item.group ?? ''
    let entry = result.at(-1)
    if (!entry || entry.group !== group) {
      entry = { group, items: [] }
      result.push(entry)
    }
    entry.items.push({ item, index })
  })
  return result
})
const activeItem = computed(() => filtered.value[activeIndex.value] ?? null)

watch(open, (value) => {
  if (value) {
    query.value = ''
    activeIndex.value = 0
    // Focus is owned by useOverlay's initialFocus so the opener is recorded before focus moves.
    // 焦点由 useOverlay 的 initialFocus 管理，确保先记录打开者再移动焦点。
  }
})

watch(filtered, () => {
  if (activeIndex.value >= filtered.value.length) activeIndex.value = Math.max(0, filtered.value.length - 1)
})

useOverlay({
  open,
  containerRef: panelRef,
  initialFocus: inputRef,
  onClose: close,
  closeOnEscape: true,
})

function close(): void {
  open.value = false
}

function move(direction: 1 | -1): void {
  const length = filtered.value.length
  if (length === 0) return
  activeIndex.value = (activeIndex.value + direction + length) % length
  void nextTick(() => {
    panelRef.value
      ?.querySelector<HTMLElement>(`[data-command-index="${activeIndex.value}"]`)
      ?.scrollIntoView?.({ block: 'nearest' })
  })
}

function execute(item: YdCommandItem): void {
  if (item.disabled) return
  emit('select', item)
  if (props.closeOnSelect) close()
  void item.action()
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    move(1)
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    move(-1)
  } else if (event.key === 'Home') {
    event.preventDefault()
    activeIndex.value = 0
  } else if (event.key === 'End') {
    event.preventDefault()
    activeIndex.value = Math.max(0, filtered.value.length - 1)
  } else if (event.key === 'Enter') {
    event.preventDefault()
    if (activeItem.value) execute(activeItem.value)
  } else if (event.key === 'Escape') {
    event.preventDefault()
    close()
  }
}

function optionId(index: number): string {
  return `${listboxId}-option-${index}`
}
</script>

<template>
  <Teleport :to="teleportTarget">
    <div v-if="open" class="yd-overlay" data-command="true" @click.self="close">
      <section
        ref="panelRef"
        class="yd-command"
        role="dialog"
        aria-modal="true"
        :aria-label="ariaLabel || t('command.placeholder')"
      >
        <input
          ref="inputRef"
          v-model="query"
          class="yd-command-input"
          type="text"
          role="combobox"
          :placeholder="placeholder || t('command.placeholder')"
          aria-autocomplete="list"
          :aria-expanded="'true'"
          :aria-controls="listboxId"
          :aria-activedescendant="activeItem ? optionId(activeIndex) : undefined"
          @keydown="onKeydown"
        />
        <div :id="listboxId" class="yd-command-list" role="listbox" :aria-label="t('command.navigate')">
          <div
            v-for="(group, groupIndex) in groups"
            :key="group.group || 'default'"
            class="yd-command-group"
            role="group"
            :aria-labelledby="
              group.group ? `${listboxId}-group-${groupIndex}` : undefined
            "
          >
            <p v-if="group.group" :id="`${listboxId}-group-${groupIndex}`" class="yd-menu-label">
              {{ group.group }}
            </p>
            <button
              v-for="entry in group.items"
              :id="optionId(entry.index)"
              :key="entry.item.id"
              type="button"
              class="yd-menu-item"
              role="option"
              tabindex="-1"
              :data-command-index="entry.index"
              :data-active="activeIndex === entry.index ? 'true' : undefined"
              :aria-selected="activeIndex === entry.index ? 'true' : 'false'"
              :aria-disabled="entry.item.disabled ? 'true' : undefined"
              :disabled="entry.item.disabled"
              @mouseenter="activeIndex = entry.index"
              @click="execute(entry.item)"
            >
              <YdIcon v-if="entry.item.icon" :name="entry.item.icon" :size="15" decorative class="text-subtle" />
              <span class="min-w-0 flex-1">
                <span class="block truncate">{{ entry.item.label }}</span>
                <span v-if="entry.item.description" class="block truncate text-xs text-subtle">
                  {{ entry.item.description }}
                </span>
              </span>
              <YdIcon name="arrow-right" :size="13" decorative class="text-subtle" />
            </button>
          </div>
        </div>
        <p
          v-if="filtered.length === 0"
          class="px-3 py-8 text-center text-sm text-subtle"
          role="status"
        >
          {{ emptyText || t('command.empty') }}
        </p>
        <footer class="border-t border-border px-3 py-2 text-xs text-subtle">
          {{ t('command.hint') }}
        </footer>
      </section>
    </div>
  </Teleport>
</template>