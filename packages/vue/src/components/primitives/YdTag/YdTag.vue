<script setup lang="ts">
/*
 * Compact tag with an optional icon and close action.
 * 可带图标与关闭操作的紧凑标签。
 */
import { computed } from 'vue'
import { useYdI18n } from '../../../config'
import YdIcon from '../YdIcon/YdIcon.vue'

const props = withDefaults(
  defineProps<{
    icon?: string
    closable?: boolean
    closeLabel?: string
    disabled?: boolean
  }>(),
  {
    icon: undefined,
    closable: false,
    closeLabel: '',
    disabled: false,
  },
)

const emit = defineEmits<{ close: [] }>()
const { t } = useYdI18n()
const resolvedCloseLabel = computed(() => props.closeLabel || t('common.remove'))
</script>

<template>
  <span class="yd-tag">
    <YdIcon v-if="icon" :name="icon" :size="12" decorative />
    <slot />
    <button
      v-if="closable"
      type="button"
      class="inline-grid size-4 place-items-center rounded-sm text-subtle"
      :aria-label="resolvedCloseLabel"
      :disabled="disabled"
      @click="emit('close')"
    >
      <YdIcon name="x" :size="12" decorative />
    </button>
  </span>
</template>