/*
 * Vue chat windowing tests: long conversations render a bounded window,
 * loading earlier messages preserves the reading anchor and focus.
 * Vue 会话窗口化测试：长对话只渲染有界窗口，
 * 加载更早消息时保持阅读锚点与焦点。
 */
import { ydI18n } from '@yd-uikit/headless'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { h, nextTick } from 'vue'
import type { YdChatMessage } from '../../../types'
import YdChatPanel from '../YdChatPanel/YdChatPanel.vue'

afterEach(() => {
  document.body.innerHTML = ''
})

function message(patch: Partial<YdChatMessage>): YdChatMessage {
  return {
    id: 'm1',
    role: 'assistant',
    content: 'answer',
    status: 'complete',
    ...patch,
  }
}

function conversation(count: number): YdChatMessage[] {
  return Array.from({ length: count }, (_, index) =>
    message({ id: `m${index}`, role: index % 2 === 0 ? 'assistant' : 'user', content: `answer ${index}` }),
  )
}

function rows(wrapper: VueWrapper) {
  return wrapper.findAll('.yd-chat-row')
}

function loadEarlier(wrapper: VueWrapper) {
  return wrapper.find('[data-yd-chat-load-earlier]')
}

/** Simulates a laid-out scroll box because jsdom has no layout. | jsdom 没有布局，用固定行高模拟滚动容器。 */
function mockScrollHeight(wrapper: VueWrapper, rowHeight = 100): HTMLElement {
  const log = wrapper.find('[role="log"]').element as HTMLElement
  Object.defineProperty(log, 'scrollHeight', {
    configurable: true,
    get: () => rows(wrapper).length * rowHeight,
  })
  return log
}

