<script setup lang="ts">
/*
 * Tenant switcher in dropdown or flat-list form with search and current marker.
 * 下拉或平铺列表形式的租户切换器，支持搜索与当前标记。
 */
import { computed, ref, watch } from 'vue'
import { filterFuzzy } from '@yd-uikit/headless'
import { useYdI18n } from '../../../config'
import type { YdSize, YdTenant } from '../../../types'
import YdAvatar from '../../primitives/YdAvatar/YdAvatar.vue'
import YdIcon from '../../primitives/YdIcon/YdIcon.vue'
import YdInput from '../../primitives/YdInput/YdInput.vue'
import YdSpinner from '../../primitives/YdSpinner/YdSpinner.vue'
import YdPopover from '../../overlays/YdPopover/YdPopover.vue'

const props = withDefaults(
  defineProps<{
    tenants: YdTenant[]
    variant?: 'dropdown' | 'list'
    searchable?: boolean
    loading?: boolean
    disabled?: boolean
    size?: YdSize
    ariaLabel?: string
  }>(),
  {
    variant: 'dropdown',
    searchable: true,
    loading: false,
    disabled: false,
    size: 'sm',
    ariaLabel: undefined,
  },
)

const model = defineModel<string>()
const emit = defineEmits<{ change: [tenant: YdTenant] }>()
const { t, locale } = useYdI18n()
const query = ref('')
const current = computed(() => props.tenants.find((tenant) => tenant.value === model.value))
const filtered = computed(() =>
  filterFuzzy(props.tenants, query.value, (tenant) => [tenant.label, tenant.description ?? '']),
)
/*
 * Keep the visible tenant name inside the trigger's accessible name so
 * label-content-name-mismatch never hides which tenant is selected.
 * 让触发按钮的可访问名称包含可见租户名，避免 label-content-name-mismatch 隐藏当前租户。
 */
const triggerLabel = computed(() => {
  const base = props.ariaLabel || t('tenant.switch')
  const visible = current.value?.label || t('tenant.switch')
  if (!visible || base.includes(visible)) return base
  return `${base}${locale.value.startsWith('zh') ? '，' : ', '}${visible}`
})

watch(
  () => props.variant,
  () => {
    query.value = ''
  },
)

function choose(tenant: YdTenant): void {
  if (tenant.disabled) return
  model.value = tenant.value
  emit('change', tenant)
}
</script>

<template>
  <div class="inline-flex min-w-0">
    <YdPopover
      v-if="variant === 'dropdown'"
    placement="bottom-start"
    :title="t('tenant.switch')"
    :aria-label="ariaLabel || t('tenant.switch')"
  >
    <template #trigger="{ attrs, open }">
      <button
        type="button"
        class="yd-input-shell yd-select-trigger min-w-0 justify-center sm:min-w-44 sm:justify-start"
        :data-size="size === 'md' ? undefined : size"
        :data-disabled="disabled ? 'true' : undefined"
        :disabled="disabled"
        :aria-label="triggerLabel"
        v-bind="attrs"
      >
        <YdAvatar v-if="current" :src="current.avatar" icon="building-complex" size="sm" aria-hidden="true" />
        <span class="hidden min-w-0 flex-1 truncate text-left text-sm sm:block" :class="current ? 'text-foreground' : 'text-subtle'">
          {{ current?.label || t('tenant.switch') }}
        </span>
        <YdIcon name="chevron-down" :size="14" decorative class="hidden shrink-0 text-subtle sm:block" :class="open ? 'rotate-180' : undefined" />
      </button>
    </template>
    <template #default="{ close }">
      <div class="flex w-72 flex-col gap-1">
        <YdInput
        v-if="searchable"
        v-model="query"
          size="sm"
          prefix-icon="search"
          :placeholder="t('tenant.search')"
          :aria-label="t('tenant.search')"
        />
        <div v-if="loading" class="flex items-center justify-center gap-2 py-4 text-xs text-subtle">
          <YdSpinner :size="14" decorative />
          {{ t('tenant.loading') }}
        </div>
        <div v-else class="max-h-64 overflow-y-auto" role="listbox" :aria-label="t('tenant.label')">
          <button
            v-for="tenant in filtered"
            :key="tenant.value"
            type="button"
            class="yd-menu-item"
            role="option"
            :aria-selected="tenant.value === model ? 'true' : 'false'"
            :disabled="tenant.disabled"
            @click="choose(tenant); close()"
          >
            <YdAvatar :src="tenant.avatar" :name="tenant.label" size="sm" aria-hidden="true" />
            <span class="min-w-0 flex-1">
              <span class="block truncate text-sm">{{ tenant.label }}</span>
              <span v-if="tenant.description" class="block truncate text-[11px] text-subtle">{{ tenant.description }}</span>
            </span>
            <YdIcon v-if="tenant.value === model" name="check" :size="14" decorative class="text-primary" />
          </button>
          <p v-if="filtered.length === 0" class="py-4 text-center text-xs text-subtle">{{ t('tenant.empty') }}</p>
        </div>
      </div>
    </template>
  </YdPopover>

  <div v-else class="flex flex-col gap-1" role="listbox" :aria-label="ariaLabel || t('tenant.label')">
    <button
      v-for="tenant in filtered"
      :key="tenant.value"
      type="button"
      class="yd-menu-item"
      role="option"
      :aria-selected="tenant.value === model ? 'true' : 'false'"
      :disabled="disabled || tenant.disabled"
      @click="choose(tenant)"
    >
      <YdAvatar :src="tenant.avatar" :name="tenant.label" size="sm" aria-hidden="true" />
      <span class="min-w-0 flex-1">
        <span class="block truncate">{{ tenant.label }}</span>
        <span v-if="tenant.description" class="block truncate text-[11px] text-subtle">{{ tenant.description }}</span>
      </span>
      <span v-if="tenant.value === model" class="text-[11px] text-primary">{{ t('tenant.current') }}</span>
    </button>
    <p v-if="filtered.length === 0" class="py-3 text-center text-xs text-subtle">{{ t('tenant.empty') }}</p>
    </div>
  </div>
</template>