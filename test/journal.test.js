import test from 'node:test'
import assert from 'node:assert/strict'
import { defaults, normalizeJournal } from '../src/utils/journal.js'
import { categoryCounts, pathLabel, subtreeIds } from '../src/utils/categories.js'
import sample from '../src/sampleJournal.js'

const legacy = {
  version: 1,
  categories: [{ id: 'reading', name: 'Reading' }],
  entries: [{ id: 'book', category: 'reading', title: 'History', date: '2024-02-29' }],
}

test('V1 flat categories and minimal entries receive V5 defaults without mutating input', () => {
  const original = structuredClone(legacy)
  const { journal, tree } = normalizeJournal(legacy)
  assert.deepEqual(legacy, original)
  assert.equal(journal.version, 3)
  assert.deepEqual(journal.categories, [
    { id: 'reading', parentId: null, name: 'Reading', fields: [], icon: '◇', color: '#829581' },
  ])
  assert.deepEqual(journal.prefs, defaults().prefs)
  assert.deepEqual(journal.entries[0], {
    ...legacy.entries[0],
    status: 'Consumed', duration: 0, rating: 0, favorite: false,
    url: '', creator: '', notes: '', takeaways: '', tags: [],
    created: '2024-02-29T00:00:00.000Z', updated: '2024-02-29T00:00:00.000Z',
    custom: Object.create(null),
  })
  assert.equal(categoryCounts(tree, journal.entries).branch.get('reading'), 1)
})

test('V3 keeps custom values, timestamps, fields and preferences through a JSON round trip', () => {
  const raw = defaults()
  assert.equal(raw.categories.length, 14)
  raw.categories[0].fields = ['Level', '', 'Level']
  raw.entries.push({
    id: 'course', category: 'category-1', title: 'Drawing', date: '2025-01-01',
    status: 'Saved for later', favorite: true, duration: '23.5', rating: '5',
    creator: 'Studio', notes: 'Sketch', takeaways: 'Practice', url: 'https://example.org',
    tags: ['art', 'art', '  ', 'design'], updated: '2025-01-02T12:00:00Z',
    custom: { Level: 'Beginner', ['__proto__']: 'plain text' },
  })
  raw.prefs = {
    name: 'Study', theme: 'dark', density: 'compact', view: 'timeline',
    sort: 'rating', pageSize: '100', accent: '#AbCdEf',
  }
  const { journal } = normalizeJournal(raw)
  const [entry] = journal.entries
  assert.deepEqual(journal.categories[0].fields, ['Level'])
  assert.deepEqual(journal.prefs, { ...raw.prefs, pageSize: 100 })
  assert.equal(entry.duration, 23.5)
  assert.equal(entry.rating, 5)
  assert.deepEqual(entry.tags, ['art', 'design'])
  assert.equal(Object.getPrototypeOf(entry.custom), null)
  assert.equal(entry.custom.__proto__, 'plain text')
  assert.deepEqual(normalizeJournal(JSON.parse(JSON.stringify(journal))).journal, journal)
})

test('invalid optional settings fall back to safe display values', () => {
  const raw = defaults()
  raw.prefs = { theme: 'blue', accent: 'red', pageSize: 13, sort: 'random', name: ' ' }
  assert.deepEqual(normalizeJournal(raw).journal.prefs, defaults().prefs)
})

test('children before parents preserve sibling order, paths, depth and branch totals', () => {
  const raw = {
    version: 3,
    categories: [
      { id: 'leaf', name: 'Leaf', parentId: 'child' },
      { id: 'first', name: 'First', parentId: 'root' },
      { id: 'root', name: 'Root', parentId: '' },
      { id: 'other', name: 'Other' },
      { id: 'child', name: 'Child', parentId: 'root' },
    ],
    entries: ['root', 'child', 'leaf', 'leaf', 'other'].map((category, i) => ({
      ...legacy.entries[0], id: String(i), category,
    })),
  }
  const { journal, tree } = normalizeJournal(raw)
  assert.deepEqual(tree.ordered.map(cat => cat.id), ['root', 'first', 'child', 'leaf', 'other'])
  assert.equal(tree.siblingRank.get('child'), 1)
  assert.equal(tree.depth.get('leaf'), 2)
  assert.equal(pathLabel(tree, 'leaf'), 'Root / Child / Leaf')
  assert.deepEqual(subtreeIds(tree, 'child'), new Set(['child', 'leaf']))
  assert.deepEqual(subtreeIds(tree, 'missing'), new Set())
  const { direct, branch } = categoryCounts(tree, journal.entries)
  assert.deepEqual([...direct.values()], [1, 0, 1, 2, 1])
  assert.deepEqual([...branch.values()], [4, 0, 3, 2, 1])
})

test('preview matches V5 direct and inclusive counts, including empty categories', () => {
  const { tree, journal } = normalizeJournal(sample)
  const { direct, branch } = categoryCounts(tree, journal.entries)
  assert.equal(tree.children.get(null).length, 14)
  assert.equal(direct.get('category-2'), 1)
  assert.equal(branch.get('category-2'), 5)
  assert.equal(branch.get('web'), 3)
  assert.equal(branch.get('category-1'), 0)
  for (const { id } of journal.categories) {
    const ids = subtreeIds(tree, id)
    assert.equal(branch.get(id), journal.entries.filter(entry => ids.has(entry.category)).length)
  }
})

const root = { id: 'root', name: 'Root' }
for (const [reason, categories] of [
  ['missing categories', undefined],
  ['empty categories', []],
  ['missing ID', [{ name: 'Root' }]],
  ['duplicate ID', [root, root]],
  ['reserved ID', [{ ...root, id: 'queue' }]],
  ['control character', [{ ...root, id: 'abc\n' }]],
  ['long ID', [{ ...root, id: 'a'.repeat(121) }]],
  ['empty name', [{ ...root, name: ' ' }]],
  ['invalid fields', [{ ...root, fields: [1] }]],
  ['orphan', [{ ...root, parentId: 'missing' }]],
  ['self reference', [{ ...root, parentId: 'root' }]],
  ['disconnected cycle', [root, { id: 'a', name: 'A', parentId: 'b' }, { id: 'b', name: 'B', parentId: 'a' }]],
]) {
  test('rejects ' + reason, () => {
    assert.throws(() => normalizeJournal({ categories, entries: [] }), /category|categories|fields|journal/i)
  })
}

test('rejects invalid journal containers and repeated entry IDs', () => {
  for (const raw of [null, {}, { categories: [root], entries: {} }]) {
    assert.throws(() => normalizeJournal(raw), /journal data/)
  }
  assert.throws(() => normalizeJournal({ ...legacy, entries: [...legacy.entries, ...legacy.entries] }), /Duplicate entry ID/)
})

for (const [field, value] of [
  ['id', ''], ['category', 'missing'], ['title', ' '], ['date', '2023-02-29'],
  ['date', '2024-2-01'], ['rating', 6], ['rating', 1.5], ['duration', -1],
  ['duration', 100001], ['duration', 'abc'], ['status', 'Finished'], ['favorite', 1],
  ['tags', [true]], ['custom', []], ['custom', { ' ': 'value' }], ['custom', { Level: 3 }],
  ['creator', 1], ['notes', {}],
]) {
  test('rejects invalid ' + field + ' ' + JSON.stringify(value), () => {
    const entry = { ...legacy.entries[0], [field]: value }
    assert.throws(() => normalizeJournal({ ...legacy, entries: [entry] }), /Invalid|Missing|Empty/)
  })
}
