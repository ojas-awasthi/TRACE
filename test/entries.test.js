import assert from 'node:assert/strict'
import test from 'node:test'
import { defaults, normalizeJournal } from '../src/utils/journal.js'
import {
  emptyFilters, filterEntries, formatDuration, localDay, pageParts, safeURL,
  scopeEntries, searchIndex, sortEntries, summarize,
} from '../src/utils/entries.js'

const today = '2024-03-03'
const categories = [
  { id: 'books', name: 'Books' },
  { id: 'science', parentId: 'books', name: 'Science' },
  { id: 'space', parentId: 'science', name: 'Space' },
  { id: 'empty', name: 'Empty' },
  { id: 'videos', name: 'Videos' },
]
const { journal, tree } = normalizeJournal({
  version: 3,
  categories,
  entries: [
    {
      id: 'a', category: 'books', title: 'Atoms', date: '2024-03-02',
      created: '2024-03-04', duration: 60, rating: 3, tags: ['History'],
    },
    {
      id: 'b', category: 'space', title: 'Orbit', date: today,
      created: '2024-03-01', duration: 15, rating: 5, favorite: true,
      tags: ['Physics', 'History'], creator: 'Jules', url: 'https://example.org/moon',
      custom: { Difficulty: 'Introductory' }, notes: 'First flight', takeaways: 'Gravity',
    },
    {
      id: 'c', category: 'science', title: 'Cells', date: today,
      created: '2024-03-02', duration: 120, rating: 3, status: 'In progress', tags: ['Biology'],
    },
    {
      id: 'd', category: 'videos', title: 'Bikes', date: '2024-02-26',
      created: '2024-02-27', duration: 20, rating: 1, status: 'Saved for later', favorite: true,
    },
  ],
})
const { entries } = journal
const index = searchIndex(entries, tree)
const ids = items => items.map(entry => entry.id)
const scope = (active, branch = true) => scopeEntries(entries, tree, active, branch)
function results(changes, source = entries) {
  return ids(filterEntries(source, index, { ...emptyFilters, ...changes }, today))
}

test('V5 scope includes descendants by default in the UI, plus favorites and both queue statuses', () => {
  assert.deepEqual(scope('overview'), entries)
  assert.deepEqual(scope('all'), entries)
  assert.deepEqual(ids(scope('favorites')), ['b', 'd'])
  assert.deepEqual(ids(scope('queue')), ['c', 'd'])
  assert.deepEqual(ids(scope('books')), ['a', 'b', 'c'])
  assert.deepEqual(ids(scope('books', false)), ['a'])
  assert.deepEqual(scope('empty'), [])
  assert.deepEqual(results({ search: 'Orbit' }, scope('books', false)), [])
  assert.deepEqual(results({ search: 'Orbit' }, scope('books')), ['b'])
})

test('search matches every term across fields, including ancestors and custom labels', () => {
  const search = '  oRb   BOOKS science  jules example.org FLIGHT gravity physics diff intro consu '
  assert.deepEqual(results({ search }), ['b'])
  assert.deepEqual(results({ search: 'orbit missing' }), [])
  assert.deepEqual(results({ search: '  ' }), ['a', 'b', 'c', 'd'])
})

test('status, exact tag, rating threshold, date and search combine', () => {
  const filters = { status: 'Consumed', tag: 'History', rating: '3', period: 'week', search: 'books' }
  assert.deepEqual(results(filters), ['a', 'b'])
  assert.deepEqual(results({ ...filters, rating: '4' }), ['b'])
  assert.deepEqual(results({ ...filters, tag: 'history' }), [])
  assert.deepEqual(results({ ...filters, status: 'In progress' }), [])
})

test('inclusive local calendar cutoffs exclude future dates across leap day and year boundaries', () => {
  const dates = ['2023-12-31', '2024-01-01', '2024-02-25', '2024-02-26',
    '2024-02-29', '2024-03-01', today, '2024-03-04']
  const rows = dates.map(date => ({ ...entries[0], date, id: date }))
  assert.deepEqual(results({ period: 'week' }, rows), dates.slice(3, 7))
  assert.deepEqual(results({ period: 'month' }, rows), dates.slice(5, 7))
  assert.deepEqual(results({ period: 'year' }, rows), dates.slice(1, 7))
  assert.equal(localDay(new Date(2025, 0, 1, 0, 5), -1), '2024-12-31')
  assert.equal(localDay(new Date(2024, 2, 11, 0, 5), -1), '2024-03-10')
})

