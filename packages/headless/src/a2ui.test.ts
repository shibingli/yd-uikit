import { describe, expect, it } from 'vitest'
import {
  A2UI_LIMITS,
  createA2uiStore,
  joinA2uiPath,
  mapA2uiIcon,
  resolveA2uiPath,
  resolveA2uiValue,
  setA2uiPath,
} from './a2ui'

describe('A2UI paths', () => {
  it('resolves absolute and scoped JSON pointers', () => {
    const data = { user: { name: 'Ada' }, items: [{ title: 'One' }, { title: 'Two' }] }
    expect(resolveA2uiPath(data, '/user/name')).toBe('Ada')
    expect(resolveA2uiPath(data, 'title', '/items/1')).toBe('Two')
    expect(joinA2uiPath('/items/0', 'title')).toBe('/items/0/title')
  })

  it('resolves literals, v0.8 wrappers and bindings', () => {
    expect(resolveA2uiValue('hello', {})).toBe('hello')
    expect(resolveA2uiValue({ literalString: 'hi' }, {})).toBe('hi')
    expect(resolveA2uiValue({ '@path': '/name' }, { name: 'Ada' })).toBe('Ada')
  })

  it('sets values immutably', () => {
    const source = { items: [{ title: 'One' }] }
    const next = setA2uiPath(source, '/items/0/title', 'Changed') as typeof source
    expect(next.items[0].title).toBe('Changed')
    expect(source.items[0].title).toBe('One')
  })
})

