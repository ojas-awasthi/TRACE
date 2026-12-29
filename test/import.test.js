import test from 'node:test'
import assert from 'node:assert/strict'
import { DOMParser } from '@xmldom/xmldom'
import { defaults, normalizeJournal } from '../src/utils/journal.js'
import { exportArchive, parseArchive } from '../src/utils/archive.js'
import { prepareImport, previewImport } from '../src/utils/importPreview.js'
import { createJournalSession, currentKey, legacyKey } from '../src/services/journalStorage.js'
import sample from '../src/sampleJournal.js'

globalThis.DOMParser = DOMParser

function category(id, name, parentId = null, fields = []) {
  return { id, name, parentId, fields }
}

function entry(id, category, title = id) {
  return { id, category, title, date: '2024-02-29', custom: { Level: 'Intro' } }
}

function local() {
  return normalizeJournal({
    categories: [
      category('a', 'Reading'),
      category('b', 'Books', 'a', ['Pages', 'Level']),
      category('c', 'Children', 'b'),
      category('d', 'Research', 'a'),
      category('e', 'Books'),
    ],
    entries: [entry('one', 'b', 'Local title'), entry('two', 'c'), entry('three', 'd')],
    prefs: { name: 'Local copy', view: 'cards', sort: 'title', pageSize: 100 },
  }).journal
}

function imported() {
  return normalizeJournal({
    categories: [
      category('leaf', 'New child', 'second'),
      category('first', ' reading '),
      category('second', 'BOOKS', 'first', ['Level', 'Edition']),
    ],
    entries: [entry('one', 'second', 'Incoming edit'), entry('four', 'second'), entry('five', 'leaf')],
    prefs: { name: 'Incoming copy', view: 'timeline' },
  }).journal
}

async function roundTrip(source, scope = 'journal', id = null) {
  const bytes = await exportArchive(normalizeJournal(source).journal, scope, id)
  return parseArchive(bytes, scope === 'category' ? 'docx' : 'zip', local().prefs)
}

test('merge follows the parent mapping, unions custom labels and skips even changed duplicate IDs', async () => {
  const base = local()
  const incoming = await roundTrip(imported())
  const before = JSON.stringify([base, incoming.journal])
  const report = previewImport(base, incoming)
  assert.equal(report.merge.newEntries, 2)
  assert.equal(report.merge.skipped, 1)
  assert.equal(report.merge.fields, 1)
  assert.equal(report.merge.added, 1)
  const { journal, focus, tree } = prepareImport(base, incoming, 'merge')
  assert.equal(focus, 'overview')
  assert.equal(journal.categories.length, base.categories.length + report.merge.added)
  assert.equal(journal.entries.length, base.entries.length + report.merge.newEntries)
  assert.deepEqual(tree.byId.get('b').fields, ['Pages', 'Level', 'Edition'])
  assert.equal(tree.byId.get('leaf').parentId, 'b')
  assert.equal(tree.byId.get('b').name, 'Books')
  assert.equal(journal.entries.find(row => row.id === 'four').category, 'b')
  assert.equal(journal.entries.find(row => row.id === 'five').category, 'leaf')
  assert.equal(journal.entries.find(row => row.id === 'one').title, 'Local title')
  assert.equal(Object.getPrototypeOf(journal.entries[0].custom), null)
  assert.deepEqual(journal.prefs, base.prefs)
  assert.equal(JSON.stringify([base, incoming.journal]), before)
  assert.deepEqual(prepareImport(journal, incoming, 'merge').journal, journal)
})

test('stable ID wins over an incoming move and local name and color survive a merge', async () => {
  const base = local()
  const raw = imported()
  raw.categories.push({ ...category('d', 'Renamed', 'second'), color: '#445566' })
  raw.entries.push(entry('six', 'd'))
  const result = prepareImport(base, await roundTrip(raw), 'merge')
  assert.deepEqual(result.tree.byId.get('d'), base.categories.find(node => node.id === 'd'))
  assert.equal(result.journal.entries.at(-1).category, 'd')
})

test('ambiguous sibling matches or two imported categories targeting one parent cannot be merged', async () => {
  const base = local()
  base.categories.push(category('same', ' Books ', 'a'))
  const incoming = await roundTrip(imported())
  assert.throws(() => prepareImport(base, incoming, 'merge'), /multiple/i)
  const raw = imported()
  raw.categories.push(category('b', 'Another name', 'first'))
  const doubled = await roundTrip(raw)
  assert.throws(() => prepareImport(local(), doubled, 'merge'), /Two imported/)
})

