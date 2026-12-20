<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  YdAlert,
  YdButton,
  YdCard,
  YdCol,
  YdCommandPalette,
  YdConfirmDialog,
  YdDialog,
  YdDrawer,
  YdEmptyState,
  YdErrorState,
  YdFormField,
  YdInput,
  YdLoadingState,
  YdMessage,
  YdPageHeader,
  YdPopover,
  YdRow,
  YdSpinner,
  YdStateShell,
  YdTextarea,
  YdTooltip,
  YdUnauthorizedState,
  message,
  useToast,
  type YdCommandItem,
  type YdContentState,
  type YdMessageApi,
} from '@yd-uikit/vue'
import { usePlaygroundI18n } from '../i18n'

const { t, locale } = usePlaygroundI18n()
const toast = useToast()
const dialogOpen = ref(false)
const drawerOpen = ref(false)
const confirmOpen = ref(false)
const commandOpen = ref(false)
const showMessage = ref(true)
const dialogName = ref('')
const messageText = ref('')
const messageRef = ref<YdMessageApi | null>(null)
const shellState = ref<YdContentState>('empty')
const shellStates = computed<Array<{ value: YdContentState; label: string }>>(() => [
  { value: 'loading', label: t('feedback.state_loading') },
  { value: 'empty', label: t('feedback.state_empty') },
  { value: 'error', label: t('feedback.state_error') },
  { value: 'unauthorized', label: t('feedback.state_unauthorized') },
  { value: 'partial', label: t('feedback.state_partial') },
  { value: 'success', label: t('feedback.state_success') },
])

const commands = computed<YdCommandItem[]>(() => [
  {
    id: 'new-project',
    label: t('feedback.command_new'),
    description: t('feedback.command_new_desc'),
    icon: 'plus',
    group: t('feedback.command_group_action'),
    action: () => {
      toast.success(t('feedback.project_created'))
    },
  },
  {
    id: 'open-settings',
    label: t('feedback.command_open'),
    description: t('feedback.command_open_desc'),
    icon: 'settings',
    group: t('feedback.command_group_nav'),
    action: () => {
      drawerOpen.value = true
    },
  },
  {
    id: 'copy-link',
    label: t('feedback.command_copy'),
    description: t('feedback.command_copy_desc'),
    icon: 'link',
    group: t('feedback.command_group_action'),
    action: () => {
      message.success(t('feedback.link_copied'))
    },
  },
  {
    id: 'archive',
    label: t('feedback.command_archive'),
    description: t('feedback.command_archive_desc'),
    icon: 'folder',
    group: t('feedback.command_group_danger'),
    disabled: true,
    action: () => undefined,
  },
])
const currentLocaleLabel = computed(() =>
  locale.value === 'zh-CN' ? t('feedback.locale_chinese') : t('feedback.locale_english'),
)

function submitDialog(): void {
  dialogOpen.value = false
  toast.success(
    t('feedback.saved_message', { name: dialogName.value || t('feedback.unnamed') }),
    t('feedback.saved_toast'),
  )
}

function confirmDelete(): void {
  toast.error(t('feedback.deleted_message'), t('feedback.deleted_title'))
}

function showUndoToast(): void {
  toast.show({
    title: t('feedback.undo_title'),
    message: t('feedback.undo_message'),
    tone: 'warning',
    duration: 8000,
    action: {
      label: t('feedback.undo_action'),
      onClick: () => {
        toast.success(t('feedback.undo_done'), t('feedback.undo_done_title'))
      },
    },
  })
}

function openMessage(): void {
  messageRef.value?.open({
    title: t('feedback.message_open_title'),
    message: t('feedback.message_open_text'),
    tone: 'info',
  })
}

function showSuccessMessage(): void {
  messageRef.value?.success(t('feedback.message_success_text'), t('feedback.message_success_title'))
}

function showErrorMessage(): void {
  messageRef.value?.error(t('feedback.message_error_text'), t('feedback.message_error_title'))
}

function retryState(): void {
  toast.info(t('feedback.state_retried'))
}

function createEmptyProject(): void {
  toast.info(t('feedback.project_created'))
}
</script>

