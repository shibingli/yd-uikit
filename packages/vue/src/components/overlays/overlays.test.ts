/*
 * Vue overlay keyboard, focus-return and stacked-Escape regression tests.
 * Vue 浮层键盘、焦点返回与叠放 Escape 回归测试。
 */
/* eslint-disable vue/one-component-per-file -- test harnesses are intentionally co-located */
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { defineComponent, nextTick, ref } from 'vue'
import YdDialog from './YdDialog/YdDialog.vue'
import YdPopover from './YdPopover/YdPopover.vue'

async function settle(): Promise<void> {
  await nextTick()
  await nextTick()
  await nextTick()
  await new Promise((resolve) => setTimeout(resolve, 20))
  await nextTick()
}

function mountPopover(initialOpen = false) {
  const open = ref(initialOpen)
  const wrapper = mount(
    defineComponent({
      components: { YdPopover },
      setup() {
        return { open }
      },
      template: `
        <YdPopover v-model:open="open" aria-label="Row actions">
          <template #trigger="{ attrs }">
            <button id="popover-trigger" type="button" v-bind="attrs">Actions</button>
          </template>
          <button type="button" role="menuitem">Rename</button>
          <button type="button" role="menuitem">Duplicate</button>
          <button type="button" role="menuitem">Delete</button>
        </YdPopover>
      `,
    }),
    { attachTo: document.body },
  )
  return { wrapper, open }
}

function panel(): HTMLElement {
  const element = document.querySelector<HTMLElement>('.yd-popover')
  if (!element) throw new Error('popover panel not found')
  return element
}

function menuItems(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'))
}

function press(target: EventTarget, key: string): void {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('YdPopover keyboard accessibility', () => {
  it('moves focus into the panel and roves through menu items', async () => {
    const { wrapper } = mountPopover()
    await wrapper.get('#popover-trigger').trigger('click')
    await settle()

    const items = menuItems()
    expect(items).toHaveLength(3)
    expect(document.activeElement).toBe(items[0])

    press(panel(), 'ArrowDown')
    expect(document.activeElement).toBe(items[1])
    press(panel(), 'ArrowDown')
    expect(document.activeElement).toBe(items[2])
    press(panel(), 'ArrowDown')
    expect(document.activeElement).toBe(items[0])
    press(panel(), 'ArrowUp')
    expect(document.activeElement).toBe(items[2])
    press(panel(), 'Home')
    expect(document.activeElement).toBe(items[0])
    press(panel(), 'End')
    expect(document.activeElement).toBe(items[2])

    wrapper.unmount()
  })

  it('falls back to ariaLabel and returns focus to the trigger on Escape', async () => {
    const { wrapper, open } = mountPopover()
    const trigger = wrapper.get('#popover-trigger')
    await trigger.trigger('click')
    await settle()

    expect(open.value).toBe(true)
    expect(panel().getAttribute('aria-label')).toBe('Row actions')

    press(document, 'Escape')
    await settle()

    expect(open.value).toBe(false)
    expect(document.querySelector('.yd-popover')).toBeNull()
    expect(document.activeElement).toBe(trigger.element)

    wrapper.unmount()
  })
})

describe('YdDialog focus management', () => {
  it('traps focus, closes on Escape and returns focus to the opener', async () => {
    const open = ref(false)
    const wrapper = mount(
      defineComponent({
        components: { YdDialog },
        setup() {
          return { open }
        },
        template: `
          <div>
            <button id="dialog-trigger" type="button" @click="open = true">Open</button>
            <YdDialog v-model="open" title="Settings">
              <button id="dialog-inside" type="button">Inside</button>
            </YdDialog>
          </div>
        `,
      }),
      { attachTo: document.body },
    )
    const trigger = wrapper.get<HTMLButtonElement>('#dialog-trigger')
    trigger.element.focus()
    await trigger.trigger('click')
    await settle()

    expect(open.value).toBe(true)
    expect(document.querySelector('.yd-dialog')?.contains(document.activeElement)).toBe(true)

    press(document, 'Escape')
    await settle()
    expect(open.value).toBe(false)
    expect(document.activeElement).toBe(trigger.element)

    wrapper.unmount()
  })
})

describe('stacked overlay Escape ownership', () => {
  it('closes a popover opened inside a dialog before the dialog itself', async () => {
    const dialogOpen = ref(true)
    const popoverOpen = ref(false)
    const wrapper = mount(
      defineComponent({
        components: { YdDialog, YdPopover },
        setup() {
          return { dialogOpen, popoverOpen }
        },
        template: `
          <YdDialog v-model="dialogOpen" title="Settings">
            <button id="dialog-save" type="button">Save</button>
            <YdPopover v-model:open="popoverOpen" aria-label="Nested actions">
              <template #trigger="{ attrs }">
                <button id="nested-trigger" type="button" v-bind="attrs">More</button>
              </template>
              <button type="button" role="menuitem">Rename</button>
            </YdPopover>
          </YdDialog>
        `,
      }),
      { attachTo: document.body },
    )
    await settle()

    const nestedTrigger = document.getElementById('nested-trigger') as HTMLButtonElement
    nestedTrigger.click()
    await settle()
    expect(popoverOpen.value).toBe(true)

    press(document, 'Escape')
    await settle()
    expect(popoverOpen.value).toBe(false)
    expect(dialogOpen.value).toBe(true)
    expect(document.activeElement).toBe(nestedTrigger)

    wrapper.unmount()
  })

  it('lets a dialog opened above a popover close first and keeps the popover open', async () => {
    const popoverOpen = ref(true)
    const dialogOpen = ref(true)
    const wrapper = mount(
      defineComponent({
        components: { YdPopover, YdDialog },
        setup() {
          return { popoverOpen, dialogOpen }
        },
        template: `
          <div>
            <YdPopover v-model:open="popoverOpen" aria-label="Actions">
              <template #trigger="{ attrs }">
                <button id="stack-trigger" type="button" v-bind="attrs">Actions</button>
              </template>
              <button type="button" role="menuitem">Rename</button>
            </YdPopover>
            <YdDialog v-model="dialogOpen" title="Settings">
              <button id="dialog-action" type="button">Save</button>
            </YdDialog>
          </div>
        `,
      }),
      { attachTo: document.body },
    )
    await settle()

    press(document, 'Escape')
    await settle()
    expect(dialogOpen.value).toBe(false)
    expect(popoverOpen.value).toBe(true)

    press(document, 'Escape')
    await settle()
    expect(popoverOpen.value).toBe(false)

    wrapper.unmount()
  })
})