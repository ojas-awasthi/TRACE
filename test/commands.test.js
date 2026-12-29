import test from 'node:test'
import assert from 'node:assert/strict'
import { commandsFor, findCommands, shortcut } from '../src/utils/commands.js'
import { buildHierarchy } from '../src/utils/categories.js'
import { rawDecoder } from '../src/utils/zip.js'

const tree = buildHierarchy([
  { id: 'course', name: 'Courses', parentId: null },
  { id: 'branch', name: 'Keyboard', parentId: 'course' },
  { id: 'other', name: 'Other', parentId: null },
])

test('global commands and category paths stay ordered and contextual actions follow their scope', () => {
  const base = commandsFor(tree, 'overview', 0, false)
  assert.equal(base.length, 13 + tree.ordered.length)
  assert.deepEqual(base.slice(-3).map(item => item.id), ['category:course', 'category:branch', 'category:other'])
  assert.equal(findCommands(base, ' keyboard   COURSE ')[0].label, 'Open Courses / Keyboard')
  assert.equal(findCommands(base, 'batch').length, 0)
  assert.equal(findCommands(base, 'export current').length, 0)
  const scoped = commandsFor(tree, 'branch', 12, true)
  assert.deepEqual(scoped.slice(13, 17).map(item => item.id), ['docx', 'child', 'branch', 'batch'])
  assert.equal(findCommands(scoped, 'focus')[0].label, 'Exit focus mode')
  assert.equal(findCommands(scoped, 'archive subtree')[0].id, 'branch')
  assert.equal(findCommands(scoped, 'category missing').length, 0)
})

test('V5 ranking prefers exact, prefix, substring and then keyword matches, retaining ties', () => {
  const labels = ['Other', 'Open books', 'Books online', 'Books', 'More books']
  const items = labels.map(label => ({ label, keywords: 'books' }))
  assert.deepEqual(findCommands(items, 'BOOKS').map(item => item.label),
    ['Books', 'Books online', 'Open books', 'More books', 'Other'])
  assert.equal(findCommands(items, '  '), items)
})

test('shortcuts guard typing, composition, key repeat, transfers and other dialogs', () => {
  const key = (key, flags = {}, context = {}) => shortcut({ key, ...flags }, context)
  assert.equal(key('N'), 'log')
  assert.equal(key('/'), 'search')
  assert.equal(key('f'), 'focus')
  for (const target of [{ tagName: 'INPUT' }, { tagName: 'TEXTAREA' }, { tagName: 'SELECT' }, { isContentEditable: true }]) {
    for (const letter of ['n', 'F', '/']) assert.equal(key(letter, { target }), undefined)
  }
  for (const flag of ['defaultPrevented', 'altKey', 'metaKey', 'ctrlKey', 'repeat', 'isComposing']) {
    assert.equal(key('n', { [flag]: true }), undefined)
  }
  for (const chord of [{ ctrlKey: true }, { metaKey: true }]) {
    assert.equal(key('K', chord), 'commands')
    assert.equal(key('K', chord, { dialog: 'commands' }), 'dismiss')
    for (const dialog of ['entry', 'modal', 'archive']) {
      assert.equal(key('K', chord, { dialog }), 'ignore')
      assert.equal(key('f', {}, { dialog }), undefined)
    }
  }
})

test('Escape yields to a native dialog, then exits focus, then clears selection even in a field', () => {
  const escape = context => shortcut({ key: 'Escape', target: { tagName: 'INPUT' } }, context)
  assert.equal(escape({ dialog: 'entry', focusMode: true, selected: 1 }), undefined)
  assert.equal(escape({ focusMode: true, selected: 1 }), 'focus')
  assert.equal(escape({ focusMode: false, selected: 1 }), 'clear')
  assert.equal(escape({}), undefined)
})

test('ZIP capability probe checks raw format even if the constructor exists', () => {
  const original = globalThis.DecompressionStream
  try {
    globalThis.DecompressionStream = class {
      constructor(format) {
        if (format === 'deflate-raw') throw new TypeError('Unsupported')
      }
    }
    assert.equal(rawDecoder(), null)
    globalThis.DecompressionStream = undefined
    assert.equal(rawDecoder(), null)
  } finally {
    globalThis.DecompressionStream = original
  }
})
