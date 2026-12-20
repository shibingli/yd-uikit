import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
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

const require = createRequire(import.meta.url)
const packageDir = /packages[/\\]icons$/.test(process.cwd())
  ? process.cwd()
  : resolve(process.cwd(), 'packages/icons')
const upstream = JSON.parse(
  readFileSync(require.resolve('@iconify-json/lucide/icons.json'), 'utf8'),
) as {
  prefix: string
  width?: number
  height?: number
  icons: Record<string, { body: string; [key: string]: unknown }>
}

/*
 * The root defaults replaced the attributes formerly repeated in every Lucide element.
 * 根节点默认值取代了原先在每个 Lucide 元素中重复的属性。
 */
const defaultAttributes: Record<string, string | number> = {
  fill: 'none',
  stroke: 'currentColor',
  'stroke-width': 2,
  'stroke-linecap': 'round',
  'stroke-linejoin': 'round',
}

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
    ...defaultAttributes,
    'stroke-width': options.strokeWidth ?? 2,
    ...(options.color ? { color: options.color } : {}),
    ...(options.className ? { class: options.className } : {}),
    ...(options.decorative
      ? { 'aria-hidden': 'true' }
      : options.title
        ? { role: 'img', 'aria-label': options.title }
        : { 'aria-hidden': 'true' }),
  }
  return {
    name: normalized,
    body: built.body,
    attributes,
  }
}

interface ParsedElement {
  name: string
  attributes: Record<string, string>
}

/*
 * Parses generated SVG bodies without trusting quote style so tests can compare parsed
 * attributes rather than serialized markup.
 * 解析生成的 SVG 主体且不依赖引号风格，使测试比较解析后的属性而非序列化文本。
 */
function parseElements(body: string): ParsedElement[] {
  const elements: ParsedElement[] = []
  for (const tag of body.matchAll(/<([a-z]+)([^>]*?)\/?>/g)) {
    const attributes: Record<string, string> = {}
    for (const match of tag[2].matchAll(/([\w-]+)=(?:"([^"]*)"|'([^']*)'|([^\s/>]+))/g)) {
      attributes[match[1]] = match[2] ?? match[3] ?? match[4]
    }
    elements.push({ name: tag[1], attributes })
  }
  return elements
}

/*
 * Drops default attributes and default-only group wrappers so upstream and compact bodies can
 * be compared structurally.
 * 移除默认属性与仅含默认值的分组包装，便于结构化比较上游与压缩主体。
 */
function canonicalElements(body: string): ParsedElement[] {
  return parseElements(body)
    .map(({ name, attributes }) => {
      const remaining = { ...attributes }
      for (const [key, value] of Object.entries(defaultAttributes)) {
        if (remaining[key] === String(value)) delete remaining[key]
      }
      return { name, attributes: remaining }
    })
    .filter((element) => element.name !== 'g' || Object.keys(element.attributes).length > 0)
}

