<script setup lang="ts">
import {
  YdAlert,
  YdAvatar,
  YdBadge,
  YdButton,
  YdCard,
  YdCopyButton,
  YdIcon,
  YdMessage,
  YdPageHeader,
  YdProgress,
  YdRow,
  YdCol,
  YdSkeleton,
  YdStatCard,
  YdTag,
  useToast,
} from '@yd-uikit/vue'
import { usePlaygroundI18n } from '../i18n'

const { t } = usePlaygroundI18n()
const toast = useToast()

const tokens = [
  { name: 'primary', value: 'var(--color-primary)' },
  { name: 'foreground', value: 'var(--color-foreground)' },
  { name: 'muted', value: 'var(--color-muted)' },
  { name: 'border', value: 'var(--color-border)' },
  { name: 'success', value: 'var(--color-success)' },
  { name: 'warning', value: 'var(--color-warning)' },
  { name: 'danger', value: 'var(--color-danger)' },
  { name: 'info', value: 'var(--color-info)' },
  { name: 'surface', value: 'var(--color-surface)' },
]

const variants = ['solid', 'soft', 'outline', 'ghost', 'link'] as const
const tones = ['primary', 'neutral', 'success', 'warning', 'danger'] as const
const configSample = '{"tenant":"yd-cloud","locale":"zh-CN"}'
</script>

