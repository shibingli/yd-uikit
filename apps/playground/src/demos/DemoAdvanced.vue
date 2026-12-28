<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import {
  YdBadge,
  YdButton,
  YdCard,
  YdCol,
  YdPageHeader,
  YdRow,
  YdTag,
  useToast,
  type YdChatAttachment,
  type YdChatMessage,
} from '@yd-uikit/vue'
import { YdMarkdownChat, YdMarkdownEditor } from '@yd-uikit/vue/markdown'
import {
  YdWorkflowDesigner,
  createWorkflowEdge,
  createWorkflowNode,
  type YdWorkflowExecutionContext,
  type YdWorkflowGraph,
  type YdWorkflowNode,
  type YdWorkflowNodeResult,
  type YdWorkflowRunResult,
} from '@yd-uikit/vue/flow'
import { YdA2uiRenderer, createA2uiStore } from '@yd-uikit/vue/a2ui'
import { usePlaygroundI18n } from '../i18n'

const { t, locale } = usePlaygroundI18n()
const toast = useToast()

// Replace the Markdown seed on locale change only while it is still untouched.
// 仅在 Markdown 示例种子未被编辑时随语言切换替换。
let markdownSeed = t('advanced.markdown_doc')
const markdown = ref(markdownSeed)
watch(locale, () => {
  const nextSeed = t('advanced.markdown_doc')
  if (markdown.value === markdownSeed) markdown.value = nextSeed
  markdownSeed = nextSeed
})

const cannedAnswer = computed(() => t('advanced.canned_answer'))
const reasoningText = computed(() => t('advanced.reasoning_text'))

function feedbackValueLabel(value: 'up' | 'down' | null): string {
  if (value === 'up') return t('advanced.feedback_up')
  if (value === 'down') return t('advanced.feedback_down')
  return t('advanced.feedback_cancelled')
}

function buildWelcomeMessage(): YdChatMessage {
  return {
    id: 'assistant-welcome',
    role: 'assistant',
    content: t('advanced.chat_welcome'),
    createdAt: Date.now() - 60_000,
    status: 'complete',
  }
}

function buildChatChartComponents(): unknown[] {
  return [
    { id: 'root', component: 'Column', children: ['chart', 'caption'] },
    {
      id: 'chart',
      component: 'Chart',
      chartType: 'bar',
      categories: [
        t('data.pie_diagnosis'),
        t('data.pie_orchestration'),
        t('data.pie_retrieval'),
        t('data.pie_governance'),
      ],
      series: [{ key: 'tasks', label: t('data.series_tasks'), values: [42, 28, 19, 12] }],
      height: 200,
    },
    {
      id: 'caption',
      component: 'Text',
      text: t('advanced.chat_chart_caption'),
      variant: 'caption',
    },
  ]
}

function buildChatChartMessages(): unknown[] {
  return [
    { version: '1.0', createSurface: { surfaceId: 'chat-chart', catalogId: 'basic' } },
    {
      version: '1.0',
      updateComponents: { surfaceId: 'chat-chart', components: buildChatChartComponents() },
    },
  ]
}

function buildChatPreviewComponents(): unknown[] {
  return [
    { id: 'root', component: 'Column', children: ['pdf', 'text', 'image'] },
    {
      id: 'pdf',
      component: 'FilePreview',
      url: '/sample-preview/report.pdf',
      name: t('advanced.chat_preview_pdf_name'),
      mimeType: 'application/pdf',
      height: 260,
    },
    {
      id: 'text',
      component: 'FilePreview',
      url: '/sample-preview/notes.txt',
      name: t('advanced.chat_preview_txt_name'),
      mimeType: 'text/plain',
      height: 180,
    },
    {
      id: 'image',
      component: 'Image',
      url: '/favicon.svg',
      description: t('advanced.chat_preview_image_alt'),
      variant: 'mediumFeature',
      fit: 'contain',
      preview: true,
    },
  ]
}

function buildChatPreviewMessages(): unknown[] {
  return [
    { version: '1.0', createSurface: { surfaceId: 'chat-preview', catalogId: 'basic' } },
    {
      version: '1.0',
      updateComponents: { surfaceId: 'chat-preview', components: buildChatPreviewComponents() },
    },
  ]
}