test('category DOCX replacement by path changes only direct entries and metadata', async () => {
  const base = local()
  const incoming = await roundTrip(imported(), 'category', 'second')
  const { journal, tree, focus } = prepareImport(base, incoming, 'replace')
  assert.equal(focus, 'b')
  assert.equal(tree.byId.get('b').parentId, 'a')
  assert.equal(tree.byId.get('b').name, 'BOOKS')
  assert.deepEqual(tree.byId.get('b').fields, ['Level', 'Edition'])
  assert.deepEqual(tree.byId.get('c'), base.categories[2])
  assert.equal(tree.byId.has('leaf'), false)
  assert.deepEqual(journal.entries.map(e => [e.id, e.category]), [
    ['two', 'c'], ['three', 'd'], ['one', 'b'], ['four', 'b'],
  ])
  assert.equal(journal.entries[2].title, 'Incoming edit')
  assert.deepEqual(journal.prefs, base.prefs)
})

test('DOCX replacement by stable ID keeps location, children and a noncolliding sibling name', async () => {
  const base = local()
  const raw = local()
  Object.assign(raw.categories[1], { parentId: null, name: ' RESEARCH ', color: '#112233' })
  raw.entries = []
  const incoming = await roundTrip(raw, 'category', 'b')
  const { journal, tree } = prepareImport(base, incoming, 'replace')
  assert.equal(tree.byId.get('b').name, 'Books')
  assert.equal(tree.byId.get('b').color, '#112233')
  assert.equal(tree.byId.get('b').parentId, 'a')
  assert.equal(tree.byId.get('c').parentId, 'b')
  assert.deepEqual(journal.entries.map(item => item.id), ['two', 'three'])
})

test('no category match or an entry ID owned by a child blocks direct replacement', async () => {
  const raw = imported()
  raw.entries.push(entry('two', 'second'))
  const incoming = await roundTrip(raw, 'category', 'second')
  const base = local()
  const before = JSON.stringify(base)
  assert.throws(() => prepareImport(base, incoming, 'replace'), /another local category/)
  assert.throws(() => prepareImport(defaults(), incoming, 'replace'), /No matching/)
  assert.equal(JSON.stringify(base), before)
})

test('branch and loose-document ZIPs cannot replace; branch merge focuses the mapped root', async () => {
  const base = local()
  const branch = await roundTrip(imported(), 'branch', 'second')
  const result = prepareImport(base, branch, 'merge')
  assert.equal(result.focus, 'b')
  assert.equal(result.tree.byId.get('leaf').parentId, 'b')
  assert.throws(() => prepareImport(base, branch, 'replace'), /merging only/)
  assert.throws(() => prepareImport(base, { ...branch, scope: 'merge-only' }, 'replace'), /merging only/)
  assert.throws(() => prepareImport(base, branch, ''), /Choose/)
})

test('full replacement restores normalized preferences or retains local preferences when absent', async () => {
  const base = local()
  const incoming = await roundTrip(imported())
  assert.deepEqual(prepareImport(base, incoming, 'replace').journal, incoming.journal)
  const old = { ...incoming, hasPreferences: false, legacy: true }
  assert.deepEqual(prepareImport(base, old, 'replace').journal.prefs, base.prefs)
})

test('a malformed final candidate cannot be applied even after a valid preview', async () => {
  const incoming = await roundTrip(imported())
  const base = local()
  const original = JSON.stringify(base)
  previewImport(base, incoming)
  incoming.journal.entries.find(item => item.id === 'four').date = '2025-02-29'
  assert.throws(() => prepareImport(base, incoming, 'replace'), /date/)
  assert.throws(() => prepareImport(base, incoming, 'merge'), /date/)
  assert.equal(JSON.stringify(base), original)
})

test('loading and previewing a ZIP leave saved data unchanged; applying writes once then survives reload', async () => {
  const raw = JSON.stringify(local(), null, 2)
  const storage = new Map([[currentKey, raw], [legacyKey, 'legacy']])
  const writes = []
  const access = () => ({
    getItem: key => storage.get(key) ?? null,
    setItem(key, bytes) {
      writes.push(key)
      storage.set(key, bytes)
    },
  })
  const tab = createJournalSession({ access, locks: null })
  const incoming = await roundTrip(normalizeJournal(sample).journal)
  const base = tab.getSnapshot().journal
  previewImport(base, incoming)
  assert.equal(storage.get(currentKey), raw)
  assert.deepEqual(writes, [])
  const result = prepareImport(base, incoming, 'replace')
  await tab.save(result.journal)
  assert.deepEqual(createJournalSession({ access }).getSnapshot().journal, result.journal)
  assert.deepEqual(writes, [currentKey])
  assert.equal(storage.get(legacyKey), 'legacy')
})
