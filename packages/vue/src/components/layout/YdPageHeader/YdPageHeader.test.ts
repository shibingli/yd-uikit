/*
 * Regression tests for YdPageHeader back navigation semantics.
 * YdPageHeader 返回导航语义回归测试。
 */
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import YdPageHeader from './YdPageHeader.vue'

describe('YdPageHeader back navigation', () => {
  it('renders a real anchor when backHref is provided', async () => {
    const wrapper = mount(YdPageHeader, {
      props: { showBack: true, backHref: '/projects' },
    })

    const link = wrapper.find('a.yd-page-btn')
    expect(link.exists()).toBe(true)
    expect(link.attributes('href')).toBe('/projects')
    expect(link.attributes('aria-label')).toBeTruthy()

    const preventNavigation = (event: Event): void => event.preventDefault()
    link.element.addEventListener('click', preventNavigation)
    await link.trigger('click')
    link.element.removeEventListener('click', preventNavigation)
    expect(wrapper.emitted('back')).toHaveLength(1)
  })

  it('keeps the button fallback when no backHref is provided', () => {
    const wrapper = mount(YdPageHeader, { props: { showBack: true } })

    expect(wrapper.find('a.yd-page-btn').exists()).toBe(false)
    expect(wrapper.find('button.yd-page-btn').exists()).toBe(true)
  })
})