function buildA2uiChatMessage(): YdChatMessage {
  return {
    id: 'assistant-a2ui',
    role: 'assistant',
    content: t('advanced.chat_chart_message'),
    createdAt: Date.now() - 30_000,
    status: 'complete',
    a2ui: buildChatChartMessages(),
  }
}

function buildPreviewChatMessage(): YdChatMessage {
  return {
    id: 'assistant-preview',
    role: 'assistant',
    content: t('advanced.chat_preview_message'),
    createdAt: Date.now() - 20_000,
    status: 'complete',
    a2ui: buildChatPreviewMessages(),
  }
}

let welcomeSeed = t('advanced.chat_welcome')
let chartMessageSeed = t('advanced.chat_chart_message')
let previewMessageSeed = t('advanced.chat_preview_message')
const chatMessages = ref<YdChatMessage[]>([
  buildWelcomeMessage(),
  buildA2uiChatMessage(),
  buildPreviewChatMessage(),
])
const chatStreaming = ref(false)
let chatTimer: ReturnType<typeof setInterval> | null = null
const chatSuggestions = computed(() => [
  t('advanced.suggestion_1'),
  t('advanced.suggestion_2'),
  t('advanced.suggestion_3'),
])

watch(locale, () => {
  const nextWelcome = t('advanced.chat_welcome')
  const nextChartMessage = t('advanced.chat_chart_message')
  const nextPreviewMessage = t('advanced.chat_preview_message')
  chatMessages.value = chatMessages.value.map((message) => {
    if (message.id === 'assistant-welcome' && message.content === welcomeSeed) {
      return { ...message, content: nextWelcome }
    }
    if (message.id === 'assistant-a2ui' && message.a2ui && message.content === chartMessageSeed) {
      return {
        ...message,
        content: nextChartMessage,
        // A fresh surface message makes the renderer rebuild the chart in the new locale.
        // 新的表面消息会让渲染器按新语言重建图表。
        a2ui: buildChatChartMessages(),
      }
    }
    if (message.id === 'assistant-preview' && message.a2ui && message.content === previewMessageSeed) {
      return {
        ...message,
        content: nextPreviewMessage,
        a2ui: buildChatPreviewMessages(),
      }
    }
    return message
  })
  welcomeSeed = nextWelcome
  chartMessageSeed = nextChartMessage
  previewMessageSeed = nextPreviewMessage
})

function stopStreaming(): void {
  if (chatTimer) clearInterval(chatTimer)
  chatTimer = null
  chatStreaming.value = false
  chatMessages.value = chatMessages.value.map((message) =>
    message.status === 'streaming' ? { ...message, status: 'complete' } : message,
  )
}

function streamAnswer(messageId: string, text = cannedAnswer.value): void {
  stopStreaming()
  chatStreaming.value = true
  let index = 0
  chatTimer = setInterval(() => {
    const chunk = text.slice(index, index + 4)
    index += 4
    chatMessages.value = chatMessages.value.map((message) =>
      message.id === messageId
        ? {
            ...message,
            content: message.content + chunk,
            status: index >= text.length ? 'complete' : 'streaming',
          }
        : message,
    )
    if (index >= text.length) stopStreaming()
  }, 28)
}

function streamReasoning(messageId: string, text: string): void {
  stopStreaming()
  chatStreaming.value = true
  let index = 0
  chatTimer = setInterval(() => {
    const chunk = text.slice(index, index + 3)
    index += 3
    chatMessages.value = chatMessages.value.map((message) =>
      message.id === messageId
        ? { ...message, reasoning: (message.reasoning ?? '') + chunk, status: 'streaming' }
        : message,
    )
    if (index >= text.length) {
      if (chatTimer) clearInterval(chatTimer)
      chatTimer = null
      streamAnswer(messageId)
    }
  }, 24)
}

function sendChat(payload: { text: string; attachments: YdChatAttachment[]; thinking?: boolean }): void {
  const userId = `user-${Date.now()}`
  const assistantId = `assistant-${Date.now()}`
  chatMessages.value = [
    ...chatMessages.value,
    {
      id: userId,
      role: 'user',
      content: payload.text,
      createdAt: Date.now(),
      status: 'complete',
      attachments: payload.attachments,
    },
    {
      id: assistantId,
      role: 'assistant',
      content: '',
      reasoning: '',
      createdAt: Date.now(),
      status: 'streaming',
    },
  ]
  if (payload.thinking) streamReasoning(assistantId, reasoningText.value)
  else streamAnswer(assistantId)
}

