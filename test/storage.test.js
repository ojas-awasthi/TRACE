import test from 'node:test'
import assert from 'node:assert/strict'
import { currentKey, legacyKey, createJournalSession } from '../src/services/journalStorage.js'
import { defaults, normalizeJournal } from '../src/utils/journal.js'
import { prepareImport } from '../src/utils/importPreview.js'
import { exportArchive } from '../src/utils/archive.js'
import sample from '../src/sampleJournal.js'

// Tests never open the browser's real storage. Each Map is a disposable origin.
function syntheticStorage(pairs = []) {
  const bytes = new Map(pairs)
  const writes = []
  const reads = []
  const storage = {
    getItem(key) {
      reads.push(key)
      return bytes.get(key) ?? null
    },
    setItem(key, value) {
      writes.push(key)
      bytes.set(key, value)
    },
  }
  const open = (locks = null) => createJournalSession({ access: () => storage, locks })
  return { open, bytes, reads, writes, storage }
}

function changeView(session, view = 'cards') {
  const { journal } = session.getSnapshot()
  return { ...journal, prefs: { ...journal.prefs, view } }
}

test('fresh origins start empty, and double initialization, subscription and reload never write', () => {
  const origin = syntheticStorage()
  const first = origin.open()
  const second = origin.open()
  const stop = first.subscribe(() => {})
  stop()
  assert.equal(first.getSnapshot().journal.entries.length, 0)
  assert.equal(first.getSnapshot().journal.categories.length, 14)
  assert.equal(second.reload(), true)
  assert.deepEqual(origin.writes, [])
  assert.equal(origin.bytes.size, 0)
})

test('v3 wins over legacy, preserves exact bytes until an intentional write and reloads preferences', async () => {
  const raw = JSON.stringify(sample, null, 3)
  const origin = syntheticStorage([[currentKey, raw], [legacyKey, 'unreadable older copy']])
  const first = origin.open()
  assert.deepEqual(origin.reads, [currentKey])
  assert.equal(first.getSnapshot().source.raw, raw)
  assert.equal(origin.bytes.get(currentKey), raw)
  const update = changeView(first)
  Object.assign(update.prefs, { sort: 'rating', pageSize: 100 })
  assert.equal(await first.save(update), true)
  assert.deepEqual(origin.writes, [currentKey])
  assert.equal(origin.bytes.get(legacyKey), 'unreadable older copy')
  const restored = origin.open().getSnapshot()
  assert.deepEqual(restored.journal, update)
  assert.equal(restored.dirty, false)
  assert.equal(restored.source.raw, origin.bytes.get(currentKey))
  assert.equal(Object.getPrototypeOf(restored.journal.entries[0].custom), null)
})

test('legacy is read only when current is absent, migrated only by user action, never removed', async () => {
  const raw = JSON.stringify({ version: 1, categories: [{ id: 'one', name: 'One' }], entries: [
    { id: 'first', title: 'Legacy', category: 'one', date: '2024-02-29' },
  ] })
  const origin = syntheticStorage([[legacyKey, raw]])
  const session = origin.open()
  assert.equal(session.getSnapshot().source.key, legacyKey)
  assert.equal(session.getSnapshot().journal.entries[0].title, 'Legacy')
  assert.equal(origin.bytes.has(currentKey), false)
  assert.equal(await session.save(changeView(session)), true)
  assert.equal(origin.bytes.get(legacyKey), raw)
  assert.equal(JSON.parse(origin.bytes.get(currentKey)).version, 3)
  assert.deepEqual(origin.writes, [currentKey])
  assert.equal(origin.open().getSnapshot().journal.entries[0].title, 'Legacy')
})

test('a change to the fallback or a newly created primary blocks a stale legacy session', async () => {
  for (const key of [legacyKey, currentKey]) {
    const original = JSON.stringify(defaults())
    const origin = syntheticStorage([[legacyKey, original]])
    const session = origin.open()
    origin.bytes.set(key, JSON.stringify(sample))
    assert.equal(await session.save(changeView(session)), false)
    assert.equal(session.getSnapshot().block, 'conflict')
    assert.deepEqual(origin.writes, [])
  }
})

test('empty, malformed, invalid and newer current bytes stay protected, even with valid legacy data', async () => {
  for (const value of ['', '{', 'null', '{"categories":[],"entries":[]}', JSON.stringify({ ...sample, version: 9 })]) {
    const origin = syntheticStorage([[currentKey, value], [legacyKey, JSON.stringify(sample)]])
    const session = origin.open()
    const start = session.getSnapshot()
    assert.equal(start.block, 'unreadable')
    assert.equal(start.source.raw, value)
    assert.equal(start.journal.entries.length, 0)
    assert.deepEqual(origin.reads, [currentKey])
    assert.equal(await session.save(sample), false)
    assert.equal(session.reload(), false)
    assert.equal(session.getSnapshot().journal.entries.length, sample.entries.length)
    assert.equal(session.getSnapshot().dirty, true)
    assert.equal(origin.bytes.get(currentKey), value)
    assert.deepEqual(origin.writes, [])
  }
})

