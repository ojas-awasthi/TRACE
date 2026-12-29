import test from 'node:test'
import assert from 'node:assert/strict'
import { DOMParser } from '@xmldom/xmldom'
import { defaults, normalizeJournal, statuses } from '../src/utils/journal.js'
import { exportArchive, parseArchive } from '../src/utils/archive.js'
import { createJournalSession, currentKey } from '../src/services/journalStorage.js'
import { accentColors } from '../src/utils/appearance.js'
import {
  entryDraft, customDraft, saveEntry, toggleFavorite, batchUpdate, removeEntries,
  saveCategory, swapSiblings, removeBranch,
} from '../src/utils/edits.js'

globalThis.DOMParser = DOMParser
const day = '2024-02-29'
const now = day + 'T10:00:00.000Z'
const later = day + 'T11:00:00.000Z'

function fixture() {
  return normalizeJournal({
    categories: [
      { id: 'a', name: 'Paper', fields: ['Chapter', '__proto__'] },
      { id: 'sub', name: 'Poems', parentId: 'a' },
      { id: 'b', name: 'Screen', fields: ['Length'] },
    ],
    entries: [
      { id: 'first', title: 'One', category: 'sub', date: day, custom: { Old: 'keep' } },
      { id: 'second', title: 'Two', category: 'a', date: day, tags: ['A'] },
      { id: 'third', title: 'Three', category: 'b', date: day },
    ],
  })
}

test('entry drafts retain removed fields, arbitrary names, IDs and creation dates', () => {
  const { journal, tree } = fixture()
  const original = journal.entries[0]
  const draft = entryDraft(tree.byId.get('a'), day, original)
  draft.custom.__proto__ = 'literal'
  draft.custom.Chapter = 'One'
  draft.category = 'b'
  draft.custom = customDraft(tree.byId.get('b'), draft.custom)
  draft.tags = '  A\nB\nA\n'
  const [edited] = saveEntry(journal, draft, original, now).entries
  assert.deepEqual({ ...edited.custom }, { Old: 'keep', Chapter: 'One', Length: '', ['__proto__']: 'literal' })
  assert.deepEqual(edited.tags, ['A', 'B'])
  assert.equal(edited.created, original.created)
  assert.equal(edited.id, original.id)
  assert.equal(edited.updated, now)
  assert.equal(original.category, 'sub')
})

test('reject invalid input before replacing any journal data and allow existing long titles', () => {
  const { journal } = fixture()
  const draft = { ...entryDraft(journal.categories[0], day), title: 'Trial' }
  for (const change of [
    { title: ' ' }, { title: 'A'.repeat(401) }, { category: 'missing' }, { date: '2025-02-29' },
    { url: 'javascript:void(0)' }, { url: '/relative' }, { status: 'Gone' }, { duration: -1 },
    { duration: Infinity }, { duration: 100001 }, { rating: 1.4 }, { rating: 6 },
    { notes: 'a\u0001' }, { tags: Array.from({ length: 51 }, (_, i) => String(i)).join('\n') },
  ]) assert.throws(() => saveEntry(journal, { ...draft, ...change }))
  const old = { ...journal.entries[0], title: 'A'.repeat(410) }
  const edited = saveEntry(journal, entryDraft(journal.categories[1], day, old), old)
  assert.equal(edited.entries[0].title, old.title)
})

test('move and reorder branches with interleaved siblings, reject cycles and guard the final root', () => {
  const { journal, tree } = fixture()
  const [a, sub, b] = journal.categories
  const draft = { ...a, fields: 'Chapter\nChapter' }
  for (const change of [{ parentId: sub.id }, { parentId: a.id }, { name: ' SCREEN ' },
    { fields: 'a'.repeat(81) }, { name: ' ' }, { name: 'X'.repeat(101) }]) {
    assert.throws(() => saveCategory(journal, tree, { ...draft, ...change }, a))
  }
  assert.deepEqual(swapSiblings(journal, tree, a.id, 1).categories, [b, sub, a])
  assert.equal(swapSiblings(journal, tree, a.id, -1), journal)
  const moved = saveCategory(journal, tree, { ...draft, parentId: 'b' }, a)
  const result = normalizeJournal(moved.journal)
  assert.throws(() => removeBranch(result.journal, result.tree, 'b'))
  const pruned = removeBranch(result.journal, result.tree, 'a')
  assert.deepEqual(pruned.categories, [b])
  assert.deepEqual(pruned.entries, [journal.entries[2]])
})

