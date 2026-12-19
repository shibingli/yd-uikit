<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import {
  YdAlert,
  YdButton,
  YdCard,
  YdCheckboxGroup,
  YdCol,
  YdDatePicker,
  YdFormField,
  YdInput,
  YdPageHeader,
  YdRadioGroup,
  YdRow,
  YdSearchSelect,
  YdSelect,
  YdSlider,
  YdSwitch,
  YdTextarea,
  YdTimePicker,
  YdTransfer,
  useToast,
  type YdSelectOption,
  type YdTransferItem,
} from '@yd-uikit/vue'
import { usePlaygroundI18n } from '../i18n'

const { t, locale } = usePlaygroundI18n()
const toast = useToast()
const form = reactive({
  name: '',
  email: '',
  password: '',
  bio: '',
  role: 'engineer',
  workStyle: 'engineer',
  skills: ['vue', 'ts'],
  notifications: true,
  compact: false,
  density: 'comfortable',
})
const skillSelection = ref<string[]>(['vue', 'ts'])
const submitted = ref(false)
const nameError = computed(() => (submitted.value && !form.name.trim() ? t('forms.name_required') : ''))
const emailError = computed(() =>
  submitted.value && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email) ? t('forms.email_invalid') : '',
)
const date = ref('2026-12-18')
const time = ref('09:30')
const dateTime = ref('2026-12-18T09:30:00')
const slider = ref(40)
const transferValue = ref<string[]>(['read'])
const summary = computed(() =>
  JSON.stringify(
    {
      ...form,
      date: date.value,
      time: time.value,
      skillSelection: skillSelection.value,
      slider: slider.value,
      transferValue: transferValue.value,
    },
    null,
    0,
  ),
)
const skillSummary = computed(() => form.skills.join(locale.value === 'zh-CN' ? '、' : ', '))
const transferItems = computed<YdTransferItem[]>(() => [
  { value: 'read', label: t('forms.transfer_read'), description: t('forms.transfer_read_desc') },
  { value: 'write', label: t('forms.transfer_write'), description: t('forms.transfer_write_desc') },
  { value: 'deploy', label: t('forms.transfer_deploy'), description: t('forms.transfer_deploy_desc') },
  { value: 'admin', label: t('forms.transfer_admin'), description: t('forms.transfer_admin_desc') },
  {
    value: 'audit',
    label: t('forms.transfer_audit'),
    description: t('forms.transfer_audit_desc'),
    disabled: true,
  },
])
const roleOptions = computed(() => [
  { value: 'engineer', label: t('forms.role_engineer') },
  { value: 'designer', label: t('forms.role_designer') },
  { value: 'manager', label: t('forms.role_manager') },
])
const skillOptions = computed(() => [
  { value: 'vue', label: 'Vue 3' },
  { value: 'ts', label: 'TypeScript' },
  { value: 'go', label: 'Go' },
  { value: 'ai', label: t('forms.skill_ai') },
])
const statusOptions = computed<YdSelectOption[]>(() => [
  { value: 'active', label: t('forms.status_active'), group: t('forms.status_group_regular') },
  { value: 'paused', label: t('forms.status_paused'), group: t('forms.status_group_regular') },
  {
    value: 'archived',
    label: t('forms.status_archived'),
    group: t('forms.status_group_history'),
    disabled: true,
  },
])
const status = ref<string | number | null>('active')
const city = ref<string | number | null>(null)
const cityOptions = computed<YdSelectOption[]>(() => [
  { value: 'sh', label: t('forms.city_sh') },
  { value: 'bj', label: t('forms.city_bj') },
  { value: 'sz', label: t('forms.city_sz') },
  { value: 'hz', label: t('forms.city_hz') },
  { value: 'cd', label: t('forms.city_cd') },
])
const citySearch = async (query: string): Promise<YdSelectOption[]> => {
  await new Promise((resolve) => setTimeout(resolve, 240))
  if (!query.trim()) return cityOptions.value
  return cityOptions.value.filter((option) => option.label.includes(query.trim()))
}