test('explicit replacement targets the approved unreadable copy and leaves legacy intact', async () => {
  const origin = syntheticStorage([[currentKey, 'corrupt'], [legacyKey, 'legacy']])
  const session = origin.open()
  const source = session.getSnapshot().source
  assert.equal(await session.save(sample), false)
  assert.equal(await session.save(session.getSnapshot().journal, source), true)
  assert.equal(origin.bytes.get(legacyKey), 'legacy')
  assert.equal(session.getSnapshot().block, undefined)
  assert.equal(origin.open().getSnapshot().journal.entries.length, sample.entries.length)
  await assert.rejects(session.save(defaults(), source), /protected/)
})

test('a changed file during confirmation needs fresh consent, even for a forced save', async () => {
  const origin = syntheticStorage([[currentKey, 'bad']])
  const session = origin.open()
  const stale = session.getSnapshot().source
  await session.save(sample)
  origin.bytes.set(currentKey, 'another journal')
  assert.equal(await session.save(sample, stale), false)
  assert.equal(session.getSnapshot().block, 'conflict')
  assert.equal(session.getSnapshot().external.raw, 'another journal')
  await assert.rejects(session.save(sample, stale), /changed/)
  assert.equal(origin.bytes.get(currentKey), 'another journal')
  assert.deepEqual(origin.writes, [])
})

test('stale tabs compare the exact original string even without storage events', async () => {
  const raw = JSON.stringify(sample)
  const origin = syntheticStorage([[currentKey, raw]])
  const tab = origin.open()
  origin.bytes.set(currentKey, ' ' + raw)
  assert.equal(await tab.save(changeView(tab)), false)
  assert.equal(tab.getSnapshot().block, 'conflict')
  assert.equal(tab.getSnapshot().journal.prefs.view, 'cards')
  assert.equal(await tab.save(changeView(tab, 'timeline')), false)
  assert.deepEqual(origin.writes, [])
  assert.equal(tab.reload(), true)
  assert.equal(tab.getSnapshot().journal.prefs.view, sample.prefs.view)
  assert.equal(tab.getSnapshot().dirty, false)
})

test('storage events protect against changed, deleted and cleared copies, ignoring unrelated events', async () => {
  const origin = syntheticStorage([[currentKey, JSON.stringify(sample)]])
  const one = origin.open()
  const two = origin.open()
  let changes = 0
  const stop = two.subscribe(() => changes++)
  await one.save(changeView(one))
  two.storageChanged({ key: 'other' })
  two.storageChanged({ key: currentKey, storageArea: {} })
  assert.equal(changes, 0)
  two.storageChanged({ key: currentKey, storageArea: origin.storage })
  assert.equal(two.getSnapshot().block, 'conflict')
  assert.equal(two.getSnapshot().journal.prefs.view, sample.prefs.view)
  assert.equal(changes, 1)
  const saved = origin.bytes.get(currentKey)
  assert.equal(await two.save(changeView(two, 'timeline')), false)
  assert.equal(origin.bytes.get(currentKey), saved)
  assert.equal(two.reload(), true)
  two.storageChanged({ key: currentKey, newValue: 'stale event' })
  assert.equal(two.getSnapshot().block, undefined)
  origin.bytes.delete(currentKey)
  two.storageChanged({ key: null })
  assert.equal(two.getSnapshot().block, 'conflict')
  assert.equal(two.getSnapshot().external.raw, null)
  assert.equal(origin.bytes.has(currentKey), false)
  stop()
})

test('a denied storage getter cannot grant a blank session permission to overwrite recovered bytes', async () => {
  const origin = syntheticStorage([[currentKey, JSON.stringify(sample)]])
  let denied = true
  const session = createJournalSession({
    locks: null,
    access() {
      if (denied) throw new DOMException('Denied', 'SecurityError')
      return origin.storage
    },
  })
  assert.equal(session.getSnapshot().problem, 'unavailable')
  assert.equal(await session.save(changeView(session)), false)
  denied = false
  assert.equal(await session.save(session.getSnapshot().journal), false)
  assert.equal(session.getSnapshot().block, 'conflict')
  assert.deepEqual(origin.writes, [])
  assert.equal(session.reload(), true)
  assert.equal(session.getSnapshot().journal.entries.length, sample.entries.length)
})

