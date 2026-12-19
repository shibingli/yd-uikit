<script setup lang="ts">
import { vYdStyle } from '@/directives/ydStyle'
/*
 * Multi-step wizard with async validation, optional steps and orientation.
 * 支持异步校验、可选步骤与方向布局的多步向导。
 */
import { computed, ref } from 'vue'
import { useYdI18n } from '../../../config'
import type { YdWizardStep } from '../../../types'
import YdButton from '../../primitives/YdButton/YdButton.vue'
import YdIcon from '../../primitives/YdIcon/YdIcon.vue'
import YdSpinner from '../../primitives/YdSpinner/YdSpinner.vue'

const props = withDefaults(
  defineProps<{
    steps: YdWizardStep[]
    orientation?: 'horizontal' | 'vertical'
    linear?: boolean
    hideFooter?: boolean
    /** Hide the step navigation and progress bar. | 隐藏步骤导航与进度条。 */
    hideNav?: boolean
    finishLabel?: string
    nextLabel?: string
    backLabel?: string
    skipLabel?: string
    showProgress?: boolean
    ariaLabel?: string
  }>(),
  {
    orientation: 'horizontal',
    linear: true,
    hideFooter: false,
    hideNav: false,
    finishLabel: '',
    nextLabel: '',
    backLabel: '',
    skipLabel: '',
    showProgress: true,
    ariaLabel: undefined,
  },
)

const active = defineModel<number>({ default: 0 })
const emit = defineEmits<{
  change: [index: number]
  finish: []
  'step-error': [index: number, message: string]
}>()
const { t } = useYdI18n()
const validating = ref(false)
const errorMessage = ref('')

const stepCount = computed(() => props.steps.length)
const currentIndex = computed(() =>
  Math.min(Math.max(0, active.value), Math.max(0, stepCount.value - 1)),
)
const currentStep = computed(() => props.steps[currentIndex.value] ?? null)
const progress = computed(() =>
  stepCount.value ? Math.round((currentIndex.value / Math.max(1, stepCount.value - 1)) * 100) : 0,
)
const isLast = computed(() => currentIndex.value >= stepCount.value - 1)
const navLabel = computed(() => props.ariaLabel || t('wizard.label'))

function stepState(index: number): 'complete' | 'current' | 'pending' | 'error' {
  if (index === currentIndex.value) return errorMessage.value ? 'error' : 'current'
  if (index < currentIndex.value) return 'complete'
  return 'pending'
}

function canGoTo(index: number): boolean {
  if (index < 0 || index >= stepCount.value) return false
  if (props.steps[index]?.disabled) return false
  if (!props.linear || index <= currentIndex.value) return true
  // Forward jumps must pass every intervening validation. | 向前跳转必须通过中间步骤校验。
  return false
}

async function validateCurrent(): Promise<boolean> {
  const step = currentStep.value
  errorMessage.value = ''
  if (!step?.validate) return true
  validating.value = true
  try {
    const result = await step.validate()
    if (result === false) {
      errorMessage.value = t('wizard.error')
      emit('step-error', currentIndex.value, errorMessage.value)
      return false
    }
    if (typeof result === 'string') {
      errorMessage.value = result
      emit('step-error', currentIndex.value, result)
      return false
    }
    return true
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : String(error)
    emit('step-error', currentIndex.value, errorMessage.value)
    return false
  } finally {
    validating.value = false
  }
}

async function next(): Promise<void> {
  if (validating.value) return
  if (!(await validateCurrent())) return
  if (isLast.value) {
    emit('finish')
    return
  }
  active.value = currentIndex.value + 1
  emit('change', active.value)
}

function previous(): void {
  if (validating.value) return
  errorMessage.value = ''
  if (currentIndex.value === 0) return
  active.value = currentIndex.value - 1
  emit('change', active.value)
}

function skip(): void {
  if (!currentStep.value?.optional) return
  if (isLast.value) emit('finish')
  else {
    active.value = currentIndex.value + 1
    emit('change', active.value)
  }
}

function goTo(index: number): void {
  if (!canGoTo(index) || validating.value) return
  errorMessage.value = ''
  active.value = index
  emit('change', index)
}

defineExpose({ next, previous, goTo, validateCurrent })
</script>