function regenerate(): void {
  const last = [...chatMessages.value].reverse().find((message) => message.role === 'assistant')
  if (!last) return
  chatMessages.value = chatMessages.value.map((message) =>
    message.id === last.id ? { ...message, content: '', status: 'streaming' } : message,
  )
  streamAnswer(last.id)
}

function feedback(_message: YdChatMessage, value: 'up' | 'down' | null): void {
  toast.info(
    t('advanced.feedback_value', { value: feedbackValueLabel(value) }),
    t('advanced.feedback_title'),
  )
}

onBeforeUnmount(() => {
  if (chatTimer) clearInterval(chatTimer)
})

interface WorkflowCopyNode {
  title: string
  prompt?: string
  instructions?: string
}

type WorkflowNodeKey = 'start' | 'agent' | 'approval' | 'fix' | 'end'

function buildWorkflowCopy(): {
  name: string
  nodes: Record<WorkflowNodeKey, WorkflowCopyNode>
} {
  return {
    name: t('advanced.workflow_name'),
    nodes: {
      start: { title: t('advanced.node_start') },
      agent: {
        title: t('advanced.node_agent'),
        prompt: t('advanced.node_agent_prompt'),
      },
      approval: {
        title: t('advanced.node_approval'),
        instructions: t('advanced.node_approval_instructions'),
      },
      fix: { title: t('advanced.node_fix') },
      end: { title: t('advanced.node_end') },
    },
  }
}

let workflowCopy = buildWorkflowCopy()
const start = createWorkflowNode('start', { x: 40, y: 220 }, { title: workflowCopy.nodes.start.title })
const agent = createWorkflowNode(
  'agent',
  { x: 360, y: 200 },
  {
    title: workflowCopy.nodes.agent.title,
    config: {
      agent: 'diagnosis-agent',
      prompt: workflowCopy.nodes.agent.prompt,
      model: 'claude-sonnet-5-5',
      temperature: 0.2,
    },
  },
)
const approval = createWorkflowNode(
  'approval',
  { x: 680, y: 200 },
  {
    title: workflowCopy.nodes.approval.title,
    config: {
      approver: 'team-lead',
      instructions: workflowCopy.nodes.approval.instructions,
    },
  },
)
const fix = createWorkflowNode(
  'tool',
  { x: 1000, y: 90 },
  {
    title: workflowCopy.nodes.fix.title,
    config: { tool: 'apply_patch', args: { dryRun: false }, timeout: 30, retries: 1 },
  },
)
const end = createWorkflowNode('end', { x: 1280, y: 220 }, { title: workflowCopy.nodes.end.title })
const workflowModel = ref<YdWorkflowGraph>({
  version: 1,
  id: 'workflow-diagnosis',
  name: workflowCopy.name,
  nodes: [start, agent, approval, fix, end],
  edges: [
    createWorkflowEdge(start.id, 'out', agent.id, 'in'),
    createWorkflowEdge(agent.id, 'out', approval.id, 'in'),
    createWorkflowEdge(approval.id, 'approved', fix.id, 'in'),
    createWorkflowEdge(fix.id, 'out', end.id, 'in'),
    createWorkflowEdge(approval.id, 'rejected', end.id, 'in'),
  ],
})
const selectedWorkflow = ref<YdWorkflowNode | null>(null)

function onWorkflowSelect(node: YdWorkflowNode | null): void {
  selectedWorkflow.value = node
}

const workflowNodeIds: Record<WorkflowNodeKey, string> = {
  start: start.id,
  agent: agent.id,
  approval: approval.id,
  fix: fix.id,
  end: end.id,
}