describe('A2UI store', () => {
  it('processes v1.0 create, component and data messages', () => {
    const store = createA2uiStore()
    const result = store.process([
      { version: '1.0', createSurface: { surfaceId: 'main', catalogId: 'basic' } },
      {
        version: '1.0',
        updateComponents: {
          surfaceId: 'main',
          components: [
            { id: 'root', component: 'Column', children: ['title', 'name'] },
            { id: 'title', component: 'Text', text: 'Hello' },
            { id: 'name', component: 'Text', text: { '@path': '/user/name' } },
          ],
        },
      },
      {
        version: '1.0',
        updateDataModel: { surfaceId: 'main', path: '/', value: { user: { name: 'Ada' } } },
      },
    ])
    expect(result.errors).toEqual([])
    const surface = store.getSurface('main')!
    expect(surface.rootId).toBe('root')
    expect(surface.components.get('title')?.type).toBe('Text')
    expect(store.getData('main', '/user/name')).toBe('Ada')
    expect(store.childRefs(surface, ['title', 'name']).map((ref) => ref.id)).toEqual([
      'title',
      'name',
    ])
  })

  it('normalizes v0.8 component envelopes and data contents', () => {
    const store = createA2uiStore()
    store.process([
      { beginRendering: { surfaceId: 'old', root: 'root' } },
      {
        surfaceUpdate: {
          surfaceId: 'old',
          components: [
            { id: 'root', component: { Column: { children: { explicitList: ['t'] } } } },
            { id: 't', component: { Text: { text: { literalString: 'Hi' } } } },
          ],
        },
      },
      {
        dataModelUpdate: {
          surfaceId: 'old',
          contents: [{ key: 'name', valueString: 'Ada' }],
        },
      },
    ])
    const surface = store.getSurface('old')!
    expect(surface.components.get('root')?.type).toBe('Column')
    expect(surface.components.get('root')?.props.children).toEqual({ explicitList: ['t'] })
    expect(surface.data).toEqual({ name: 'Ada' })
  })

  it('expands template child lists with scoped keys', () => {
    const store = createA2uiStore()
    store.process([
      { createSurface: { surfaceId: 'list', catalogId: 'basic', dataModel: { items: [1, 2, 3] } } },
      {
        updateComponents: {
          surfaceId: 'list',
          components: [
            { id: 'root', component: 'List', children: { componentId: 'row', path: '/items' } },
            { id: 'row', component: 'Text', text: { '@path': 'title' } },
          ],
        },
      },
    ])
    const surface = store.getSurface('list')!
    const refs = store.childRefs(surface, { componentId: 'row', path: '/items' })
    expect(refs).toHaveLength(3)
    expect(refs[0].scope).toBe('/items/0')
    expect(refs[2].key).toBe('row#/items/2')
  })

  it('builds protocol-correct action payloads with resolved context', () => {
    const store = createA2uiStore()
    store.process({
      createSurface: {
        surfaceId: 'form',
        dataModel: { email: 'ada@example.com' },
        components: [
          { id: 'root', component: 'Column', children: ['send'] },
          {
            id: 'send',
            component: 'Button',
            child: 'label',
            action: {
              event: {
                name: 'submit',
                context: { email: { '@path': '/email' } },
              },
            },
          },
        ],
      },
    })
    const payload = store.buildAction('form', 'send', {
      event: { name: 'submit', context: { email: { '@path': '/email' } } },
    })
    expect(payload?.action.name).toBe('submit')
    expect(payload?.action.sourceComponentId).toBe('send')
    expect(payload?.action.context.email).toBe('ada@example.com')
    expect(payload?.action.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  })

  it('rejects unsupported messages without throwing', () => {
    const store = createA2uiStore()
    const result = store.process({ nonsense: true })
    expect(result.errors.length).toBeGreaterThan(0)
    expect(store.surfaces).toHaveLength(0)
  })

  it('maps material icon names to local icons', () => {
    expect(mapA2uiIcon('warning')).toBe('triangle-exclamation-point')
    expect(mapA2uiIcon('unknownName')).toBe('unknownName')
  })

  it('caps component counts and data payload sizes', () => {
    const store = createA2uiStore()
    store.process({ createSurface: { surfaceId: 'limited' } })
    const components = Array.from({ length: A2UI_LIMITS.components + 5 }, (_, index) => ({
      id: `node-${index}`,
      component: 'Text',
      text: 'x',
    }))
    const result = store.process({
      updateComponents: { surfaceId: 'limited', components },
    })
    expect(result.errors).toContain('too_many_a2ui_components')
    expect(store.getSurface('limited')!.components.size).toBe(A2UI_LIMITS.components)

    const oversized = 'x'.repeat(A2UI_LIMITS.stringLength + 1)
    const dataResult = store.process({
      updateDataModel: { surfaceId: 'limited', path: '/oversized', value: oversized },
    })
    expect(dataResult.errors).toContain('a2ui_data_too_large')
    expect(store.getData('limited', '/oversized')).toBeUndefined()
  })

  it('bounds deep paths, values and template expansion', () => {
    const store = createA2uiStore()
    store.process({
      createSurface: {
        surfaceId: 'deep',
        dataModel: { items: Array.from({ length: A2UI_LIMITS.templateItems + 10 }, () => ({})) },
        components: [{ id: 'root', component: 'List', children: [{ componentId: 'row', path: '/items' }] }],
      },
    })
    const surface = store.getSurface('deep')!
    expect(store.childRefs(surface, { componentId: 'row', path: '/items' })).toHaveLength(
      A2UI_LIMITS.templateItems,
    )
    expect(resolveA2uiPath({ ok: true }, '/a'.repeat(A2UI_LIMITS.pathSegments + 1))).toBeUndefined()

    let deep: unknown = 'leaf'
    for (let index = 0; index < A2UI_LIMITS.valueDepth + 5; index += 1) {
      deep = { nested: deep }
    }
    expect(JSON.stringify(resolveA2uiValue(deep, {}))).not.toContain('leaf')
  })

  it('tracks surface versions independently', () => {
    const store = createA2uiStore()
    store.process({
      createSurface: {
        surfaceId: 'a',
        rootId: 'root',
        components: [{ id: 'root', component: { Text: { text: 'A' } } }],
      },
    })
    store.process({
      createSurface: {
        surfaceId: 'b',
        rootId: 'root',
        components: [{ id: 'root', component: { Text: { text: 'B' } } }],
      },
    })
    const versionA = store.getSurfaceVersion('a')
    const versionB = store.getSurfaceVersion('b')
    store.process({ updateDataModel: { surfaceId: 'b', path: '/x', value: 1 } })
    expect(store.getSurfaceVersion('a')).toBe(versionA)
    expect(store.getSurfaceVersion('b')).toBeGreaterThan(versionB)
    expect(store.version).toBeGreaterThan(0)
  })
})