const names = [...ydIconNames, ...ydIconAliases]
const optionSets: RenderYdIconOptions[] = [
  {},
  { size: 20 },
  { size: '2rem', decorative: false, title: 'Label' },
  { size: '1em', strokeWidth: 1.5, className: 'text-primary', color: 'var(--yd-accent)' },
]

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

  it('ships runtime-only collection metadata', () => {
    expect(Object.keys(ydIconCollection).sort()).toEqual([
      'aliases',
      'height',
      'icons',
      'prefix',
      'width',
    ])
    expect(ydIconCollection.prefix).toBe(upstream.prefix)
    expect(ydIconCollection.width).toBe(upstream.width)
    expect(ydIconCollection.height).toBe(upstream.height)
    expect(readFileSync(resolve(packageDir, 'THIRD-PARTY-NOTICES.md'), 'utf8')).toContain('Lucide')
  })

  it('preserves upstream geometry while dropping repeated defaults', () => {
    for (const name of ydIconNames) {
      const source = upstream.icons[name]
      expect(source, name).toBeDefined()
      expect(ydIconCollection.icons[name]?.body, name).toBeDefined()
      expect(canonicalElements(ydIconCollection.icons[name]!.body), name).toEqual(
        canonicalElements(source.body),
      )
    }
  })

  it('only removes attributes whose upstream values match the root defaults', () => {
    const allowed: Record<string, string[]> = {
      fill: ['none', 'currentColor'],
      stroke: ['currentColor'],
      'stroke-width': ['2'],
      'stroke-linecap': ['round'],
      'stroke-linejoin': ['round'],
    }
    for (const name of ydIconNames) {
      for (const element of parseElements(upstream.icons[name].body)) {
        for (const [key, value] of Object.entries(element.attributes)) {
          if (!(key in allowed)) continue
          expect(allowed[key], `${name} ${key}=${value}`).toContain(value)
        }
      }
    }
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

  it('applies Lucide defaults once on the svg root', () => {
    const icon = renderYdIcon('search')
    expect(icon?.attributes).toMatchObject(defaultAttributes)
    expect(icon?.attributes['stroke-width']).toBe(2)
    expect(icon?.body).not.toContain('fill=')
    expect(icon?.body).not.toContain('stroke')
    expect(icon?.body).toContain('<path')
    expect(icon?.body).toContain('<circle')
  })

  it('keeps numeric SVG geometry intact through browser parsing', () => {
    const host = document.createElement('div')
    host.innerHTML = `<svg>${renderYdIcon('search')?.body ?? ''}${renderYdIcon('panel-left-close')?.body ?? ''}</svg>`
    expect(host.querySelector('circle')?.getAttribute('r')).toBe('8')
    expect(host.querySelector('rect')?.getAttribute('rx')).toBe('2')
  })

  it('keeps element-level overrides and the strokeWidth option effective', () => {
    const tag = renderYdIcon('tag')
    expect(tag?.attributes.fill).toBe('none')
    expect(
      parseElements(tag?.body ?? '').some((element) => element.attributes.fill === 'currentColor'),
    ).toBe(true)
    expect(renderYdIcon('check', { strokeWidth: 1.5 })?.attributes['stroke-width']).toBe(1.5)
    expect(renderYdIcon('check')?.attributes['stroke-width']).toBe(2)
  })

  it('renders aliases with their own name and their parent body', () => {
    const alias = renderYdIcon('more-horizontal')
    const parent = renderYdIcon('ellipsis')
    expect(alias?.name).toBe('more-horizontal')
    expect(alias?.body).toBe(parent?.body)
    expect(alias?.attributes).toEqual(parent?.attributes)
  })

  it('applies rotations and flips like the Iconify reference', () => {
    const icon = ydIconCollection.icons.check
    expect(icon).toBeDefined()
    const cases: Array<Pick<NonNullable<typeof icon>, 'rotate' | 'hFlip' | 'vFlip'>> = [
      { rotate: 1 },
      { rotate: 3 },
      { rotate: -1 },
      { hFlip: true },
      { vFlip: true },
      { rotate: 2, hFlip: true, vFlip: true },
      { rotate: 1, hFlip: true },
    ]
    try {
      for (const transform of cases) {
        delete icon!.rotate
        delete icon!.hFlip
        delete icon!.vFlip
        Object.assign(icon!, transform)
        for (const options of optionSets) {
          expect(renderYdIcon('check', options), JSON.stringify(transform)).toEqual(
            referenceRender('check', options),
          )
        }
        if (transform.rotate === 1 && transform.hFlip === true) {
          expect(renderYdIcon('check')?.body).toContain('rotate(90 12 12)')
          expect(renderYdIcon('check')?.attributes.viewBox).toBe('0 0 24 24')
        }
      }
    } finally {
      delete icon!.rotate
      delete icon!.hFlip
      delete icon!.vFlip
    }
  })

  it('never turns names, titles or classes into markup', () => {
    expect(renderYdIcon('"><script>alert(1)</script>')).toBeNull()
    expect(renderYdIcon('lucide:check<script>')).toBeNull()
    const title = '"><img src=x onerror=alert(1)>'
    const className = 'x" onload="alert(1)'
    const icon = renderYdIcon('check', { title, className })
    expect(icon?.body).not.toContain('img')
    expect(icon?.body).not.toContain('onerror')
    expect(icon?.body).not.toContain('onload')
    expect(icon?.attributes['aria-label']).toBe(title)
    expect(icon?.attributes.class).toBe(className)
    for (const name of ydIconNames) {
      expect(ydIconCollection.icons[name]?.body, name).not.toMatch(
        /<script|javascript:|\son[a-z]+\s*=/i,
      )
    }
  })

  it('returns null for unknown icons', () => {
    expect(renderYdIcon('yd-not-a-real-icon')).toBeNull()
  })

  it('keeps @iconify/utils out of the runtime dependency set', () => {
    const packageJson = JSON.parse(readFileSync(resolve(packageDir, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>
      devDependencies?: Record<string, string>
    }
    expect(packageJson.dependencies?.['@iconify/utils']).toBeUndefined()
    expect(packageJson.devDependencies?.['@iconify/utils']).toBe('3.1.8')
  })

  it('has no ESM-only iconify require in the built CJS bundle', () => {
    const cjsEntry = resolve(packageDir, 'dist/cjs/index.js')
    if (!existsSync(cjsEntry)) return
    expect(readFileSync(cjsEntry, 'utf8')).not.toContain('@iconify/utils')
  })
})