<template>
  <!-- eslint-disable vue/no-restricted-html-elements -->
  <div class="demo-section">
    <YdPageHeader
      :title="t('feedback.title')"
      :description="t('feedback.description')"
    >
      <template #actions>
        <YdButton variant="outline" tone="neutral" icon="command" @click="commandOpen = true">
          {{ t('feedback.open_palette') }}
        </YdButton>
      </template>
    </YdPageHeader>

    <YdRow :gutter="16" :row-gutter="16">
      <YdCol :span="24" :lg="12">
        <YdCard :title="t('feedback.dialogs_title')">
          <div class="demo-row">
            <YdButton icon="panel-right" @click="dialogOpen = true">
              {{ t('feedback.open_dialog') }}
            </YdButton>
            <YdButton variant="outline" tone="neutral" icon="panel-right" @click="drawerOpen = true">
              {{ t('feedback.open_drawer') }}
            </YdButton>
            <YdButton variant="soft" tone="danger" icon="trash" @click="confirmOpen = true">
              {{ t('feedback.delete_project') }}
            </YdButton>
          </div>
          <p class="mt-3 text-xs text-muted">
            {{ t('feedback.dialogs_note') }}
          </p>
        </YdCard>
      </YdCol>

      <YdCol :span="24" :lg="12">
        <YdCard :title="t('feedback.toasts_title')">
          <div class="demo-row">
            <YdButton
              variant="soft"
              tone="success"
              icon="circle-check"
              @click="toast.success(t('feedback.toast_saved'), t('feedback.toast_success'))"
            >
              {{ t('feedback.success_toast') }}
            </YdButton>
            <YdButton
              variant="soft"
              tone="danger"
              icon="circle-x"
              @click="toast.error(t('feedback.toast_save_failed'), t('feedback.toast_error'))"
            >
              {{ t('feedback.error_toast') }}
            </YdButton>
            <YdButton
              variant="soft"
              tone="warning"
              icon="triangle-exclamation-point"
              @click="toast.warning(t('feedback.toast_quota'), t('feedback.toast_warning'))"
            >
              {{ t('feedback.warning_toast') }}
            </YdButton>
            <YdButton
              variant="soft"
              tone="warning"
              icon="undo-2"
              @click="showUndoToast"
            >
              {{ t('feedback.undo_toast') }}
            </YdButton>
            <YdButton
              variant="soft"
              tone="info"
              icon="info"
              @click="message.info(t('feedback.global_message_text'))"
            >
              {{ t('feedback.global_message') }}
            </YdButton>
          </div>
          <p class="mt-3 text-xs text-subtle">
            {{ t('feedback.toast_action_note') }}
          </p>
          <div class="mt-3 flex flex-col gap-2">
            <YdMessage
              v-if="showMessage"
              tone="info"
              :title="t('feedback.inline_title')"
              closable
              :message="t('feedback.inline_text')"
              @close="showMessage = false"
            />
            <YdAlert tone="success" :title="t('feedback.recoverable_title')">
              {{ t('feedback.recoverable_text') }}
            </YdAlert>
          </div>
        </YdCard>
      </YdCol>
    </YdRow>

    <YdRow :gutter="16" :row-gutter="16">
      <YdCol :span="24" :xl="14">
        <YdCard :title="t('feedback.states_title')" :description="t('feedback.states_desc')">
          <div class="grid gap-3 sm:grid-cols-2">
            <div class="rounded-card border border-border p-3">
              <p class="demo-label">{{ t('feedback.spinner_title') }}</p>
              <div class="demo-row">
                <YdSpinner :size="14" decorative />
                <YdSpinner :size="20" />
                <YdSpinner :size="28" :label="t('overview.processing')" />
              </div>
            </div>
            <div class="rounded-card border border-border">
              <YdEmptyState
                compact
                :action-label="t('feedback.create_project')"
                @action="createEmptyProject"
              />
            </div>
            <div class="rounded-card border border-border">
              <YdErrorState compact code="ERR_LOAD_FAILED" @retry="retryState" />
            </div>
            <div class="rounded-card border border-border">
              <YdLoadingState />
            </div>
            <div class="rounded-card border border-border sm:col-span-2">
              <YdUnauthorizedState />
            </div>
          </div>
        </YdCard>
      </YdCol>
      <YdCol :span="24" :xl="10">
        <YdCard
          :title="t('feedback.state_shell_title')"
          :description="t('feedback.state_shell_desc')"
        >
          <div
            class="yd-segmented mb-3 flex-wrap"
            role="group"
            :aria-label="t('feedback.state_shell_aria')"
          >
            <button
              v-for="option in shellStates"
              :key="option.value"
              type="button"
              class="yd-tab px-2.5 text-xs"
              data-variant="segment"
              :aria-pressed="shellState === option.value ? 'true' : 'false'"
              @click="shellState = option.value"
            >
              {{ option.label }}
            </button>
          </div>
          <YdStateShell :state="shellState" @retry="retryState">
            <div class="rounded-card bg-surface-2 p-4 text-sm text-muted">
              {{ t('feedback.state_content') }}
            </div>
          </YdStateShell>
        </YdCard>
      </YdCol>
    </YdRow>

    <YdCard :title="t('feedback.message_api_title')" :description="t('feedback.message_api_desc')">
      <YdMessage ref="messageRef" />
      <div class="demo-row">
        <YdButton icon="info" @click="openMessage">{{ t('feedback.message_open') }}</YdButton>
        <YdButton variant="soft" tone="success" icon="circle-check" @click="showSuccessMessage">
          {{ t('feedback.message_success') }}
        </YdButton>
        <YdButton variant="soft" tone="danger" icon="circle-x" @click="showErrorMessage">
          {{ t('feedback.message_error') }}
        </YdButton>
      </div>
    </YdCard>

    <YdCard :title="t('feedback.overlay_title')">
      <div class="demo-row">
        <YdTooltip :content="t('feedback.tooltip')">
          <template #default="{ describedby }">
            <YdButton variant="outline" tone="neutral" :aria-describedby="describedby">
              {{ t('feedback.hover_tip') }}
            </YdButton>
          </template>
        </YdTooltip>
        <YdPopover :title="t('feedback.quick_actions')" placement="bottom-start">
          <template #trigger="{ attrs }">
            <YdButton variant="outline" tone="neutral" icon="more-horizontal" v-bind="attrs">
              {{ t('feedback.more_actions') }}
            </YdButton>
          </template>
          <div class="flex w-52 flex-col gap-0.5">
            <button type="button" class="yd-menu-item" @click="toast.info(t('feedback.action_a'))">
              {{ t('feedback.action_a') }}
            </button>
            <button type="button" class="yd-menu-item" @click="toast.info(t('feedback.action_b'))">
              {{ t('feedback.action_b') }}
            </button>
            <div class="yd-menu-separator" />
            <button
              type="button"
              class="yd-menu-item"
              data-danger="true"
              @click="toast.warning(t('feedback.delete_toast'))"
            >
              {{ t('feedback.delete') }}
            </button>
          </div>
        </YdPopover>
        <YdButton variant="ghost" tone="neutral" icon="command" @click="commandOpen = true">
          {{ t('feedback.palette_command') }}
        </YdButton>
      </div>
    </YdCard>

    <YdDialog v-model="dialogOpen" :title="t('feedback.new_project')" size="md">
      <div class="flex flex-col gap-3">
        <YdFormField :label="t('feedback.project_name')" required>
          <template #default="{ id }">
            <YdInput
              :id="id"
              v-model="dialogName"
              :placeholder="t('feedback.project_name_placeholder')"
              @enter="submitDialog"
            />
          </template>
        </YdFormField>
        <YdFormField :label="t('feedback.project_desc')">
          <template #default="{ id }">
            <YdTextarea
              :id="id"
              v-model="messageText"
              :rows="3"
              :placeholder="t('feedback.project_desc_placeholder')"
            />
          </template>
        </YdFormField>
      </div>
      <template #footer>
        <YdButton variant="outline" tone="neutral" @click="dialogOpen = false">
          {{ t('feedback.cancel') }}
        </YdButton>
        <YdButton icon="check" @click="submitDialog">{{ t('feedback.create_project') }}</YdButton>
      </template>
    </YdDialog>

    <YdDrawer v-model="drawerOpen" :title="t('feedback.settings')" size="md">
      <div class="flex flex-col gap-4">
        <YdFormField :label="t('feedback.display_name')">
          <YdInput :model-value="t('feedback.playground_name')" readonly />
        </YdFormField>
        <YdFormField :label="t('feedback.default_locale')">
          <YdInput :model-value="currentLocaleLabel" readonly />
        </YdFormField>
        <YdAlert tone="info" :title="t('feedback.about_title')">
          {{ t('feedback.about_text') }}
        </YdAlert>
        <YdAlert
          tone="danger"
          :title="t('feedback.error_alert_title')"
          code="ERR_SAVE_FAILED"
          request-id="req_20261218_7f3a9c"
        >
          {{ t('feedback.error_alert_text') }}
        </YdAlert>
      </div>
      <template #footer>
        <YdButton variant="outline" tone="neutral" @click="drawerOpen = false">
          {{ t('feedback.cancel') }}
        </YdButton>
        <YdButton @click="drawerOpen = false">{{ t('feedback.save') }}</YdButton>
      </template>
    </YdDrawer>

    <YdConfirmDialog
      v-model="confirmOpen"
      :title="t('feedback.delete_title')"
      :description="t('feedback.delete_desc')"
      :confirm-label="t('feedback.confirm_delete')"
      @confirm="confirmDelete"
    />

    <YdCommandPalette v-model="commandOpen" :items="commands" @select="() => undefined" />
  </div>
</template>