describe('YdChatPanel message window', () => {
  it('defaults to a 100-message window', () => {
    const wrapper = mount(YdChatPanel, { props: { modelValue: conversation(500) } })

    expect(rows(wrapper)).toHaveLength(100)
    expect(rows(wrapper)[0]?.attributes('data-message-index')).toBe('400')
    expect(loadEarlier(wrapper).exists()).toBe(true)

    wrapper.unmount()
  })

  it('renders only the latest window and expands without losing scroll or focus', async () => {
    const wrapper = mount(YdChatPanel, {
      props: { modelValue: conversation(500), windowSize: 100 },
      attachTo: document.body,
    })
    const log = mockScrollHeight(wrapper)
    log.scrollTop = 25

    expect(rows(wrapper)).toHaveLength(100)
    expect(rows(wrapper)[0]?.attributes('data-message-index')).toBe('400')
    expect(rows(wrapper)[0]?.text()).toContain('answer 400')
    expect(rows(wrapper)[99]?.attributes('data-message-index')).toBe('499')
    expect(rows(wrapper)[99]?.text()).toContain('answer 499')
    expect(wrapper.text()).not.toContain('answer 399')

    const button = loadEarlier(wrapper)
    expect(button.exists()).toBe(true)
    expect(button.text()).toContain(ydI18n.t('chat.load_earlier'))
    const hint = wrapper.find('[data-yd-chat-window-hint]')
    expect(hint.attributes('aria-live')).toBe('off')
    expect(button.attributes('aria-describedby')).toBe(hint.attributes('id'))
    expect(hint.text()).toBe(ydI18n.t('chat.windowed_hint', { count: 100, total: 500 }))

    await button.trigger('click')
    await flushPromises()

    expect(rows(wrapper)).toHaveLength(200)
    expect(rows(wrapper)[0]?.attributes('data-message-index')).toBe('300')
    expect(rows(wrapper)[0]?.text()).toContain('answer 300')
    expect(log.scrollTop).toBe(10025)
    expect(document.activeElement).toBe(loadEarlier(wrapper).element)
    expect(wrapper.find('[data-yd-chat-window-hint]').text()).toBe(
      ydI18n.t('chat.windowed_hint', { count: 200, total: 500 }),
    )

    wrapper.unmount()
  })

  it('keeps focus on the reading anchor when the load button disappears', async () => {
    const wrapper = mount(YdChatPanel, {
      props: { modelValue: conversation(150), windowSize: 100 },
      attachTo: document.body,
    })
    const log = mockScrollHeight(wrapper)
    log.scrollTop = 40

    expect(rows(wrapper)).toHaveLength(100)
    expect(loadEarlier(wrapper).exists()).toBe(true)

    await loadEarlier(wrapper).trigger('click')
    await flushPromises()

    expect(rows(wrapper)).toHaveLength(150)
    expect(loadEarlier(wrapper).exists()).toBe(false)
    expect(wrapper.find('[data-yd-chat-window-hint]').exists()).toBe(false)
    expect(log.scrollTop).toBe(5040)

    // The pre-update first-visible row (index 50) keeps focus instead of jumping to row 0.
    // 更新前首个可见行（索引 50）保持焦点，而不是跳到第 0 行。
    const anchor = wrapper.find('.yd-chat-row[data-message-index="50"]')
    expect(anchor.text()).toContain('answer 50')
    expect(anchor.attributes('tabindex')).toBe('-1')
    expect(document.activeElement).toBe(anchor.element)

    wrapper.unmount()
  })

  it('renders every message when windowSize is 0', () => {
    const wrapper = mount(YdChatPanel, {
      props: { modelValue: conversation(500), windowSize: 0 },
    })

    expect(rows(wrapper)).toHaveLength(500)
    expect(rows(wrapper)[0]?.attributes('data-message-index')).toBe('0')
    expect(rows(wrapper)[499]?.attributes('data-message-index')).toBe('499')
    expect(loadEarlier(wrapper).exists()).toBe(false)
    expect(wrapper.find('[data-yd-chat-window-hint]').exists()).toBe(false)

    wrapper.unmount()
  })

  it('pins the latest window when a message arrives while following', async () => {
    const initial = conversation(500)
    const wrapper = mount(YdChatPanel, {
      props: { modelValue: initial, windowSize: 100 },
      attachTo: document.body,
    })
    mockScrollHeight(wrapper)

    await wrapper.setProps({
      modelValue: [...initial, message({ id: 'fresh', role: 'user', content: 'fresh message' })],
    })
    await nextTick()

    // Follow mode keeps exactly the latest window instead of growing it.
    // 跟随模式只保留最新窗口，不随追加增长。
    expect(rows(wrapper)).toHaveLength(100)
    expect(rows(wrapper)[0]?.attributes('data-message-index')).toBe('401')
    expect(wrapper.find('.yd-chat-row[data-message-index="400"]').exists()).toBe(false)
    const latest = wrapper.find('.yd-chat-row[data-message-index="500"]')
    expect(latest.exists()).toBe(true)
    expect(latest.text()).toContain('fresh message')
    expect(wrapper.find('[data-yd-chat-window-hint]').text()).toBe(
      ydI18n.t('chat.windowed_hint', { count: 100, total: 501 }),
    )

    wrapper.unmount()
  })

  it('freezes the visible window when a message arrives while scrolled up', async () => {
    const initial = conversation(500)
    const wrapper = mount(YdChatPanel, {
      props: { modelValue: initial, windowSize: 100 },
      attachTo: document.body,
    })
    const log = mockScrollHeight(wrapper)
    Object.defineProperty(log, 'clientHeight', { configurable: true, get: () => 400 })
    log.scrollTop = 4200
    await wrapper.find('[role="log"]').trigger('scroll')

    await wrapper.setProps({
      modelValue: [...initial, message({ id: 'fresh', role: 'user', content: 'fresh message' })],
    })
    await nextTick()

    // The frozen start keeps the row being read and grows the window by the append.
    // 冻结的起点保留正在阅读的消息行，并随追加增长窗口。
    expect(rows(wrapper)).toHaveLength(101)
    expect(rows(wrapper)[0]?.attributes('data-message-index')).toBe('400')
    const anchor = wrapper.find('.yd-chat-row[data-message-index="400"]')
    expect(anchor.exists()).toBe(true)
    expect(anchor.text()).toContain('answer 400')
    const latest = wrapper.find('.yd-chat-row[data-message-index="500"]')
    expect(latest.exists()).toBe(true)
    expect(latest.text()).toContain('fresh message')
    expect(log.scrollTop).toBe(4200)
    expect(wrapper.find('[data-yd-chat-window-hint]').text()).toBe(
      ydI18n.t('chat.windowed_hint', { count: 101, total: 501 }),
    )

    wrapper.unmount()
  })

  it('caps frozen growth and subtracts removed row heights from scrollTop', async () => {
    const initial = conversation(500)
    const wrapper = mount(YdChatPanel, {
      props: { modelValue: initial, windowSize: 100 },
      attachTo: document.body,
    })
    const log = mockScrollHeight(wrapper, 10)
    Object.defineProperty(log, 'clientHeight', { configurable: true, get: () => 400 })
    log.scrollTop = 500
    await wrapper.find('[role="log"]').trigger('scroll')

    const frozen = [...initial, message({ id: 'fresh', role: 'user', content: 'fresh message' })]
    await wrapper.setProps({ modelValue: frozen })
    await nextTick()
    expect(rows(wrapper)).toHaveLength(101)

    // jsdom has no layout; give every rendered row the same measured height.
    // jsdom 没有布局；为每个已渲染行设置相同的测量高度。
    for (const row of rows(wrapper)) {
      Object.defineProperty(row.element, 'offsetHeight', { configurable: true, value: 10 })
    }

    const extras = Array.from({ length: 100 }, (_, index) =>
      message({ id: `extra-${index}`, role: 'user', content: `extra ${index}` }),
    )
    await wrapper.setProps({ modelValue: [...frozen, ...extras] })
    await nextTick()

    // 601 total messages exceed the 2x window cap; the oldest rendered row is dropped.
    // 共 601 条消息超过 2 倍窗口硬上限，最旧的已渲染行被移除。
    expect(rows(wrapper)).toHaveLength(200)
    expect(rows(wrapper)[0]?.attributes('data-message-index')).toBe('401')
    expect(rows(wrapper)[0]?.text()).toContain('answer 401')
    expect(wrapper.find('.yd-chat-row[data-message-index="400"]').exists()).toBe(false)
    expect(rows(wrapper)[199]?.attributes('data-message-index')).toBe('600')
    expect(rows(wrapper)[199]?.text()).toContain('extra 99')
    expect(log.scrollTop).toBe(490)

    wrapper.unmount()
  })

  it('focuses the reading anchor after four expansions remove the load button', async () => {
    const wrapper = mount(YdChatPanel, {
      props: { modelValue: conversation(500), windowSize: 100 },
      attachTo: document.body,
    })
    mockScrollHeight(wrapper)

    for (let step = 0; step < 4; step += 1) {
      const button = loadEarlier(wrapper)
      expect(button.exists()).toBe(true)
      await button.trigger('click')
      await flushPromises()
    }

    // The fourth expansion reveals rows 0-99; focus stays on pre-update row 100.
    // 第四次展开显示 0-99 行；焦点保持在更新前的第 100 行。
    expect(rows(wrapper)).toHaveLength(500)
    expect(loadEarlier(wrapper).exists()).toBe(false)
    const focused = document.activeElement as HTMLElement | null
    expect(focused?.classList.contains('yd-chat-row')).toBe(true)
    expect(focused?.getAttribute('data-message-index')).toBe('100')
    expect(focused?.textContent).toContain('answer 100')

    wrapper.unmount()
  })

  it('resets an expanded window when the conversation identity changes', async () => {
    const wrapper = mount(YdChatPanel, {
      props: { modelValue: conversation(500), windowSize: 100 },
      attachTo: document.body,
    })
    mockScrollHeight(wrapper)

    for (let step = 0; step < 4; step += 1) {
      await loadEarlier(wrapper).trigger('click')
      await flushPromises()
    }
    expect(rows(wrapper)).toHaveLength(500)

    const next = Array.from({ length: 500 }, (_, index) =>
      message({ id: `n${index}`, content: `next ${index}` }),
    )
    await wrapper.setProps({ modelValue: next })
    await nextTick()

    // A replaced conversation starts from the latest window instead of row 0.
    // 替换后的会话从最新窗口开始，而不是第 0 行。
    expect(rows(wrapper)).toHaveLength(100)
    expect(rows(wrapper)[0]?.attributes('data-message-index')).toBe('400')
    expect(rows(wrapper)[0]?.text()).toContain('next 400')
    expect(wrapper.find('[data-yd-chat-window-hint]').text()).toBe(
      ydI18n.t('chat.windowed_hint', { count: 100, total: 500 }),
    )

    wrapper.unmount()
  })

  it('resets an expanded window when the conversation shrinks below it', async () => {
    const initial = conversation(500)
    const wrapper = mount(YdChatPanel, {
      props: { modelValue: initial, windowSize: 100 },
      attachTo: document.body,
    })
    mockScrollHeight(wrapper)

    for (let step = 0; step < 4; step += 1) {
      await loadEarlier(wrapper).trigger('click')
      await flushPromises()
    }
    expect(rows(wrapper)).toHaveLength(500)

    await wrapper.setProps({ modelValue: initial.slice(0, 300) })
    await nextTick()

    // 300 messages are below the 500-row expanded window, so the latest 100 render.
    // 300 条消息少于已展开的 500 行窗口，因此只渲染最近 100 条。
    expect(rows(wrapper)).toHaveLength(100)
    expect(rows(wrapper)[0]?.attributes('data-message-index')).toBe('200')
    expect(rows(wrapper)[0]?.text()).toContain('answer 200')

    wrapper.unmount()
  })

  it('keeps original message indexes in message and action slots', async () => {
    const wrapper = mount(YdChatPanel, {
      props: { modelValue: conversation(500), windowSize: 100 },
      slots: {
        message: ({ message: item, index }: { message: YdChatMessage; index: number }) =>
          h(
            'span',
            { class: 'window-slot', 'data-index': String(index), 'data-id': item.id },
            item.content,
          ),
        'message-actions': ({ index }: { index: number }) =>
          h('span', { class: 'window-action-slot', 'data-index': String(index) }),
      },
      attachTo: document.body,
    })

    const slots = wrapper.findAll('.window-slot')
    expect(slots).toHaveLength(100)
    expect(slots[0]?.attributes('data-index')).toBe('400')
    expect(slots[0]?.attributes('data-id')).toBe('m400')
    expect(slots[0]?.text()).toBe('answer 400')
    expect(slots[99]?.attributes('data-index')).toBe('499')
    expect(wrapper.findAll('.window-action-slot')[0]?.attributes('data-index')).toBe('400')

    await loadEarlier(wrapper).trigger('click')
    await flushPromises()

    const expanded = wrapper.findAll('.window-slot')
    expect(expanded).toHaveLength(200)
    expect(expanded[0]?.attributes('data-index')).toBe('300')
    expect(expanded[0]?.attributes('data-id')).toBe('m300')
    expect(expanded[0]?.text()).toBe('answer 300')
    expect(expanded[199]?.attributes('data-index')).toBe('499')
    expect(wrapper.findAll('.window-action-slot')[0]?.attributes('data-index')).toBe('300')

    wrapper.unmount()
  })
})