<template>
  <section class="flex min-w-0 flex-col gap-4" :aria-label="navLabel">
    <nav v-if="!hideNav" class="min-w-0" :aria-label="t('wizard.label')">
      <ol
        class="flex gap-1 overflow-x-auto"
        :class="orientation === 'vertical' ? 'flex-col' : 'items-start'"
      >
        <li
          v-for="(step, index) in steps"
          :key="step.key"
          class="flex min-w-0 items-center gap-2"
          :class="orientation === 'vertical' ? 'w-full' : 'flex-1 last:flex-none'"
        >
          <button
            type="button"
            class="flex min-w-0 items-center gap-2 rounded-control px-1 py-1 text-left focus-visible:outline-2 focus-visible:outline-primary"
            :aria-current="index === currentIndex ? 'step' : undefined"
            :disabled="!canGoTo(index)"
            @click="goTo(index)"
          >
            <span
              class="grid size-7 shrink-0 place-items-center rounded-full border text-xs font-semibold"
              :class="{
                'border-primary bg-primary text-on-primary': stepState(index) === 'current',
                'border-success bg-success text-on-success': stepState(index) === 'complete',
                'border-danger bg-danger text-on-danger': stepState(index) === 'error',
                'border-border bg-surface text-subtle': stepState(index) === 'pending',
              }"
              :aria-label="t('wizard.of', { step: index + 1, total: steps.length })"
            >
              <YdIcon v-if="stepState(index) === 'complete'" name="check" :size="14" decorative />
              <YdIcon v-else-if="stepState(index) === 'error'" name="x" :size="14" decorative />
              <template v-else>{{ index + 1 }}</template>
            </span>
            <span class="min-w-0">
              <span class="block truncate text-xs font-medium text-foreground">{{ step.title }}</span>
              <span v-if="step.description" class="block truncate text-[11px] text-subtle">{{ step.description }}</span>
              <span v-if="step.optional" class="block text-[11px] text-subtle">{{ t('wizard.optional') }}</span>
            </span>
          </button>
          <span
            v-if="index < steps.length - 1"
            class="h-px flex-1 bg-border"
            :class="orientation === 'vertical' ? 'hidden' : undefined"
            aria-hidden="true"
          />
        </li>
      </ol>
      <div v-if="showProgress" class="mt-3">
        <div
          class="h-1 overflow-hidden rounded-full bg-surface-3"
          role="progressbar"
          :aria-label="t('wizard.progress', { percent: progress })"
          :aria-valuenow="progress"
          aria-valuemin="0"
          aria-valuemax="100"
        >
          <div class="h-full rounded-full bg-primary transition-[width]" v-yd-style="{ width: `${progress}%` }" />
        </div>
      </div>
    </nav>

    <div class="min-w-0" role="region" :aria-label="currentStep ? t('wizard.of', { step: currentIndex + 1, total: steps.length }) : undefined">
      <p v-if="errorMessage" class="mb-2 text-xs text-danger" role="alert">{{ errorMessage }}</p>
      <slot :step="currentStep" :index="currentIndex" :next="next" :previous="previous" :finish="() => emit('finish')">
        <div class="text-sm text-muted">{{ currentStep?.title }}</div>
      </slot>
    </div>

    <footer v-if="!hideFooter" class="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
      <slot name="actions" :step="currentStep" :index="currentIndex">
        <YdButton
          variant="outline"
          tone="neutral"
          :disabled="currentIndex === 0 || validating"
          @click="previous"
        >
          {{ backLabel || t('wizard.back') }}
        </YdButton>
        <div class="flex items-center gap-2">
          <YdButton
            v-if="currentStep?.optional"
            variant="ghost"
            :disabled="validating"
            @click="skip"
          >
            {{ skipLabel || t('wizard.skip') }}
          </YdButton>
          <YdButton v-if="!isLast" :loading="validating" @click="next">
            <YdSpinner v-if="validating" :size="14" decorative />
            {{ nextLabel || t('wizard.next') }}
          </YdButton>
          <YdButton v-else :loading="validating" @click="next">
            {{ finishLabel || t('wizard.finish') }}
          </YdButton>
        </div>
      </slot>
    </footer>
  </section>
</template>