watch(locale, () => {
  const previous = workflowCopy
  const next = buildWorkflowCopy()
  const nodes = workflowModel.value.nodes.map((node) => {
    const key = (Object.keys(workflowNodeIds) as WorkflowNodeKey[]).find(
      (item) => workflowNodeIds[item] === node.id,
    )
    if (!key) return node
    const previousCopy = previous.nodes[key]
    const nextCopy = next.nodes[key]
    const config = { ...node.config }
    if (
      previousCopy.prompt !== undefined &&
      nextCopy.prompt !== undefined &&
      config.prompt === previousCopy.prompt
    ) {
      config.prompt = nextCopy.prompt
    }
    if (
      previousCopy.instructions !== undefined &&
      nextCopy.instructions !== undefined &&
      config.instructions === previousCopy.instructions
    ) {
      config.instructions = nextCopy.instructions
    }
    return {
      ...node,
      title: node.title === previousCopy.title ? nextCopy.title : node.title,
      config,
    }
  })
  workflowModel.value = {
    ...workflowModel.value,
    name: workflowModel.value.name === previous.name ? next.name : workflowModel.value.name,
    nodes,
  }
  workflowCopy = next
})

/**
 * Demo executor: approvals choose the approved branch; other nodes return their id.
 * A real host injects its backend executor instead.
 * 演示执行器：审批节点选择“通过”分支，其他节点返回自身 ID。
 * 真实宿主应注入后端执行器。
 */
function workflowExecutor(context: YdWorkflowExecutionContext): YdWorkflowNodeResult {
  if (context.node.type === 'approval') {
    return { status: 'success', branch: 'approved', output: { approved: true } }
  }
  return { status: 'success', output: { node: context.node.id } }
}

function onWorkflowRun(result: YdWorkflowRunResult): void {
  if (result.status === 'success') {
    toast.success(t('advanced.workflow_success'), t('advanced.workflow_run_title'))
  } else {
    toast.error(
      t('advanced.workflow_error', { status: result.status }),
      t('advanced.workflow_run_title'),
    )
  }
}

function buildA2uiFormComponents(): unknown[] {
  return [
    {
      id: 'title',
      component: 'Text',
      text: t('advanced.a2ui_form_title'),
      weight: 1,
    },
    {
      id: 'desc',
      component: 'Text',
      text: t('advanced.a2ui_form_desc'),
      variant: 'caption',
    },
    {
      id: 'name',
      component: 'TextField',
      label: t('advanced.a2ui_name'),
      value: { '@path': '/name' },
      placeholder: t('advanced.a2ui_name_placeholder'),
    },
    {
      id: 'plans',
      component: 'ChoicePicker',
      label: t('advanced.a2ui_plans'),
      variant: 'multipleSelection',
      displayStyle: 'chips',
      filterable: true,
      options: [
        { label: t('advanced.a2ui_plan_standard'), value: 'standard' },
        { label: t('advanced.a2ui_plan_pro'), value: 'pro' },
        { label: t('advanced.a2ui_plan_enterprise'), value: 'enterprise' },
      ],
      value: { '@path': '/plans' },
    },
    { id: 'submitLabel', component: 'Text', text: t('advanced.a2ui_submit') },
  ]
}

const a2uiStore = createA2uiStore()
const a2uiRenderKey = ref(0)
const a2uiSubmitContext = ref<string | null>(null)

