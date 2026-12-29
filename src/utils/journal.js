import { buildHierarchy } from './categories.js'

export const icons = [...'▶▤▣◉♫✎▧✉⌘◎◈⌑↗◇✦☷⚑☼⊙◌⌬◫☰▰']
const reservedIds = new Set(['overview', 'all', 'favorites', 'queue'])
export const statuses = ['Consumed', 'In progress', 'Saved for later']
const hexColor = /^#[a-f\d]{6}$/i

const defaultCategories = [
  ['YouTube videos', '▶', '#c36b61'],
  ['Articles', '▤', '#9d8c58'],
  ['Courses', '▣', '#687da4'],
  ['Podcasts', '◉', '#9979a9'],
  ['Books & eBooks', '▧', '#a77954'],
  ['Research papers', '✎', '#647b8b'],
  ['Newsletters', '✉', '#bd9363'],
  ['Blogs & essays', '☷', '#6d9378'],
  ['Documentation', '⌘', '#74839a'],
  ['Talks & lectures', '◎', '#a887a3'],
  ['Films & documentaries', '◈', '#698d91'],
  ['Social posts', '⌑', '#c18b87'],
  ['Websites & tools', '↗', '#7d9d72'],
  ['Other', '◇', '#969b93'],
]

const defaultPrefs = {
  theme: 'system',
  accent: '',
  density: 'comfortable',
  view: 'list',
  sort: 'date-desc',
  name: 'Internet journal',
  pageSize: 50,
}

export function defaults() {
  const categories = defaultCategories.map(([name, icon, color], index) => ({
    id: 'category-' + (index + 1),
    parentId: null,
    name,
    icon,
    color,
    fields: [],
  }))
  return { version: 3, categories, entries: [], prefs: { ...defaultPrefs } }
}

export function uniqueId() {
  return globalThis.crypto?.randomUUID?.() ?? 'trace-' + Date.now() + '-' + Math.random().toString(36).slice(2)
}

export function assertXmlText(text, label = 'text') {
  if (/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/u.test(text)) {
    throw new Error('Remove unsupported XML characters from ' + label + '.')
  }
}

function text(value, label, required = false) {
  if (value == null && !required) return ''
  if (typeof value !== 'string' || (required && !value.trim())) {
    throw new Error('Invalid or missing ' + label + '.')
  }
  return value
}

function stableId(value, label) {
  const id = text(value, label, true)
  if (id.length > 120 || /[\x00-\x1f]/.test(id)) {
    throw new Error('Invalid ' + label + '.')
  }
  return id
}

function textList(value, label) {
  if (value == null) return []
  if (!Array.isArray(value) || value.some(item => typeof item !== 'string')) {
    throw new Error('Invalid ' + label + '.')
  }
  return [...new Set(value.filter(item => item.trim()))]
}

export function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function normalizeCategory(category) {
  if (!category || typeof category !== 'object') throw new Error('Invalid category.')
  const id = stableId(category.id, 'category ID')
  if (reservedIds.has(id)) throw new Error('Reserved category ID.')
  const { parentId, icon, color } = category
  return {
    id,
    parentId: parentId == null || parentId === '' ? null : stableId(parentId, 'parent ID'),
    name: text(category.name, 'category name', true),
    icon: icons.includes(icon) ? icon : '◇',
    color: typeof color === 'string' && hexColor.test(color) ? color : '#829581',
    fields: textList(category.fields, 'custom fields'),
  }
}

function normalizeCustom(custom) {
  const fields = Object.create(null)
  if (custom == null) return fields
  if (typeof custom !== 'object' || Array.isArray(custom)) {
    throw new Error('Invalid custom fields.')
  }
  for (const [name, value] of Object.entries(custom)) {
    if (!name.trim()) throw new Error('Empty custom field name.')
    fields[name] = text(value, 'custom field value')
  }
  return fields
}

function normalizeEntry(entry, tree, ids) {
  if (!entry || typeof entry !== 'object') throw new Error('Invalid entry.')
  const id = stableId(entry.id, 'entry ID')
  if (ids.has(id)) throw new Error('Duplicate entry ID.')
  ids.add(id)
  const category = stableId(entry.category, 'entry category ID')
  if (!tree.byId.has(category)) throw new Error('Missing entry category.')
  if (!validDate(entry.date)) throw new Error('Invalid entry date.')

  const duration = Number(entry.duration ?? 0)
  const rating = Number(entry.rating ?? 0)
  if (!Number.isFinite(duration) || duration < 0 || duration > 100000) {
    throw new Error('Invalid duration.')
  }
  if (!Number.isInteger(rating) || rating < 0 || rating > 5) {
    throw new Error('Invalid rating.')
  }
  const status = entry.status ?? 'Consumed'
  if (!statuses.includes(status)) throw new Error('Invalid status.')
  if (entry.favorite != null && typeof entry.favorite !== 'boolean') {
    throw new Error('Invalid favorite flag.')
  }

  const midnight = entry.date + 'T00:00:00.000Z'
  return {
    id,
    category,
    title: text(entry.title, 'entry title', true),
    url: text(entry.url, 'URL'),
    creator: text(entry.creator, 'creator'),
    date: entry.date,
    duration,
    status,
    rating,
    tags: textList(entry.tags, 'tags'),
    notes: text(entry.notes, 'notes'),
    takeaways: text(entry.takeaways, 'takeaways'),
    favorite: entry.favorite === true,
    created: text(entry.created, 'created timestamp') || midnight,
    updated: text(entry.updated, 'updated timestamp') || midnight,
    custom: normalizeCustom(entry.custom),
  }
}

export function normalizePrefs(raw) {
  const prefs = { ...defaultPrefs, ...raw }
  const sorts = ['date-desc', 'date-asc', 'title', 'rating', 'duration', 'created']
  return {
    theme: ['system', 'light', 'dark'].includes(prefs.theme) ? prefs.theme : 'system',
    accent: typeof prefs.accent === 'string' && hexColor.test(prefs.accent) ? prefs.accent : '',
    density: prefs.density === 'compact' ? 'compact' : 'comfortable',
    view: ['list', 'cards', 'timeline'].includes(prefs.view) ? prefs.view : 'list',
    sort: sorts.includes(prefs.sort) ? prefs.sort : 'date-desc',
    name: typeof prefs.name === 'string' && prefs.name.trim() ? prefs.name : defaultPrefs.name,
    pageSize: [25, 50, 100, 200].includes(Number(prefs.pageSize)) ? Number(prefs.pageSize) : 50,
  }
}

// Both storage generations use the same structural checks in V5.
export function normalizeJournal(raw) {
  if (!Array.isArray(raw?.categories) || !Array.isArray(raw.entries)) {
    throw new Error('Invalid journal data.')
  }
  if (!raw.categories.length) throw new Error('Journal must contain at least one category.')

  const categories = raw.categories.map(normalizeCategory)
  const tree = buildHierarchy(categories)
  const ids = new Set()
  const entries = raw.entries.map(entry => normalizeEntry(entry, tree, ids))
  const journal = { version: 3, categories, entries, prefs: normalizePrefs(raw.prefs) }
  return { journal, tree }
}
