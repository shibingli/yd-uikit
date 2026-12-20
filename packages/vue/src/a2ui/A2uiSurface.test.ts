import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { createA2uiStore } from '@yd-uikit/headless'
import YdDatePicker from '../components/forms/YdDatePicker/YdDatePicker.vue'
import YdTimePicker from '../components/forms/YdTimePicker/YdTimePicker.vue'
import YdInput from '../components/primitives/YdInput/YdInput.vue'
import YdA2uiSurface from './YdA2uiSurface.vue'

function mountThemedSurface(theme: Record<string, unknown>) {
  const store = createA2uiStore()
  store.process({
    createSurface: {
      surfaceId: 'themed',
      theme,
      components: [{ id: 'root', component: 'Column' }],
    },
  })
  return mount(YdA2uiSurface, {
    props: { store, surfaceId: 'themed' },
    attachTo: document.body,
  })
}

describe('YdA2uiSurface theme safety', () => {
  it('ignores a lone background or foreground and falls back to tokens', () => {
    const backgroundOnly = mountThemedSurface({ backgroundColor: '#ffffff' })
    const surface = backgroundOnly.get('.yd-a2ui-surface').element as HTMLElement
    expect(surface.style.getPropertyValue('--color-background')).toBe('')
    expect(surface.style.getPropertyValue('--color-foreground')).toBe('')
    backgroundOnly.unmount()

    const foregroundOnly = mountThemedSurface({ foregroundColor: '#ffffff' })
    const foregroundSurface = foregroundOnly.get('.yd-a2ui-surface').element as HTMLElement
    expect(foregroundSurface.style.getPropertyValue('--color-foreground')).toBe('')
    foregroundOnly.unmount()
  })

  it('applies an accessible pair and rejects a low-contrast pair', () => {
    const accessible = mountThemedSurface({
      backgroundColor: '#000000',
      foregroundColor: '#ffffff',
    })
    const accessibleSurface = accessible.get('.yd-a2ui-surface').element as HTMLElement
    expect(accessibleSurface.style.getPropertyValue('--color-background')).toBe('#000000')
    expect(accessibleSurface.style.getPropertyValue('--color-foreground')).toBe('#ffffff')
    accessible.unmount()

    const lowContrast = mountThemedSurface({
      backgroundColor: '#ffffff',
      foregroundColor: '#f0f0f0',
    })
    const lowContrastSurface = lowContrast.get('.yd-a2ui-surface').element as HTMLElement
    expect(lowContrastSurface.style.getPropertyValue('--color-background')).toBe('')
    expect(lowContrastSurface.style.getPropertyValue('--color-foreground')).toBe('')
    lowContrast.unmount()
  })

  it('derives an accessible on-primary colour without hardcoded brand text', () => {
    const wrapper = mountThemedSurface({ primaryColor: '#ffffff' })
    const surface = wrapper.get('.yd-a2ui-surface').element as HTMLElement
    expect(surface.style.getPropertyValue('--color-primary')).toBe('#ffffff')
    expect(surface.style.getPropertyValue('--color-on-primary')).toBe('black')
    expect(surface.style.getPropertyValue('--color-on-primary')).not.toContain('#111827')
    wrapper.unmount()
  })
})

describe('YdA2uiSurface recursion guard', () => {
  it('degrades a self-referencing component instead of recursing forever', () => {
    const store = createA2uiStore()
    store.process({
      createSurface: {
        surfaceId: 'cycle',
        components: [{ id: 'root', component: 'Column', children: ['root'] }],
      },
    })
    const wrapper = mount(YdA2uiSurface, {
      props: { store, surfaceId: 'cycle' },
      attachTo: document.body,
    })
    expect(wrapper.text()).toMatch(/cyclic|循环/i)
    wrapper.unmount()
  })
})

describe('YdA2uiSurface unknown components', () => {
  it('degrades unknown component types with the shared warning copy', () => {
    const store = createA2uiStore()
    store.process({
      createSurface: {
        surfaceId: 'unknown',
        components: [{ id: 'root', component: 'MysteryWidget' }],
      },
    })
    const wrapper = mount(YdA2uiSurface, {
      props: { store, surfaceId: 'unknown' },
      attachTo: document.body,
    })
    expect(wrapper.text()).toContain('暂不支持的组件：MysteryWidget')
    wrapper.unmount()
  })
})

