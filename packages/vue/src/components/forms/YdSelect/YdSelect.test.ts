/*
 * Vue select ARIA structure, grouping and keyboard clear regression tests.
 * Vue 选择器 ARIA 结构、分组与键盘清除回归测试。
 */
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { h, nextTick } from 'vue'
import { expectNoSeriousA11yViolations } from '../../../../../../test/a11y'
import YdConfigProvider from '../../config/YdConfigProvider/YdConfigProvider.vue'
import YdFormField from '../../primitives/YdFormField/YdFormField.vue'
import YdSelect from './YdSelect.vue'

async function settle(): Promise<void> {
  await nextTick()
  await nextTick()
  await nextTick()
}

const groupedOptions = [
  { value: 'active', label: 'Active', group: 'Regular' },
  { value: 'paused', label: 'Paused', group: 'Regular' },
  { value: 'archived', label: 'Archived', group: 'History' },
]

afterEach(() => {
  document.body.innerHTML = ''
})

describe('YdSelect listbox semantics', () => {
  it('renders role=group with aria-labelledby for grouped options', async () => {
    const wrapper = mount(YdSelect, {
      props: { options: groupedOptions, ariaLabel: 'Status' },
      attachTo: document.body,
    })
    await wrapper.get('[role="combobox"]').trigger('click')
    await settle()

    const groups = Array.from(document.querySelectorAll<HTMLElement>('[role="listbox"] [role="group"]'))
    expect(groups).toHaveLength(2)
    for (const group of groups) {
      const labelId = group.getAttribute('aria-labelledby')
      expect(labelId).toBeTruthy()
      expect(document.getElementById(labelId as string)?.textContent?.trim()).toBeTruthy()
      expect(group.querySelectorAll('[role="option"]').length).toBeGreaterThan(0)
      // Non-virtual groups keep content-based option names; the shell names the group.
      // 非虚拟分组保留基于内容的选项名称；由外壳命名分组。
      expect(group.querySelector('[role="option"]')?.getAttribute('aria-label')).toBeNull()
    }

    wrapper.unmount()
  })

  it('keeps the empty state outside the listbox', async () => {
    const wrapper = mount(YdSelect, {
      props: { options: [], ariaLabel: 'Status' },
      attachTo: document.body,
    })
    await wrapper.get('[role="combobox"]').trigger('click')
    await settle()

    const listbox = document.querySelector('[role="listbox"]')
    expect(listbox).not.toBeNull()
    expect(listbox?.querySelector('[role="option"]')).toBeNull()
    expect(listbox?.textContent?.trim()).toBe('')
    expect(document.querySelector('[role="status"]')?.textContent?.trim()).toBeTruthy()

    wrapper.unmount()
  })

  it('names the search input', async () => {
    const wrapper = mount(YdSelect, {
      props: { options: groupedOptions, searchable: true, ariaLabel: 'Status' },
      attachTo: document.body,
    })
    await wrapper.get('[role="combobox"]').trigger('click')
    await settle()

    const search = document.querySelector<HTMLInputElement>('.yd-select-search input[role="combobox"]')
    expect(search?.getAttribute('aria-label')).toBeTruthy()

    wrapper.unmount()
  })
})

describe('YdSelect form field association', () => {
  it('names the combobox trigger through the FormField label id', async () => {
    const wrapper = mount(
      {
        components: { YdFormField, YdSelect },
        data: () => ({ options: groupedOptions }),
        template: `
          <YdFormField label="Status" hint="Pick one">
            <template #default="{ id, labelId, describedby, invalid }">
              <YdSelect
                :id="id"
                :options="options"
                :invalid="invalid"
                :aria-labelledby="labelId"
                :aria-describedby="describedby"
              />
            </template>
          </YdFormField>
        `,
      },
      { attachTo: document.body },
    )

    const label = wrapper.get('label')
    const trigger = wrapper.get('[role="combobox"]')
    expect(label.attributes('id')).toBeTruthy()
    expect(label.attributes('for')).toBe(trigger.attributes('id'))
    expect(trigger.attributes('aria-labelledby')).toBe(label.attributes('id'))
    expect(trigger.attributes('aria-describedby')).toContain('-hint')
    await expectNoSeriousA11yViolations(document.body)

    wrapper.unmount()
  })
})

describe('YdSelect keyboard clear', () => {
  it('removes the last tag with Backspace and clears all with Delete', async () => {
    const wrapper = mount(YdSelect, {
      props: { options: groupedOptions, multiple: true, modelValue: ['active', 'paused'] },
      attachTo: document.body,
    })
    const trigger = wrapper.get('[role="combobox"]')

    await trigger.trigger('keydown', { key: 'Backspace' })
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([['active']])

    await trigger.trigger('keydown', { key: 'Delete' })
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([[]])

    wrapper.unmount()
  })

  it('clears a single selection with Ctrl+Backspace', async () => {
    const wrapper = mount(YdSelect, {
      props: { options: groupedOptions, modelValue: 'active' },
      attachTo: document.body,
    })

    await wrapper.get('[role="combobox"]').trigger('keydown', {
      key: 'Backspace',
      ctrlKey: true,
    })
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([null])

    wrapper.unmount()
  })
})
describe('YdSelect control size', () => {
  it('inherits the provider size and lets an explicit size win', async () => {
    const wrapper = mount(YdConfigProvider, {
      props: { size: 'xl', persist: false, withToasts: false },
      slots: {
        default: () =>
          h('div', null, [
            h(YdSelect, { options: groupedOptions, ariaLabel: 'Status' }),
            h(YdSelect, { options: groupedOptions, size: 'sm', ariaLabel: 'Small status' }),
          ]),
      },
    })
    await settle()

    const triggers = wrapper.findAll('.yd-select-trigger')
    expect(triggers[0].attributes('data-size')).toBe('xl')
    expect(triggers[1].attributes('data-size')).toBe('sm')

    wrapper.unmount()
  })

  it('keeps the default data-size output stable without a provider', () => {
    const wrapper = mount(YdSelect, { props: { options: groupedOptions, ariaLabel: 'Status' } })
    expect(wrapper.get('.yd-select-trigger').attributes('data-size')).toBeUndefined()
    wrapper.unmount()
  })
})
