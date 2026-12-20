import assert from 'node:assert/strict'
import test from 'node:test'
import {
  extractIconLiterals,
  findDuplicateManifestEntries,
  verifyIconUsage,
} from './verify-icons.mjs'

/*
 * Icon gate fixtures: literal extraction must follow icon contexts, ignore comparison values
 * and dynamic expressions, and duplicate manifest entries must fail.
 * 图标门禁夹具：字面量提取需限定图标语境外形、忽略比较取值与动态表达式，
 * 且重复清单条目必须失败。
 */
test('reports duplicate manifest entries', () => {
  assert.deepEqual(findDuplicateManifestEntries(['mail', 'check', 'mail', 'refresh-cw']), ['mail'])
  assert.deepEqual(findDuplicateManifestEntries(['mail', 'check']), [])
})

test('extracts literal icon names from React and Vue syntax', () => {
  const source = `
    <YdIcon name="arrow-up" size={12} />
    <YdIcon name={direction === 'asc' ? 'arrow-up' : 'arrow-down'} />
    <YdIcon name={item.icon} />
    <YdIcon :name="severity === 'error' ? 'circle-x' : 'triangle-exclamation-point'" />
    <YdButton icon="trash" />
    const actions = [{ icon: 'refresh-cw' }]
  `
  assert.deepEqual([...extractIconLiterals(source)].sort(), [
    'arrow-down',
    'arrow-up',
    'circle-x',
    'refresh-cw',
    'trash',
    'triangle-exclamation-point',
  ])
})

test('extracts A2UI icon map values', () => {
  const source = `
    export const A2UI_ICON_MAP: Record<string, string> = {
      add: 'plus',
      close: 'x',
    }
  `
  assert.deepEqual([...extractIconLiterals(source)].sort(), ['plus', 'x'])
})

test('fails missing literals and keeps dynamic names out of the gate', () => {
  const failures = verifyIconUsage({
    icons: new Set(['check']),
    aliases: new Map(),
    manifest: ['check'],
    sources: [
      { path: 'fixture.tsx', content: '<YdIcon name="missing-icon" /><YdIcon name={item.icon} />' },
    ],
  })
  assert.deepEqual(failures, ['fixture.tsx: icon "missing-icon" is not in the generated subset'])
})