describe('YdA2uiSurface bound booleans', () => {
  it('resolves data-bound date, time and filter flags', () => {
    const store = createA2uiStore()
    store.process({
      createSurface: {
        surfaceId: 'flags',
        dataModel: { flags: { date: true, time: false, filter: false } },
        components: [
          { id: 'root', component: 'Column', children: ['when', 'pick'] },
          {
            id: 'when',
            component: 'DateTimeInput',
            label: 'When',
            value: '2026-12-18T12:30:00',
            enableDate: { '@path': '/flags/date' },
            enableTime: { '@path': '/flags/time' },
          },
          {
            id: 'pick',
            component: 'ChoicePicker',
            label: 'Pick',
            variant: 'multipleSelection',
            filterable: { '@path': '/flags/filter' },
            options: [{ value: 'one', label: 'One' }],
          },
        ],
      },
    })
    const wrapper = mount(YdA2uiSurface, {
      props: { store, surfaceId: 'flags' },
      attachTo: document.body,
    })
    expect(wrapper.findComponent(YdDatePicker).exists()).toBe(true)
    expect(wrapper.findComponent(YdTimePicker).exists()).toBe(false)
    expect(wrapper.findComponent(YdInput).exists()).toBe(false)
    wrapper.unmount()
  })
})

interface ActionPayload {
  action: { context: Record<string, unknown> }
  functionCall?: { call: string; args: Record<string, unknown> }
}

function mountActionSurface(action: unknown, readonly = false) {
  const store = createA2uiStore()
  store.process({
    createSurface: {
      surfaceId: 'actions',
      dataModel: { user: { name: 'Ada' } },
      components: [
        { id: 'root', component: 'Column', children: ['send'] },
        { id: 'send', component: 'Button', child: 'label', action },
        { id: 'label', component: 'Text', text: 'Send' },
      ],
    },
  })
  const wrapper = mount(YdA2uiSurface, {
    props: { store, surfaceId: 'actions', readonly },
    attachTo: document.body,
  })
  return { store, wrapper }
}

describe('YdA2uiSurface action dispatch', () => {
  it('emits action and functionCall payloads with resolved args', async () => {
    const { store, wrapper } = mountActionSurface({
      functionCall: {
        call: 'persist',
        args: {
          name: { '@path': '/user/name' },
          nested: { user: { '@path': '/user' } },
          list: [{ '@path': '/user/name' }, { literalString: 'tail' }],
        },
      },
    })
    await wrapper.get('button').trigger('click')

    const actions = wrapper.emitted('action')
    const calls = wrapper.emitted('function-call')
    expect(actions).toHaveLength(1)
    expect(calls).toHaveLength(1)
    const payload = calls?.[0]?.[0] as ActionPayload
    expect(payload.functionCall).toEqual({
      call: 'persist',
      args: {
        name: 'Ada',
        nested: { user: { name: 'Ada' } },
        list: ['Ada', 'tail'],
      },
    })
    expect(store.warnings).toEqual([])
    wrapper.unmount()
  })

  it('degrades invalid functionCall and unknown actions visibly without emitting', async () => {
    const invalid = mountActionSurface({
      functionCall: { args: { name: { '@path': '/user/name' } } },
    })
    await invalid.wrapper.get('button').trigger('click')
    expect(invalid.wrapper.emitted('action')).toBeUndefined()
    expect(invalid.wrapper.emitted('function-call')).toBeUndefined()
    expect(invalid.wrapper.find('[data-tone="warning"]').exists()).toBe(true)
    expect(invalid.wrapper.text()).toContain('操作失败')
    expect(invalid.store.warnings).toContain('a2ui_invalid_function_call')
    invalid.wrapper.unmount()

    const unknown = mountActionSurface({ mystery: true })
    await unknown.wrapper.get('button').trigger('click')
    expect(unknown.wrapper.emitted('action')).toBeUndefined()
    expect(unknown.wrapper.find('[data-tone="warning"]').exists()).toBe(true)
    expect(unknown.store.warnings).toContain('a2ui_unknown_action')
    unknown.wrapper.unmount()
  })

  it('never dispatches or warns while readonly and disables the button', async () => {
    const { store, wrapper } = mountActionSurface(
      { functionCall: { call: 'persist', args: {} } },
      true,
    )
    expect(wrapper.get('button').attributes('disabled')).toBeDefined()
    await wrapper.get('button').trigger('click')
    expect(wrapper.emitted('action')).toBeUndefined()
    expect(wrapper.find('[data-tone="warning"]').exists()).toBe(false)
    expect(store.warnings).toEqual([])
    wrapper.unmount()
  })

  it('shows a visible warning for unsupported @call values', () => {
    const store = createA2uiStore()
    store.process({
      createSurface: {
        surfaceId: 'call',
        components: [{ id: 'root', component: 'Text', text: { '@call': 'now' } }],
      },
    })
    const wrapper = mount(YdA2uiSurface, {
      props: { store, surfaceId: 'call' },
      attachTo: document.body,
    })
    expect(wrapper.find('[data-a2ui-warning="unresolved_call"]').exists()).toBe(true)
    expect(store.warnings).toContain('a2ui_unresolved_call')
    wrapper.unmount()
  })
})