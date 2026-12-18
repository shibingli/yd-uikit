<script setup lang="ts">
/*
 * Uniform state boundary: pages pass a state instead of writing v-if chains.
 * 统一状态边界：页面传入状态，而不是自写 v-if 链。
 */
import { computed } from 'vue'
import { useYdI18n } from '../../../config'
import YdEmptyState from '../YdEmptyState/YdEmptyState.vue'
import YdErrorState from '../YdErrorState/YdErrorState.vue'
import YdLoadingState from '../YdLoadingState/YdLoadingState.vue'
import YdUnauthorizedState from '../YdUnauthorizedState/YdUnauthorizedState.vue'
import YdAlert from '../YdAlert/YdAlert.vue'
import type { YdContentState } from './types'

const props = withDefaults(
  defineProps<{
    state?: YdContentState
    loadingLabel?: string
    emptyTitle?: string
    emptyDescription?: string
    emptyActionLabel?: string
    errorTitle?: string
    errorDescription?: string
    errorCode?: string
    requestId?: string
    partialTitle?: string
    partialDescription?: string
    unauthorizedTitle?: string
    unauthorizedDescription?: string
    skeleton?: boolean
  }>(),
  {
    state: 'success',
    loadingLabel: '',
    emptyTitle: '',
    emptyDescription: '',
    emptyActionLabel: '',
    errorTitle: '',
    errorDescription: '',
    errorCode: '',
    requestId: '',
    partialTitle: '',
    partialDescription: '',
    unauthorizedTitle: '',
    unauthorizedDescription: '',
    skeleton: false,
  },
)

const emit = defineEmits<{ retry: []; emptyAction: []; unauthorizedAction: [] }>()
const { t } = useYdI18n()
const isReady = computed(() => props.state === 'success' || props.state === 'partial')
</script>

<template>
  <div class="min-w-0">
    <template v-if="state === 'partial'">
      <YdAlert
        tone="warning"
        class="mb-3"
        :title="partialTitle || t('state.partial_title')"
      >
        {{ partialDescription || t('state.partial_description') }}
      </YdAlert>
      <slot name="partial" />
      <slot />
    </template>
    <slot v-else-if="state === 'loading'" name="loading">
      <YdLoadingState :label="loadingLabel" :skeleton="skeleton" />
    </slot>
    <slot v-else-if="state === 'error'" name="error">
      <YdErrorState
        :title="errorTitle"
        :description="errorDescription"
        :code="errorCode"
        :request-id="requestId"
        @retry="emit('retry')"
      />
    </slot>
    <slot v-else-if="state === 'empty'" name="empty">
      <YdEmptyState
        :title="emptyTitle"
        :description="emptyDescription"
        :action-label="emptyActionLabel"
        @action="emit('emptyAction')"
      />
    </slot>
    <slot v-else-if="state === 'unauthorized'" name="unauthorized">
      <YdUnauthorizedState
        :title="unauthorizedTitle"
        :description="unauthorizedDescription"
        :action-label="emptyActionLabel"
        @action="emit('unauthorizedAction')"
      />
    </slot>
    <slot v-else-if="isReady" />
  </div>
</template>