for (const [name, reason] of [['QuotaExceededError', 'quota'], ['SecurityError', 'unavailable']]) {
  test(name + ' keeps the changed journal exportable and retry verifies the same baseline', async () => {
    const start = JSON.stringify(defaults())
    const origin = syntheticStorage([[currentKey, start]])
    const session = origin.open()
    const { setItem } = origin.storage
    origin.storage.setItem = () => { throw new DOMException('Synthetic failure', name) }
    const incoming = { ...normalizeJournal(sample), scope: 'journal', hasPreferences: true }
    const candidate = prepareImport(session.getSnapshot().journal, incoming, 'replace')
    assert.equal(await session.save(candidate.journal), false)
    const failed = session.getSnapshot()
    assert.equal(failed.dirty, true)
    assert.equal(failed.problem, reason)
    assert.equal(failed.saving, false)
    assert.equal(origin.bytes.get(currentKey), start)
    assert.deepEqual(failed.journal, candidate.journal)
    assert.ok((await exportArchive(failed.journal)).length > 0)
    origin.storage.setItem = setItem
    assert.equal(await session.save(failed.journal), true)
    assert.deepEqual(origin.open().getSnapshot().journal, candidate.journal)
    assert.equal(session.getSnapshot().dirty, false)
  })
}

test('a lock protects the critical section, and a busy lock leaves the pending session retryable', async () => {
  const origin = syntheticStorage()
  const requests = []
  const session = origin.open({
    request(key, options, callback) {
      assert.equal(key, currentKey)
      assert.equal(options.ifAvailable, true)
      return new Promise(resolve => requests.push(lock => resolve(callback(lock))))
    },
  })
  const pending = session.save(sample)
  assert.equal(session.getSnapshot().saving, true)
  assert.equal(session.reload(), false)
  await assert.rejects(session.save(defaults()), /progress/)
  requests.shift()(null)
  assert.equal(await pending, false)
  assert.equal(session.getSnapshot().problem, 'busy')
  assert.equal(session.getSnapshot().dirty, true)
  assert.deepEqual(origin.writes, [])
  const retry = session.save(session.getSnapshot().journal)
  origin.bytes.set(currentKey, JSON.stringify(defaults()))
  requests.shift()({})
  assert.equal(await retry, false)
  assert.equal(session.getSnapshot().block, 'conflict')
  assert.deepEqual(origin.writes, [])
})

test('invalid candidates fail before changing session, dirty state or stored bytes', async () => {
  const origin = syntheticStorage([[currentKey, JSON.stringify(sample)]])
  const session = origin.open()
  const initial = session.getSnapshot()
  await assert.rejects(session.save({ ...sample, entries: [{ id: 'bad' }] }), /entry/i)
  assert.equal(session.getSnapshot(), initial)
  assert.deepEqual(origin.writes, [])
})

test('a post-write race is reported as a conflict and preserves session edits', async () => {
  const origin = syntheticStorage()
  const session = origin.open()
  origin.storage.setItem = (key, value) => {
    origin.writes.push(key)
    origin.bytes.set(key, JSON.stringify(defaults()))
  }
  assert.equal(await session.save(sample), false)
  assert.equal(session.getSnapshot().block, 'conflict')
  assert.equal(session.getSnapshot().dirty, true)
  assert.equal(session.getSnapshot().journal.entries.length, sample.entries.length)
})

test('an unreadable legacy copy is protected and never modified, even on confirmed recovery', async () => {
  const malformed = '  { not JSON '
  const origin = syntheticStorage([[legacyKey, malformed]])
  const tab = origin.open()
  assert.equal(tab.getSnapshot().block, 'unreadable')
  assert.equal(await tab.save(sample), false)
  assert.equal(origin.bytes.has(currentKey), false)
  const original = tab.getSnapshot().source
  assert.equal(await tab.save(tab.getSnapshot().journal, original), true)
  assert.equal(origin.bytes.get(legacyKey), malformed)
  assert.deepEqual(origin.writes, [currentKey])
})

test('a third tab invalidates an overwrite while the first tab is waiting for its lock', async () => {
  let start
  const origin = syntheticStorage([[currentKey, JSON.stringify(sample)]])
  const session = origin.open({
    request(key, options, callback) {
      return new Promise(resolve => { start = () => resolve(callback({})) })
    },
  })
  origin.bytes.set(currentKey, 'second')
  session.storageChanged({ key: currentKey })
  const approval = session.getSnapshot().external
  const pending = session.save(sample, approval)
  origin.bytes.set(currentKey, 'third')
  session.storageChanged({ key: currentKey })
  assert.equal(session.getSnapshot().saving, true)
  start()
  assert.equal(await pending, false)
  assert.deepEqual(origin.writes, [])
  assert.equal(session.getSnapshot().external.raw, 'third')
  assert.equal(session.getSnapshot().saving, false)
  assert.equal(session.getSnapshot().dirty, true)
})