function submit(): void {
  submitted.value = true
  if (nameError.value || emailError.value) {
    toast.error(t('forms.submit_error_message'), t('forms.submit_error_title'))
    return
  }
  toast.success(
    t('forms.submit_success_message', { name: form.name }),
    t('forms.submit_success_title'),
  )
}

function reset(): void {
  form.name = ''
  form.email = ''
  form.password = ''
  form.bio = ''
  form.role = 'engineer'
  form.workStyle = 'engineer'
  form.skills = ['vue', 'ts']
  form.notifications = true
  form.compact = false
  skillSelection.value = ['vue', 'ts']
  submitted.value = false
}
</script>

<template>
  <div class="demo-section">
    <YdPageHeader
      :title="t('forms.title')"
      :description="t('forms.description')"
    >
      <template #meta>
        <span class="text-xs text-subtle">{{ t('forms.meta') }}</span>
      </template>
    </YdPageHeader>

    <YdRow :gutter="16" :row-gutter="16">
      <YdCol :span="24" :lg="14">
        <YdCard :title="t('forms.basic_title')" :description="t('forms.basic_desc')">
          <form class="flex flex-col gap-4" @submit.prevent="submit">
            <div class="grid gap-4 sm:grid-cols-2">
              <YdFormField :label="t('forms.name')" required :error="nameError" :hint="t('forms.name_hint')">
                <template #default="{ id, describedby, invalid }">
                  <YdInput
                    :id="id"
                    v-model="form.name"
                    :invalid="invalid"
                    :aria-describedby="describedby"
                    :placeholder="t('forms.name_placeholder')"
                  />
                </template>
              </YdFormField>
              <YdFormField :label="t('forms.email')" required :error="emailError">
                <template #default="{ id, describedby, invalid }">
                  <YdInput
                    :id="id"
                    v-model="form.email"
                    type="email"
                    :invalid="invalid"
                    :aria-describedby="describedby"
                    :placeholder="t('forms.email_placeholder')"
                  />
                </template>
              </YdFormField>
            </div>
            <YdFormField :label="t('forms.password')" :hint="t('forms.password_hint')">
              <template #default="{ id, describedby }">
                <YdInput
                  :id="id"
                  v-model="form.password"
                  type="password"
                  show-password-toggle
                  :aria-describedby="describedby"
                  :placeholder="t('forms.password_placeholder')"
                />
              </template>
            </YdFormField>
            <YdFormField :label="t('forms.bio')">
              <template #default="{ id, describedby }">
                <YdTextarea
                  :id="id"
                  v-model="form.bio"
                  auto-resize
                  :max-rows="6"
                  :maxlength="200"
                  show-counter
                  :aria-describedby="describedby"
                  :placeholder="t('forms.bio_placeholder')"
                />
              </template>
            </YdFormField>
            <div class="grid gap-4 sm:grid-cols-2">
              <YdFormField :label="t('forms.role')">
                <template #default="{ id, labelId, describedby, invalid }">
                  <YdSelect
                    :id="id"
                    v-model="form.role"
                    :options="roleOptions"
                    :clearable="false"
                    :invalid="invalid"
                    :aria-labelledby="labelId"
                    :aria-describedby="describedby"
                  />
                </template>
              </YdFormField>
              <YdFormField :label="t('forms.status')">
                <template #default="{ id, labelId, describedby, invalid }">
                  <YdSelect
                    :id="id"
                    v-model="status"
                    :options="statusOptions"
                    :invalid="invalid"
                    :aria-labelledby="labelId"
                    :aria-describedby="describedby"
                  />
                </template>
              </YdFormField>
            </div>
            <YdFormField :label="t('forms.skills')">
              <template #default="{ id, describedby, invalid }">
                <YdCheckboxGroup
                  :id="id"
                  v-model="form.skills"
                  :options="skillOptions"
                  :label="t('forms.skills')"
                  hide-label
                  direction="row"
                  :aria-describedby="describedby"
                  :aria-invalid="invalid ? 'true' : undefined"
                />
              </template>
            </YdFormField>
            <YdFormField :label="t('forms.work_style')">
              <template #default="{ id, describedby, invalid }">
                <YdRadioGroup
                  :id="id"
                  v-model="form.workStyle"
                  :options="roleOptions"
                  :label="t('forms.work_style')"
                  hide-label
                  direction="row"
                  :aria-describedby="describedby"
                  :aria-invalid="invalid ? 'true' : undefined"
                />
              </template>
            </YdFormField>
            <div class="flex flex-wrap items-center gap-6">
              <YdSwitch v-model="form.notifications" :label="t('forms.notify')" />
              <YdSwitch v-model="form.compact" :label="t('forms.compact')" size="sm" />
            </div>
            <div class="flex items-center gap-2 border-t border-border pt-3">
              <YdButton type="submit" icon="check">{{ t('forms.submit') }}</YdButton>
              <YdButton variant="outline" tone="neutral" @click="reset">{{ t('forms.reset') }}</YdButton>
            </div>
          </form>
        </YdCard>
      </YdCol>

      <YdCol :span="24" :lg="10">
        <div class="flex flex-col gap-4">
          <YdCard :title="t('forms.search_title')">
            <div class="flex flex-col gap-4">
              <YdFormField :label="t('forms.city_label')" :hint="t('forms.city_hint')">
                <template #default="{ id, labelId, describedby, invalid }">
                  <YdSearchSelect
                    :id="id"
                    v-model="city"
                    :options="cityOptions"
                    :search="citySearch"
                    :invalid="invalid"
                    :aria-labelledby="labelId"
                    :aria-describedby="describedby"
                    :placeholder="t('forms.city_placeholder')"
                  />
                </template>
              </YdFormField>
              <YdFormField :label="t('forms.skills_label')" :hint="t('forms.skills_hint')">
                <template #default="{ id, labelId, describedby, invalid }">
                  <YdSelect
                    :id="id"
                    v-model="skillSelection"
                    :options="skillOptions"
                    multiple
                    searchable
                    :invalid="invalid"
                    :aria-labelledby="labelId"
                    :aria-describedby="describedby"
                    :placeholder="t('forms.skills_placeholder')"
                  />
                </template>
              </YdFormField>
              <div class="rounded-control bg-surface-2 p-3 text-xs text-muted">
                <p>{{ t('forms.current_selection', { value: city ?? t('forms.none_selected') }) }}</p>
                <p>{{ t('forms.skills_prefix') }}{{ skillSummary }}</p>
              </div>
            </div>
          </YdCard>

          <YdCard :title="t('forms.datetime_title')">
            <div class="flex flex-col gap-4">
              <div class="grid gap-3 sm:grid-cols-2">
                <YdFormField :label="t('forms.date')">
                  <template #default="{ id, labelId, describedby, invalid }">
                    <YdDatePicker
                      :id="id"
                      v-model="date"
                      :invalid="invalid"
                      :aria-labelledby="labelId"
                      :aria-describedby="describedby"
                    />
                  </template>
                </YdFormField>
                <YdFormField :label="t('forms.time')">
                  <template #default="{ id, describedby, invalid }">
                    <YdTimePicker
                      :id="id"
                      v-model="time"
                      with-seconds
                      :invalid="invalid"
                      :aria-label="`${t('forms.time')} ${time}`"
                      :aria-describedby="describedby"
                    />
                  </template>
                </YdFormField>
              </div>
              <YdFormField :label="t('forms.datetime')">
                <template #default="{ id, describedby, invalid }">
                  <YdInput
                    :id="id"
                    v-model="dateTime"
                    :invalid="invalid"
                    :aria-describedby="describedby"
                    placeholder="2026-12-18T09:30:00"
                  />
                </template>
              </YdFormField>
              <YdSlider v-model="slider" :label="t('forms.quota')" :min="0" :max="100" :step="5" />
            </div>
          </YdCard>
        </div>
      </YdCol>
    </YdRow>

    <YdCard :title="t('forms.permissions_title')" :description="t('forms.permissions_desc')">
      <YdTransfer v-model="transferValue" :items="transferItems" height="13rem" />
    </YdCard>

    <YdAlert v-if="Object.keys(form).length" tone="info" :title="t('forms.summary_title')">
      {{ t('forms.summary_prefix') }}{{ summary }}
    </YdAlert>
  </div>
</template>