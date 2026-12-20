import { describe, expect, it, vi } from 'vitest'
import {
  A2UI_LIMITS,
  A2UI_WARNING_CODES,
  collectA2uiValueWarnings,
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

  it('never resolves prototype segments through JSON pointers', () => {
    expect(resolveA2uiPath({ ok: true }, '/__proto__/toString')).toBeUndefined()
    expect(resolveA2uiPath({ ok: true }, '/constructor')).toBeUndefined()
    expect(resolveA2uiPath({ ok: true }, '/prototype')).toBeUndefined()
    expect(typeof resolveA2uiPath({ ok: true }, '/__proto__/toString')).not.toBe('function')

    const source = { safe: true }
    expect(setA2uiPath(source, '/__proto__/injected', 'yes')).toBe(source)
    expect(resolveA2uiPath(source, '/injected')).toBeUndefined()
    expect(setA2uiPath(source, '/constructor/prototype/polluted', true)).toBe(source)
  })

  it('reads only own properties through JSON pointers', () => {
    const inherited = Object.create({ injected: 'yes' }) as Record<string, unknown>
    inherited.safe = 'kept'
    expect(resolveA2uiPath(inherited, '/safe')).toBe('kept')
    expect(resolveA2uiPath(inherited, '/injected')).toBeUndefined()
    expect(resolveA2uiPath(inherited, '/toString')).toBeUndefined()
  })

  it('resolves escaped pointer segments after decoding', () => {
    const data = { 'a/b': { 'c~d': 'ok' } }
    expect(resolveA2uiPath(data, '/a~1b/c~0d')).toBe('ok')
    expect(setA2uiPath({}, '/a~1b/c~0d', 'ok')).toEqual({ 'a/b': { 'c~d': 'ok' } })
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

  it('resolves functionCall arguments recursively against the current data model', () => {
    const store = createA2uiStore()
    store.process({
      createSurface: {
        surfaceId: 'fn',
        dataModel: {
          user: { name: 'Ada' },
          tags: ['alpha', 'beta'],
        },
        components: [{ id: 'root', component: 'Column' }],
      },
    })
    const sourceArgs = {
      name: { '@path': '/user/name' },
      fixed: { literalString: 'fixed' },
      count: { literalNumber: 2 },
      enabled: { literalBoolean: true },
      nested: { user: { '@path': '/user' }, flags: [true, { literalBoolean: false }] },
      list: [{ '@path': '/user/name' }, { literalString: 'tail' }],
    }
    const payload = store.buildAction('fn', 'save', {
      functionCall: { call: 'persist', args: sourceArgs },
    })
    expect(payload).not.toBeNull()
    const functionCall = payload && 'functionCall' in payload ? payload.functionCall : undefined
    expect(functionCall).toEqual({
      call: 'persist',
      args: {
        name: 'Ada',
        fixed: 'fixed',
        count: 2,
        enabled: true,
        nested: { user: { name: 'Ada' }, flags: [true, false] },
        list: ['Ada', 'tail'],
      },
    })
    // Resolution returns a copy; the source action is never mutated.
    // 解析返回副本；源动作不会被原地修改。
    expect(sourceArgs.name).toEqual({ '@path': '/user/name' })
    expect(store.warnings).toEqual([])

    const scoped = store.buildAction(
      'fn',
      'save',
      { functionCall: { call: 'rename', args: { name: { '@path': 'name' } } } },
      '/user',
    )
    const scopedCall = scoped && 'functionCall' in scoped ? scoped.functionCall : undefined
    expect(scopedCall?.args).toEqual({ name: 'Ada' })
  })

  it('reports unknown actions and invalid functionCall payloads explicitly', () => {
    const store = createA2uiStore()
    store.process({
      createSurface: {
        surfaceId: 'bad',
        components: [{ id: 'root', component: 'Column' }],
      },
    })
    expect(
      store.buildAction('bad', 'root', {
        functionCall: { args: { name: { '@path': '/name' } } },
      }),
    ).toBeNull()
    expect(store.warnings).toContain(A2UI_WARNING_CODES.invalidFunctionCall)

    expect(store.buildAction('bad', 'root', { mystery: true })).toBeNull()
    expect(store.buildAction('bad', 'root', { event: { name: '' } })).toBeNull()
    expect(store.warnings).toContain(A2UI_WARNING_CODES.unknownAction)

    // Missing action stays valid and does not pollute the warning log.
    // 缺少动作仍是合法状态，不会污染警告日志。
    expect(store.buildAction('bad', 'root', undefined)).toBeNull()
    expect(store.warnings).toEqual([
      A2UI_WARNING_CODES.invalidFunctionCall,
      A2UI_WARNING_CODES.unknownAction,
    ])
  })

  it('degrades unsupported @call values with an observable warning', () => {
    const sink = vi.fn()
    expect(resolveA2uiValue({ '@call': { name: 'now' } }, {}, '', 0, sink)).toBeUndefined()
    expect(sink).toHaveBeenCalledWith(A2UI_WARNING_CODES.unresolvedCall)
    expect(
      collectA2uiValueWarnings({
        label: { '@call': 'now' },
        items: [{ '@path': '/items' }],
      }),
    ).toEqual([A2UI_WARNING_CODES.unresolvedCall])

    const store = createA2uiStore()
    const result = store.process({
      createSurface: {
        surfaceId: 'call',
        components: [{ id: 'root', component: 'Text', text: { '@call': 'now' } }],
      },
    })
    expect(result.warnings).toContain(A2UI_WARNING_CODES.unresolvedCall)
    expect(store.warnings).toContain(A2UI_WARNING_CODES.unresolvedCall)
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

  it('caps explicit child lists and array children at the template limit', () => {
    const store = createA2uiStore()
    const explicitList = Array.from({ length: 5_000 }, (_, index) => `item-${index}`)
    store.process({
      createSurface: {
        surfaceId: 'breadth',
        components: [
          { id: 'root', component: 'Column', children: { explicitList } },
        ],
      },
    })
    const surface = store.getSurface('breadth')!
    expect(store.childRefs(surface, { explicitList })).toHaveLength(A2UI_LIMITS.templateItems)
    expect(store.childRefs(surface, explicitList)).toHaveLength(A2UI_LIMITS.templateItems)
  })

  it('caps the number of live surfaces and reports the overflow', () => {
    const store = createA2uiStore()
    const messages = Array.from({ length: A2UI_LIMITS.surfaces + 3 }, (_, index) => ({
      createSurface: { surfaceId: `surface-${index}` },
    }))
    const result = store.process(messages)
    expect(store.surfaces).toHaveLength(A2UI_LIMITS.surfaces)
    expect(result.errors.filter((error) => error === 'too_many_a2ui_surfaces')).toHaveLength(3)
    // Updating an existing surface is still allowed at the cap.
    // 达到上限后仍允许更新已存在的 surface。
    const existing = store.surfaces[0]!
    const update = store.process({
      updateComponents: {
        surfaceId: existing.id,
        components: [{ id: 'root', component: 'Text', text: 'still allowed' }],
      },
    })
    expect(update.errors).toEqual([])
  })

  it('infers the list root when template items are declared first', () => {
    const store = createA2uiStore()
    store.process({
      createSurface: {
        surfaceId: 'template-root',
        dataModel: { items: [{ title: 'One' }] },
        components: [
          { id: 'row', component: 'Text', text: { '@path': 'title' } },
          { id: 'list', component: 'List', children: { componentId: 'row', path: '/items' } },
        ],
      },
    })
    expect(store.getSurface('template-root')!.rootId).toBe('list')
  })

  it('escapes JSON Pointer segments when writing data model keys', () => {
    const store = createA2uiStore()
    store.process({ createSurface: { surfaceId: 'pointer' } })
    store.process({
      dataModelUpdate: {
        surfaceId: 'pointer',
        contents: [
          { key: 'a/b', valueString: 'slash' },
          { key: 'a~b', valueString: 'tilde' },
        ],
      },
    })
    expect(store.getSurface('pointer')!.data).toEqual({ 'a/b': 'slash', 'a~b': 'tilde' })
    expect(store.getData('pointer', '/a~1b')).toBe('slash')
    expect(store.getData('pointer', '/a~0b')).toBe('tilde')
  })

  it('rejects prototype keys and paths without mutating the data model', () => {
    const store = createA2uiStore()
    store.process({ createSurface: { surfaceId: 'proto' } })
    const before = JSON.stringify(store.getSurface('proto')!.data)

    const update = store.process({
      updateDataModel: { surfaceId: 'proto', path: '/__proto__/injected', value: 'yes' },
    })
    expect(update.errors).toContain('a2ui_unsafe_path_segment')
    expect(update.changed).toEqual([])
    expect(store.getData('proto', '/injected')).toBeUndefined()
    expect(store.getData('proto', '/__proto__/toString')).toBeUndefined()
    expect(JSON.stringify(store.getSurface('proto')!.data)).toBe(before)

    const contents = store.process({
      dataModelUpdate: {
        surfaceId: 'proto',
        contents: [{ key: '__proto__', valueMap: { injected: 'yes' } }],
      },
    })
    expect(contents.errors).toContain('a2ui_unsafe_path_segment')
    expect(store.getData('proto', '/injected')).toBeUndefined()
    expect(JSON.stringify(store.getSurface('proto')!.data)).toBe(before)
    expect(Object.getPrototypeOf(store.getSurface('proto')!.data)).toBe(Object.prototype)
  })

  it('rejects overlong component ids instead of truncating them into a collision', () => {
    const store = createA2uiStore()
    store.process({ createSurface: { surfaceId: 'ids' } })
    const base = 'a'.repeat(A2UI_LIMITS.idLength)
    const result = store.process({
      updateComponents: {
        surfaceId: 'ids',
        components: [
          { id: `${base}x`, component: 'Text', text: 'A' },
          { id: `${base}y`, component: 'Text', text: 'B' },
        ],
      },
    })
    expect(store.getSurface('ids')!.components.size).toBe(0)
    expect(result.errors).toContain('a2ui_component_id_too_long')

    store.process({
      updateComponents: {
        surfaceId: 'ids',
        components: [{ id: base, component: 'Text', text: 'ok' }],
      },
    })
    expect(store.getSurface('ids')!.components.get(base)?.type).toBe('Text')
  })

  it('releases data and version state when a surface is deleted', () => {
    const store = createA2uiStore()
    store.process({
      createSurface: {
        surfaceId: 'gone',
        dataModel: { leaked: true },
        components: [{ id: 'root', component: 'Text', text: 'Bye' }],
      },
    })
    expect(store.getData('gone', '/leaked')).toBe(true)
    expect(store.getSurfaceVersion('gone')).toBeGreaterThan(0)

    store.process({ deleteSurface: { surfaceId: 'gone' } })
    expect(store.getSurface('gone')).toBeUndefined()
    expect(store.getData('gone', '/leaked')).toBeUndefined()
    expect(store.getSurfaceVersion('gone')).toBe(0)

    store.process({ createSurface: { surfaceId: 'gone', dataModel: { fresh: true } } })
    expect(store.getSurface('gone')!.data).toEqual({ fresh: true })
    expect(store.getData('gone', '/leaked')).toBeUndefined()
    expect(store.getData('gone', '/fresh')).toBe(true)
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

  it('bounds surface ids, theme payloads and releases versions on delete', () => {
    const store = createA2uiStore()
    const longId = 's'.repeat(A2UI_LIMITS.idLength + 1)
    const rejected = store.process({ createSurface: { surfaceId: longId } })
    expect(rejected.errors.length).toBeGreaterThan(0)
    expect(store.getSurface(longId)).toBeUndefined()

    const hugeTheme: Record<string, string> = {}
    for (let index = 0; index <= A2UI_LIMITS.objectKeys; index += 1) {
      hugeTheme[`key_${index}`] = 'value'
    }
    const bounded = store.process({
      createSurface: { surfaceId: 'safe', catalogId: 'basic', theme: hugeTheme },
    })
    expect(bounded.errors.join(' ')).toContain('a2ui_theme_too_large')
    expect(store.getSurface('safe')?.theme).toEqual({})

    store.process({ deleteSurface: { surfaceId: 'safe' } })
    expect(store.getSurface('safe')).toBeUndefined()
    expect(store.getSurfaceVersion('safe')).toBe(0)
  })
})