test('batch validation is atomic even if the last entry is full', () => {
  const { journal } = fixture()
  const ids = new Set(['first', 'second'])
  const tags = Array.from({ length: 50 }, (_, i) => String(i))
  journal.entries[1].tags = tags
  const before = JSON.stringify(journal)
  for (const change of [{ tags: '' }, { tags: 'extra', favorite: 'yes' }, { category: 'missing', tags: '' }]) {
    assert.throws(() => batchUpdate(journal, ids, change))
  }
  assert.equal(JSON.stringify(journal), before)
  const updated = batchUpdate(journal, ids, { tags: '2\n2', status: statuses[1], favorite: 'yes', category: 'b' }, later)
  assert.deepEqual(updated.entries[1].tags, tags)
  assert.equal(updated.entries[0].custom.Old, 'keep')
  assert.equal(updated.entries[0].category, 'b')
  assert.equal(updated.entries[0].status, statuses[1])
  assert.equal(updated.entries[0].favorite, true)
  assert.equal(updated.entries[0].updated, later)
  assert.equal(updated.entries[2], journal.entries[2])
  assert.deepEqual(removeEntries(updated, ids).entries, [journal.entries[2]])
})

test('accent contrast switches ink, outline and button foreground on light and dark surfaces', () => {
  const white = accentColors('#ffffff', 'light')
  assert.equal(white['--accent-ink'], 'var(--text)')
  assert.equal(white['--focus-ink'], 'var(--text)')
  assert.equal(white['--on-accent'], '#101510')
  assert.equal(accentColors('#000000', 'dark')['--accent-ink'], 'var(--text)')
  assert.equal(accentColors('#000000', 'light')['--on-accent'], '#ffffff')
  assert.equal(accentColors('#eeeeee', 'dark')['--accent-ink'], 'var(--accent)')
})

test('reload and full ZIP restore after each synthetic edit, including destructive actions', async () => {
  const storage = new Map([[currentKey, JSON.stringify(fixture().journal)]])
  const access = () => ({
    getItem: key => storage.get(key) ?? null,
    setItem: (key, bytes) => storage.set(key, bytes),
  })
  const open = () => createJournalSession({ access, locks: null })
  let session = open()
  let { journal, tree } = session.getSnapshot()

  async function verify(next) {
    assert.equal(await session.save(next), true)
    session = open()
    const fresh = session.getSnapshot()
    assert.deepEqual(fresh.journal, normalizeJournal(next).journal)
    journal = fresh.journal
    tree = fresh.tree
    const bytes = await exportArchive(journal)
    const restored = await parseArchive(bytes, 'zip', defaults().prefs)
    assert.deepEqual(restored.journal.prefs, journal.prefs)
    assert.deepEqual(restored.tree.ordered, tree.ordered)
    for (const node of tree.ordered) {
      const direct = entry => entry.category === node.id
      assert.deepEqual(restored.journal.entries.filter(direct), journal.entries.filter(direct))
    }
  }

  const draft = { ...journal.categories[0], name: 'Field notes', fields: 'Page\nEdition', parentId: '' }
  const root = saveCategory(journal, tree, draft)
  await verify(root.journal)
  const child = saveCategory(journal, tree, { ...draft, name: 'Ideas', parentId: root.id })
  await verify(child.journal)
  await verify(swapSiblings(journal, tree, root.id, -1))
  const form = entryDraft(tree.byId.get(child.id), day)
  form.custom.Page = '42'
  await verify(saveEntry(journal, { ...form, title: 'Synthetic', tags: 'review', duration: '1.5' }, null, now))
  const item = journal.entries.at(-1)
  await verify(saveEntry(journal, { ...entryDraft(tree.byId.get(child.id), day, item), notes: 'Edited' }, item, later))
  await verify(toggleFavorite(journal, item.id))
  await verify(batchUpdate(journal, new Set(['first', 'second']), {
    tags: 'study\nstudy', status: statuses[2], category: child.id, favorite: 'yes',
  }))
  const moved = saveCategory(journal, tree, {
    ...draft, parentId: 'b', name: 'Moved notes', fields: 'Edition',
  }, tree.byId.get(root.id))
  await verify(moved.journal)
  assert.equal(tree.byId.get(child.id).parentId, root.id)
  assert.equal(journal.entries.at(-1).custom.Page, '42')
  await verify({ ...journal, prefs: { ...journal.prefs, name: 'Trial', theme: 'dark', accent: '#eeeeee', density: 'compact' } })
  await verify(removeEntries(journal, new Set(['second', 'third'])))
  await verify(removeEntries(journal, new Set([item.id])))
  await verify(removeBranch(journal, tree, root.id))
  await verify({ ...journal, entries: [] })
})

test('a changed storage copy survives an attempted editor save', async () => {
  const original = fixture().journal
  let bytes = JSON.stringify(original)
  const session = createJournalSession({ access: () => ({
    getItem: key => key === currentKey ? bytes : null,
    setItem: (_, value) => { bytes = value },
  }), locks: null })
  const external = JSON.stringify({ ...original, entries: [] })
  bytes = external
  assert.equal(await session.save(toggleFavorite(original, 'first')), false)
  assert.equal(bytes, external)
  assert.equal(session.getSnapshot().dirty, true)
  assert.equal(session.getSnapshot().journal.entries[0].favorite, true)
})
