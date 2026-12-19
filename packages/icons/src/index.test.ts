import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { getIconData, iconToSVG } from '@iconify/utils'
import { describe, expect, it } from 'vitest'
import {
  getYdIcon,
  hasYdIcon,
  normalizeYdIconName,
  renderYdIcon,
  searchYdIcons,
  ydIconAliases,
  ydIconCollection,
  ydIconNames,
  type RenderYdIconOptions,
} from './index'

type IconifyCollection = Parameters<typeof getIconData>[0]

/*
 * Reference implementation kept in tests only; production code no longer depends on
 * @iconify/utils at runtime.
 * 仅用于测试的参考实现；生产代码运行时不再依赖 @iconify/utils。
 */
function referenceRender(name: string, options: RenderYdIconOptions = {}) {
  const normalized = normalizeYdIconName(name)
  if (!hasYdIcon(normalized)) return null
  const icon = getIconData(ydIconCollection as unknown as IconifyCollection, normalized)
  if (!icon) return null
  const size = typeof options.size === 'number' ? `${options.size}px` : (options.size ?? '1em')
  const built = iconToSVG(icon, { height: size, width: size })
  const attributes: Record<string, string | number | undefined> = {
    ...built.attributes,
    xmlns: 'http://www.w3.org/2000/svg',
    focusable: 'false',
    ...(options.color ? { color: options.color } : {}),
    ...(options.className ? { class: options.className } : {}),
    ...(options.decorative
      ? { 'aria-hidden': 'true' }
      : options.title
        ? { role: 'img', 'aria-label': options.title }
        : { 'aria-hidden': 'true' }),
  }
  let body = built.body
  if (options.strokeWidth !== undefined) {
    body = body.replaceAll('stroke-width="2"', `stroke-width="${options.strokeWidth}"`)
  }
  return {
    name: normalized,
    body,
    attributes,
  }
}

const names = [...ydIconNames, ...ydIconAliases]
const optionSets: RenderYdIconOptions[] = [
  {},
  { size: 20 },
  { size: '2rem', decorative: false, title: 'Label' },
  { size: '1em', strokeWidth: 1.5, className: 'text-primary', color: 'var(--yd-accent)' },
]

const packageDir = /packages[/\\]icons$/.test(process.cwd())
  ? process.cwd()
  : resolve(process.cwd(), 'packages/icons')

describe('offline icon core', () => {
  it('resolves canonical and prefixed names', () => {
    expect(hasYdIcon('search')).toBe(true)
    expect(hasYdIcon('lucide:search')).toBe(true)
    expect(normalizeYdIconName('lucide:chevron-down')).toBe('chevron-down')
    expect(getYdIcon('missing-icon')).toBeNull()
  })

  it('resolves legacy aliases without a network call', () => {
    expect(hasYdIcon('alert-triangle')).toBe(true)
    expect(getYdIcon('alert-triangle')).not.toBeNull()
  })

  it('renders an accessible SVG without external references', () => {
    const icon = renderYdIcon('lucide:check', { size: 20, title: 'Done' })
    expect(icon?.attributes.width).toBe('20px')
    expect(icon?.attributes['aria-label']).toBe('Done')
    expect(icon?.body).not.toMatch(/https?:\/\//)
  })

  it('contains a deterministic, non-trivial subset', () => {
    expect(ydIconNames.length).toBeGreaterThan(100)
    expect(searchYdIcons('chart').length).toBeGreaterThan(2)
  })

  it('resolves exactly like the Iconify reference for every icon and alias', () => {
    for (const name of names) {
      const normalized = normalizeYdIconName(name)
      expect(getYdIcon(name), name).toEqual(
        getIconData(ydIconCollection as unknown as IconifyCollection, normalized),
      )
    }
  })

  it('renders byte-identical output for every icon, alias and option set', () => {
    for (const name of names) {
      for (const options of optionSets) {
        expect(renderYdIcon(name, options), `${name} ${JSON.stringify(options)}`).toEqual(
          referenceRender(name, options),
        )
      }
    }
  })

  it('returns null for unknown icons', () => {
    expect(renderYdIcon('yd-not-a-real-icon')).toBeNull()
  })

  it('keeps @iconify/utils out of the runtime dependency set', () => {
    const packageJson = JSON.parse(
      readFileSync(resolve(packageDir, 'package.json'), 'utf8'),
    ) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> }
    expect(packageJson.dependencies?.['@iconify/utils']).toBeUndefined()
    expect(packageJson.devDependencies?.['@iconify/utils']).toBe('3.1.8')
  })

  it('has no ESM-only iconify require in the built CJS bundle', () => {
    const cjsEntry = resolve(packageDir, 'dist/cjs/index.js')
    if (!existsSync(cjsEntry)) return
    expect(readFileSync(cjsEntry, 'utf8')).not.toContain('@iconify/utils')
  })
})