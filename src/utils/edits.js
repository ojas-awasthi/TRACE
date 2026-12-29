import { icons, statuses, validDate, uniqueId, assertXmlText } from './journal.js'
import { subtreeIds } from './categories.js'
import { safeURL } from './entries.js'

function limitedText(value, label, limit, original = '') {
  assertXmlText(value, label)
  if (value.length > Math.max(limit, original.length)) {
    throw new Error(label + ' is too long. Shorten it before saving.')
  }
  return value
}

export function parseLines(value, label, maximum, length = Infinity) {
  const lines = [...new Set(value.split('\n').map(line => line.trim()).filter(Boolean))]
  if (lines.length > maximum) throw new Error(label + ' supports up to ' + maximum + ' values.')
  for (const line of lines) limitedText(line, label, length)
  return lines
}

export function entryDraft(category, today, existing) {
  const draft = existing ?? {
    title: '', creator: '', url: '', date: today, status: statuses[0],
    rating: 0, favorite: false, notes: '', takeaways: '', tags: [], custom: {},
  }
  return {
    ...draft,
    category: category.id,
    duration: draft.duration || '',
    tags: draft.tags.join('\n'),
    custom: customDraft(category, draft.custom),
  }
}

// Imported or removed fields stay editable. A field name may even be "__proto__".
export function customDraft(category, previous) {
  const result = Object.assign(Object.create(null), previous)
  for (const name of category.fields) result[name] ??= ''
  return result
}

export function saveEntry(journal, draft, original, now = new Date().toISOString()) {
  const title = limitedText(draft.title, 'Title', 400, original?.title).trim()
  if (!title) throw new Error('Enter a title.')
  const url = limitedText(draft.url, 'Source link', 4000, original?.url).trim()
  if (url && !safeURL(url)) throw new Error('Use a complete http:// or https:// source link.')
  if (!validDate(draft.date)) throw new Error('Choose a valid calendar date.')
  const category = journal.categories.find(node => node.id === draft.category)
  if (!category || !statuses.includes(draft.status)) throw new Error('Choose a category and status.')
  const duration = Number(draft.duration)
  const rating = Number(draft.rating)
  if (!Number.isFinite(duration) || duration < 0 || duration > 100000) {
    throw new Error('Time spent must be between 0 and 100,000 minutes.')
  }
  if (!Number.isInteger(rating) || rating < 0 || rating > 5) {
    throw new Error('Choose a whole number of stars from 0 to 5.')
  }

  const custom = customDraft(category, draft.custom)
  for (const [key, value] of Object.entries(custom)) {
    assertXmlText(key, 'custom field name')
    limitedText(value, key, 20000, original?.custom[key])
  }
  const item = {
    id: original?.id ?? uniqueId(),
    title, category: category.id, url, date: draft.date, duration, rating,
    creator: limitedText(draft.creator, 'Creator', 300, original?.creator).trim(),
    status: draft.status,
    tags: parseLines(draft.tags, 'Tags', Math.max(50, original?.tags.length ?? 0)),
    notes: limitedText(draft.notes, 'Notes', 20000, original?.notes),
    takeaways: limitedText(draft.takeaways, 'Key takeaways', 20000, original?.takeaways),
    favorite: draft.favorite,
    created: original?.created ?? now,
    updated: now,
    custom,
  }
  const entries = original
    ? journal.entries.map(entry => entry.id === original.id ? item : entry)
    : [...journal.entries, item]
  return { ...journal, entries }
}

export function toggleFavorite(journal, id, now = new Date().toISOString()) {
  const entries = journal.entries.map(entry => entry.id === id
    ? { ...entry, favorite: !entry.favorite, updated: now }
    : entry
  )
  return { ...journal, entries }
}

export function batchUpdate(journal, ids, changes, now = new Date().toISOString()) {
  const { status, category, favorite } = changes
  const tags = parseLines(changes.tags, 'Tags', 50)
  if (!status && !category && !favorite && !tags.length) throw new Error('Choose at least one change.')
  if (status && !statuses.includes(status)) throw new Error('Choose a valid status.')
  if (category && !journal.categories.some(node => node.id === category)) {
    throw new Error('Choose an existing category.')
  }
  if (favorite && !['yes', 'no'].includes(favorite)) throw new Error('Invalid favorite choice.')

  // Check the entire selection before building the replacement journal.
  const combined = new Map()
  for (const entry of journal.entries) {
    if (!ids.has(entry.id)) continue
    const nextTags = [...new Set([...entry.tags, ...tags])]
    if (nextTags.length > Math.max(50, entry.tags.length)) {
      throw new Error('An entry would exceed 50 tags. Add fewer tags or remove some first.')
    }
    combined.set(entry.id, nextTags)
  }
  if (!ids.size || combined.size !== ids.size) throw new Error('Review the selected entries again.')

  const entries = journal.entries.map(entry => ids.has(entry.id) ? {
    ...entry,
    category: category || entry.category,
    status: status || entry.status,
    favorite: favorite ? favorite === 'yes' : entry.favorite,
    tags: combined.get(entry.id),
    updated: now,
  } : entry)
  return { ...journal, entries }
}

export function removeEntries(journal, ids) {
  return { ...journal, entries: journal.entries.filter(entry => !ids.has(entry.id)) }
}

export function saveCategory(journal, tree, draft, original) {
  const name = limitedText(draft.name, 'Category name', 100, original?.name).trim()
  const parentId = draft.parentId || null
  if (parentId && (!tree.byId.has(parentId) || (original && subtreeIds(tree, original.id).has(parentId)))) {
    throw new Error('Choose a parent outside this branch.')
  }
  if (!name || journal.categories.some(node =>
    node.id !== original?.id && node.parentId === parentId &&
    node.name.trim().toLowerCase() === name.toLowerCase()
  )) throw new Error('Choose a unique, non-empty name among siblings.')
  if (!icons.includes(draft.icon) || !/^#[a-f\d]{6}$/i.test(draft.color)) {
    throw new Error('Choose a valid symbol and color.')
  }
  const existing = original?.fields ?? []
  const longest = existing.reduce((max, field) => Math.max(max, field.length), 80)
  const item = {
    id: original?.id ?? uniqueId(), parentId, name, icon: draft.icon, color: draft.color,
    fields: parseLines(draft.fields, 'Custom fields', Math.max(40, existing.length), longest),
  }
  const categories = original
    ? journal.categories.map(node => node.id === item.id ? item : node)
    : [...journal.categories, item]
  return { journal: { ...journal, categories }, id: item.id }
}

export function swapSiblings(journal, tree, id, direction) {
  const node = tree.byId.get(id)
  if (!node || ![-1, 1].includes(direction)) return journal
  const siblings = tree.children.get(node.parentId)
  const other = siblings[tree.siblingRank.get(id) + direction]
  if (!other) return journal
  const categories = journal.categories.map(item => {
    if (item.id === id) return other
    if (item.id === other.id) return node
    return item
  })
  return { ...journal, categories }
}

export function removeBranch(journal, tree, id) {
  const ids = subtreeIds(tree, id)
  if (!ids.size) throw new Error('Category no longer exists.')
  if (ids.size === journal.categories.length) {
    throw new Error('Keep at least one category. Create or move another top-level category first.')
  }
  return {
    ...journal,
    categories: journal.categories.filter(category => !ids.has(category.id)),
    entries: journal.entries.filter(entry => !ids.has(entry.category)),
  }
}