function readA2uiData(): Record<string, unknown> | null {
  const value = a2uiStore.getSurface('demo')?.data
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function buildA2uiResultComponent(context: string): Record<string, unknown> {
  return {
    id: 'result',
    component: 'Text',
    text: t('advanced.a2ui_submitted', { context }),
    variant: 'caption',
  }
}

function buildA2uiMessages(): unknown[] {
  const context = a2uiSubmitContext.value
  const children = ['title', 'desc', 'name', 'plans', 'submit']
  if (context !== null) children.push('result')
  const components: unknown[] = [
    { id: 'root', component: 'Column', children },
    ...buildA2uiFormComponents(),
    {
      id: 'submit',
      component: 'Button',
      variant: 'primary',
      child: 'submitLabel',
      action: {
        event: {
          name: 'submit',
          context: { name: { '@path': '/name' }, plans: { '@path': '/plans' } },
        },
      },
    },
  ]
  if (context !== null) components.push(buildA2uiResultComponent(context))
  return [
    { version: '1.0', createSurface: { surfaceId: 'demo', catalogId: 'basic' } },
    { version: '1.0', updateComponents: { surfaceId: 'demo', components } },
    {
      version: '1.0',
      updateDataModel: {
        surfaceId: 'demo',
        path: '/',
        value: readA2uiData() ?? { name: 'Ada', plans: ['pro'] },
      },
    },
  ]
}

const a2uiMessages = ref<unknown[]>(buildA2uiMessages())

watch(locale, () => {
  // Rebuild the surface with the current data snapshot so labels translate without losing input.
  // 使用当前数据快照重建表面，使标签完成翻译且不丢失输入。
  a2uiMessages.value = buildA2uiMessages()
  a2uiRenderKey.value += 1
})

function onA2uiAction(payload: unknown): void {
  const action = (payload as { action?: { name?: string; context?: unknown } }).action
  toast.success(
    t('advanced.a2ui_action_toast', {
      name: action?.name ?? t('advanced.a2ui_unknown_action'),
    }),
    t('advanced.a2ui_action_title'),
  )
  if (action?.name === 'submit') {
    a2uiSubmitContext.value = JSON.stringify(action.context)
    // Rebuild with the submitted result; the external store keeps the user's field values.
    // 重建并展示提交结果；外部存储保留用户字段值。
    a2uiMessages.value = buildA2uiMessages()
    a2uiRenderKey.value += 1
  }
}

function insertFormula(): void {
  markdown.value += `\n\n${t('advanced.insert_formula_text')}`
}
</script>

<template>
  <div class="demo-section">
    <YdPageHeader :title="t('advanced.title')" :description="t('advanced.description')">
      <template #meta>
        <YdTag icon="sigma">KaTeX</YdTag>
        <YdTag icon="workflow">BaklavaJS</YdTag>
        <YdTag icon="bot">A2UI v1.0</YdTag>
      </template>
    </YdPageHeader>

    <YdCard :title="t('advanced.markdown_title')" :description="t('advanced.markdown_desc')">
      <YdMarkdownEditor v-model="markdown" height="28rem" />
    </YdCard>

    <YdRow :gutter="16" :row-gutter="16">
      <YdCol :span="24" :xl="14">
        <YdCard :title="t('advanced.chat_title')" :description="t('advanced.chat_desc')">
          <YdMarkdownChat
            v-model="chatMessages"
            :streaming="chatStreaming"
            :title="t('advanced.chat_assistant_name')"
            height="30rem"
            :suggestions="chatSuggestions"
            @send="sendChat"
            @stop="stopStreaming"
            @regenerate="regenerate"
            @feedback="feedback"
          />
        </YdCard>
      </YdCol>
      <YdCol :span="24" :xl="10">
        <YdCard :title="t('advanced.a2ui_title')" :description="t('advanced.a2ui_desc')">
          <YdA2uiRenderer
            :key="a2uiRenderKey"
            :store="a2uiStore"
            :messages="a2uiMessages"
            @action="onA2uiAction"
          />
          <template #footer>
            <div class="flex items-center gap-2 text-xs text-subtle">
              <YdBadge tone="success" variant="soft">v1.0</YdBadge>
              {{ t('advanced.a2ui_support') }}
            </div>
          </template>
        </YdCard>
      </YdCol>
    </YdRow>

    <YdCard :title="t('advanced.workflow_title')" :description="t('advanced.workflow_desc')">
      <YdWorkflowDesigner
        v-model="workflowModel"
        :executor="workflowExecutor"
        height="40rem"
        @node-select="onWorkflowSelect"
        @run="onWorkflowRun"
      />
      <p class="mt-2 text-xs text-subtle">
        {{ selectedWorkflow
          ? t('advanced.workflow_selected', {
              title: selectedWorkflow.title,
              id: selectedWorkflow.id,
            })
          : t('advanced.workflow_selected_empty') }}
      </p>
    </YdCard>

    <YdCard :title="t('advanced.run_result_title')">
      <div class="flex flex-wrap items-center gap-2">
        <YdButton
          variant="outline"
          tone="neutral"
          icon="play"
          @click="sendChat({ text: t('advanced.send_sample_text'), attachments: [] })"
        >
          {{ t('advanced.send_sample') }}
        </YdButton>
        <YdButton variant="outline" tone="neutral" icon="sigma" @click="insertFormula">
          {{ t('advanced.insert_formula') }}
        </YdButton>
        <YdButton variant="outline" tone="neutral" icon="refresh-cw" @click="regenerate">
          {{ t('advanced.regenerate') }}
        </YdButton>
      </div>
    </YdCard>
  </div>
</template>