<template>
  <div class="demo-section">
    <YdPageHeader
      :title="t('overview.title')"
      :description="t('overview.description')"
    >
      <template #actions>
        <YdButton icon="sparkles" @click="toast.success(t('overview.welcome_message'), t('overview.welcome_title'))">
          {{ t('overview.start') }}
        </YdButton>
        <YdCopyButton
          text="pnpm add @yd-uikit/vue @yd-uikit/tokens @yd-uikit/icons"
          :label="t('overview.copy_install')"
        />
      </template>
      <template #meta>
        <YdBadge tone="success" variant="soft">Vue 3.5</YdBadge>
        <YdBadge tone="info" variant="soft">Tailwind v4</YdBadge>
        <YdBadge tone="warning" variant="soft">{{ t('overview.badge_offline') }}</YdBadge>
        <YdTag>WCAG 2.2 AA</YdTag>
      </template>
    </YdPageHeader>

    <YdRow :gutter="16" :row-gutter="16">
      <YdCol :span="24" :md="6">
        <YdStatCard
          :title="t('overview.stat_components')"
          value="60+"
          icon="blocks"
          delta="+12"
          trend="up"
          :description="t('overview.stat_components_desc')"
        />
      </YdCol>
      <YdCol :span="24" :md="6">
        <YdStatCard
          :title="t('overview.stat_js')"
          value="35.6 KB"
          icon="activity"
          tone="success"
          delta="-18%"
          trend="down"
          :description="t('overview.stat_js_desc')"
        />
      </YdCol>
      <YdCol :span="24" :md="6">
        <YdStatCard
          :title="t('overview.stat_icons')"
          value="218"
          icon="star"
          tone="warning"
          :description="t('overview.stat_icons_desc')"
        />
      </YdCol>
      <YdCol :span="24" :md="6">
        <YdStatCard
          :title="t('overview.stat_locales')"
          value="2 × 3"
          icon="languages"
          tone="info"
          :description="t('overview.stat_locales_desc')"
        />
      </YdCol>
    </YdRow>

    <YdCard :title="t('overview.button_matrix')" :description="t('overview.button_matrix_desc')">
      <div class="flex flex-col gap-4">
        <div v-for="variant in variants" :key="variant" class="demo-row">
          <span class="w-16 shrink-0 text-xs font-medium text-subtle">{{ variant }}</span>
          <YdButton v-for="tone in tones" :key="tone" :variant="variant" :tone="tone">
            {{ tone }}
          </YdButton>
          <YdButton variant="outline" tone="neutral" icon="settings" icon-only :aria-label="t('overview.settings_aria')" />
        </div>
        <div class="demo-row border-t border-border pt-3">
          <YdButton size="xs">Extra small</YdButton>
          <YdButton size="sm">Small</YdButton>
          <YdButton size="md">Medium</YdButton>
          <YdButton size="lg">Large</YdButton>
          <YdButton size="xl">Extra large</YdButton>
          <YdButton loading>{{ t('overview.processing') }}</YdButton>
          <YdButton disabled>{{ t('overview.disabled') }}</YdButton>
          <YdButton block icon="plus" class="max-w-48">{{ t('overview.block_button') }}</YdButton>
        </div>
      </div>
    </YdCard>

    <YdRow :gutter="16" :row-gutter="16">
      <YdCol :span="24" :lg="12">
        <YdCard :title="t('overview.badges_title')">
          <div class="flex flex-col gap-4">
            <div class="demo-row">
              <YdBadge :count="5">
                <YdAvatar name="示例" size="lg" />
              </YdBadge>
              <YdBadge :count="128" :max="99">
                <YdAvatar name="研发" size="lg" />
              </YdBadge>
              <YdBadge dot>
                <YdAvatar src="" name="Ada" size="lg" />
              </YdBadge>
              <YdBadge :count="0" show-zero>
                <YdAvatar icon="bot" size="lg" />
              </YdBadge>
              <YdBadge :label="t('overview.badge_new')" tone="success">
                <YdAvatar name="设计" size="lg" />
              </YdBadge>
            </div>
            <div class="demo-row">
              <YdTag icon="shield-check">{{ t('overview.tag_verified') }}</YdTag>
              <YdTag icon="lock" closable>{{ t('overview.tag_private') }}</YdTag>
              <YdTag icon="clock">{{ t('overview.tag_24h') }}</YdTag>
              <YdBadge tone="primary">{{ t('overview.badge_default') }}</YdBadge>
              <YdBadge tone="success" variant="soft">{{ t('overview.badge_running') }}</YdBadge>
              <YdBadge tone="warning" variant="soft">{{ t('overview.badge_pending') }}</YdBadge>
              <YdBadge tone="danger" variant="soft">{{ t('overview.badge_failed') }}</YdBadge>
            </div>
            <div class="demo-row">
              <YdAvatar name="Eric Shi" />
              <YdAvatar name="张三" />
              <YdAvatar name="AI" icon="bot" />
              <YdAvatar size="sm" name="小" />
              <YdAvatar size="lg" name="云" />
            </div>
          </div>
        </YdCard>
      </YdCol>
      <YdCol :span="24" :lg="12">
        <YdCard :title="t('overview.progress_title')">
          <div class="flex flex-col gap-4">
            <YdProgress :value="68" show-value :label="t('overview.progress_build')" />
            <YdProgress :value="92" tone="success" show-value :label="t('overview.progress_coverage')" />
            <YdProgress :value="35" tone="warning" show-value :label="t('overview.progress_usage')" />
            <YdProgress indeterminate :label="t('overview.progress_syncing')" />
            <div class="flex flex-col gap-2">
              <YdSkeleton width="55%" :height="18" />
              <YdSkeleton :lines="3" :height="10" />
            </div>
            <div class="demo-row">
              <YdButton
                variant="ghost"
                size="sm"
                icon="refresh-cw"
                @click="toast.info(t('overview.refreshed'))"
              >
                {{ t('overview.refresh') }}
              </YdButton>
              <YdCopyButton :text="configSample" :label="t('overview.copy_config')" />
            </div>
          </div>
        </YdCard>
      </YdCol>
    </YdRow>

    <YdCard :title="t('overview.tokens_title')" :description="t('overview.tokens_desc')">
      <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <div v-for="token in tokens" :key="token.name" class="overflow-hidden rounded-control border border-border">
          <div class="h-12" :style="{ background: token.value }" />
          <div class="p-2">
            <p class="text-xs font-medium text-foreground">{{ token.name }}</p>
            <p class="break-all font-mono text-[10px] text-subtle">{{ token.value }}</p>
          </div>
        </div>
      </div>
    </YdCard>

    <YdRow :gutter="16" :row-gutter="16">
      <YdCol :span="24" :lg="12">
        <YdCard :title="t('overview.alerts_title')">
          <div class="flex flex-col gap-2">
            <YdAlert tone="info" :title="t('overview.alert_info_title')">
              {{ t('overview.alert_info') }}
            </YdAlert>
            <YdAlert tone="success" :title="t('overview.alert_success_title')">
              {{ t('overview.alert_success') }}
            </YdAlert>
            <YdAlert
              tone="warning"
              :title="t('overview.alert_warning_title')"
              dismissible
              @dismiss="toast.warning(t('overview.alert_dismissed'))"
            >
              {{ t('overview.alert_warning') }}
            </YdAlert>
            <YdAlert tone="danger" :title="t('overview.alert_danger_title')">
              {{ t('overview.alert_danger') }}
            </YdAlert>
            <YdMessage tone="info" :message="t('overview.inline_message')" />
          </div>
        </YdCard>
      </YdCol>
      <YdCol :span="24" :lg="12">
        <YdCard :title="t('overview.cards_icons_title')">
          <div class="flex flex-col gap-3">
            <div class="flex flex-wrap gap-3">
              <span
                v-for="icon in ['home', 'search', 'settings', 'workflow', 'bot', 'chart-line', 'shield-check', 'terminal', 'sparkles', 'languages']"
                :key="icon"
                class="grid size-10 place-items-center rounded-card border border-border bg-surface-2 text-muted"
                :title="icon"
              >
                <YdIcon :name="icon" :size="18" />
              </span>
            </div>
            <p class="text-xs text-muted">
              {{ t('overview.icons_note') }}
            </p>
            <YdButton
              variant="outline"
              tone="neutral"
              icon="arrow-right"
              @click="toast.info(t('overview.icons_toast'))"
            >
              {{ t('overview.view_icons') }}
            </YdButton>
          </div>
        </YdCard>
      </YdCol>
    </YdRow>
  </div>
</template>