test('six V5 sorts use descending creation as the tie break and preserve input order', () => {
  const expected = {
    'date-desc': 'cbad', 'date-asc': 'dacb', title: 'adcb',
    rating: 'bacd', duration: 'cadb', created: 'acbd',
  }
  for (const [sort, order] of Object.entries(expected)) {
    for (const view of ['list', 'cards']) {
      assert.equal(ids(sortEntries(entries, sort, view)).join(''), order, sort)
    }
  }
  assert.equal(ids(entries).join(''), 'abcd')
})

test('timeline orders days first, then applies the selected sort inside each day', () => {
  for (const [sort, order] of Object.entries({
    'date-desc': 'cbad', 'date-asc': 'dacb', title: 'cbad',
    rating: 'bcad', duration: 'cbad', created: 'cbad',
  })) {
    assert.equal(ids(sortEntries(entries, sort, 'timeline')).join(''), order, sort)
  }
})

test('scoped analytics ignore search, include unfinished activity and sum consumed time only', () => {
  const branch = scope('books')
  const summary = summarize(branch, categories, today)
  assert.deepEqual(results({ tag: 'Biology' }, branch), ['c'])
  assert.equal(summary.total, 3)
  assert.equal(summary.consumed, 2)
  assert.equal(summary.month, 2)
  assert.equal(summary.minutes, 75)
  assert.deepEqual(summary.tags, ['Biology', 'History', 'Physics'])
  assert.deepEqual(summary.days.map(day => day.count), [0, 0, 0, 0, 0, 1, 2])
  assert.equal(summary.days[0].date, '2024-02-26')
  assert.deepEqual(summary.ranked.map(row => [row.category.id, row.count]),
    [['books', 1], ['science', 1], ['space', 1]])
  assert.equal(summarize(entries, categories, today).days[0].count, 1)
})

test('V5 month metric counts the full month even if a date filter stops at today', () => {
  const future = [{ ...entries[0], date: '2024-03-04' }]
  assert.equal(summarize(future, categories, today).month, 1)
  assert.deepEqual(results({ period: 'month' }, future), [])
})

test('category ranking stops at six and preserves journal order for ties', () => {
  const raw = defaults()
  const rows = raw.categories.map(category => ({ ...entries[0], category: category.id }))
  const summary = summarize([...rows, rows.at(-1)], raw.categories, today)
  assert.equal(summary.ranked.length, 6)
  assert.equal(summary.ranked[0].category, raw.categories.at(-1))
  assert.equal(summary.ranked[1].category, raw.categories[0])
})

test('empty data produces zero counts, seven days, no pages of entries or categories', () => {
  const empty = summarize([], categories, today)
  assert.deepEqual(empty.days.map(day => day.count), Array(7).fill(0))
  assert.deepEqual(empty.ranked, [])
  assert.deepEqual(empty.tags, [])
  assert.equal(empty.total, 0)
  assert.deepEqual(pageParts([], 5, 50), { current: 0, pages: 1, start: 0, items: [] })
})

test('large synthetic journal can be searched, sorted and paged at all supported sizes', () => {
  const raw = defaults()
  raw.entries = Array.from({ length: 5001 }, (_, i) => ({
    id: String(i), title: 'Lesson ' + i, date: today, category: 'category-1',
    duration: i, tags: i % 2 ? ['Odd'] : ['Even'],
  }))
  const { journal, tree } = normalizeJournal(raw)
  const lookup = searchIndex(journal.entries, tree)
  const matches = filterEntries(journal.entries, lookup, { ...emptyFilters, search: 'lesson even' }, today)
  const sorted = sortEntries(matches, 'duration', 'list')
  assert.equal(sorted.length, 2501)
  for (const size of [25, 50, 100, 200]) {
    const first = pageParts(sorted, -1, size)
    const last = pageParts(sorted, 9999, size)
    assert.equal(first.current, 0)
    assert.equal(first.items.length, size)
    assert.equal(first.items[0].id, '5000')
    assert.equal(last.current, Math.ceil(2501 / size) - 1)
    assert.equal(last.start + last.items.length, 2501)
    assert.equal(last.items.at(-1).id, '0')
  }
})

test('durations preserve fractional minutes and source links accept only absolute HTTP(S)', () => {
  assert.equal(formatDuration(0), '0m')
  assert.equal(formatDuration(60), '1h')
  assert.equal(formatDuration(125.25), '2h 5.25m')
  assert.equal(safeURL('https://example.org'), 'https://example.org/')
  assert.equal(safeURL('http://example.org/x'), 'http://example.org/x')
  for (const url of ['file:///private', 'javascript:alert(1)', 'data:text/html,test', '/path', '']) {
    assert.equal(safeURL(url), '')
  }
})