test('a clear event and a deletion stay blocked until an intentional reload, even for an empty journal', async () => {
  const origin = syntheticStorage([[currentKey, JSON.stringify(sample)]])
  const tab = origin.open()
  origin.bytes.clear()
  tab.storageChanged({ key: null })
  const snapshot = tab.getSnapshot()
  assert.equal(snapshot.block, 'conflict')
  assert.equal(snapshot.journal.entries.length, sample.entries.length)
  assert.equal(await tab.save(changeView(tab)), false)
  assert.equal(origin.bytes.size, 0)
  assert.equal(tab.reload(), true)
  assert.equal(tab.getSnapshot().journal.entries.length, 0)
  assert.deepEqual(origin.writes, [])
})

test('a failed read during recovery keeps edits and the exact previous copy available', async () => {
  const origin = syntheticStorage([[currentKey, JSON.stringify(sample)]])
  const tab = origin.open()
  const original = tab.getSnapshot().source
  const { getItem } = origin.storage
  origin.storage.getItem = () => { throw new DOMException('Blocked', 'SecurityError') }
  assert.equal(await tab.save(changeView(tab)), false)
  assert.equal(tab.reload(), false)
  assert.equal(tab.getSnapshot().source, original)
  assert.equal(tab.getSnapshot().journal.prefs.view, 'cards')
  assert.equal(tab.getSnapshot().dirty, true)
  origin.storage.getItem = getItem
  origin.bytes.set(currentKey, 'damaged after the first read')
  assert.equal(tab.reload(), false)
  assert.equal(tab.getSnapshot().block, 'unreadable')
  assert.equal(tab.getSnapshot().journal.prefs.view, 'cards')
  assert.equal(tab.getSnapshot().external.raw, 'damaged after the first read')
  assert.deepEqual(origin.writes, [])
})

test('a failed lock request never falls through to an unlocked write', async () => {
  const origin = syntheticStorage()
  const tab = origin.open({ request() { throw new DOMException('Unavailable', 'SecurityError') } })
  assert.equal(await tab.save(sample), false)
  assert.equal(tab.getSnapshot().problem, 'unavailable')
  assert.equal(tab.getSnapshot().dirty, true)
  assert.deepEqual(origin.writes, [])
})

test('a write that disappears before verification cannot pass by falling back to matching legacy bytes', async () => {
  const initial = normalizeJournal(sample).journal
  const origin = syntheticStorage([[legacyKey, JSON.stringify(initial)]])
  origin.storage.setItem = () => {}
  const tab = origin.open()
  assert.equal(await tab.save(initial), false)
  assert.equal(tab.getSnapshot().block, 'conflict')
  assert.equal(tab.getSnapshot().dirty, true)
  assert.equal(origin.bytes.has(currentKey), false)
})

test('a late permission grant finds an existing journal before retrying a denied first save', async () => {
  const raw = JSON.stringify(sample)
  const origin = syntheticStorage([[currentKey, raw]])
  let permitted = false
  const session = createJournalSession({
    locks: null,
    access() {
      if (!permitted) throw new DOMException('Blocked', 'SecurityError')
      return origin.storage
    },
  })
  await session.save(changeView(session))
  permitted = true
  assert.equal(await session.save(session.getSnapshot().journal), false)
  assert.equal(session.getSnapshot().external.raw, raw)
  assert.equal(session.getSnapshot().block, 'conflict')
  assert.equal(origin.bytes.get(currentKey), raw)
  assert.deepEqual(origin.writes, [])
})

test('explicit conflict recovery writes only the confirmed session and verifies a clean reload', async () => {
  const origin = syntheticStorage([[currentKey, JSON.stringify(defaults())], [legacyKey, 'preserve']])
  const one = origin.open()
  const two = origin.open()
  await one.save(sample)
  two.storageChanged({ key: currentKey, storageArea: origin.storage })
  const candidate = normalizeJournal(sample).journal
  candidate.prefs.name = 'Synthetic session B'
  assert.equal(await two.save(candidate), false)
  assert.equal(origin.writes.length, 1)
  const pending = two.getSnapshot()
  assert.equal(pending.dirty, true)
  assert.equal(await two.save(pending.journal, pending.external), true)
  assert.deepEqual(origin.open().getSnapshot().journal, candidate)
  assert.deepEqual(origin.writes, [currentKey, currentKey])
  assert.equal(origin.bytes.get(legacyKey), 'preserve')
  one.storageChanged({ key: currentKey, storageArea: origin.storage })
  assert.equal(one.getSnapshot().block, 'conflict')
  assert.equal(one.getSnapshot().journal.prefs.name, sample.prefs.name)
})
