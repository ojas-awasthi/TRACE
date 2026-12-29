import { normalizeJournal } from './journal.js'
import { buildHierarchy, categoryCounts, pathLabel } from './categories.js'

// A merge can reuse a local ID or a unique sibling under the mapped parent.
// Keep the proposed IDs separate so previewing never mutates either journal.
function mapCategories(base, incoming) {
  const local = new Map(base.categories.map(category => [category.id, category]))
  const mappings = new Map()
  const used = new Set()
  let added = 0
  let fields = 0
  for (const category of incoming.tree.ordered) {
    const parent = category.parentId ? mappings.get(category.parentId) : null
    let match = local.get(category.id)
    if (!match) {
      const name = category.name.trim().toLowerCase()
      const siblings = [...local.values()].filter(node =>
        node.parentId === parent && node.name.trim().toLowerCase() === name
      )
      if (siblings.length > 1) throw new Error('Multiple local siblings match this category.')
      match = siblings[0]
    }
    if (!match) {
      match = { ...category, parentId: parent }
      local.set(match.id, match)
      added++
    } else {
      fields += category.fields.filter(name => !match.fields.includes(name)).length
    }
    if (used.has(match.id)) throw new Error('Two imported categories match one destination.')
    used.add(match.id)
    mappings.set(category.id, match.id)
  }
  const existingIds = new Set(base.entries.map(entry => entry.id))
  const skipped = incoming.journal.entries.filter(entry => existingIds.has(entry.id)).length
  return { mappings, added, fields, skipped, newEntries: incoming.journal.entries.length - skipped }
}

function categoryReplacement(base, incoming, mappings) {
  const exact = base.categories.find(node => node.id === incoming.root)
  const target = exact ?? base.categories.find(node => node.id === mappings?.get(incoming.root))
  if (!target) return { error: 'No matching local category.' }
  const otherIds = new Set(base.entries.filter(entry => entry.category !== target.id).map(entry => entry.id))
  if (incoming.journal.entries.some(entry => otherIds.has(entry.id))) {
    return { error: 'An entry ID belongs to another local category.' }
  }
  const imported = incoming.tree.byId.get(incoming.root)
  const collision = base.categories.some(node =>
    node.id !== target.id && node.parentId === target.parentId &&
    node.name.trim().toLowerCase() === imported.name.trim().toLowerCase()
  )
  return {
    id: target.id,
    name: collision ? target.name : imported.name,
    target: pathLabel(buildHierarchy(base.categories), target.id),
    removed: base.entries.filter(entry => entry.category === target.id).length,
  }
}

export function previewImport(base, incoming) {
  const { journal, tree, scope, root, documents, legacy, hasPreferences } = incoming
  const counts = categoryCounts(tree, journal.entries)
  let merge
  try {
    merge = mapCategories(base, incoming)
  } catch (error) {
    merge = { error: error.message }
  }
  let replace = null
  if (scope === 'journal') {
    replace = { target: base.prefs.name, removed: base.entries.length }
  } else if (scope === 'category') {
    replace = categoryReplacement(base, incoming, merge.mappings)
  }

  const localTree = buildHierarchy(base.categories)
  const categories = tree.ordered.map(category => {
    const target = merge.mappings?.get(category.id)
    return {
      id: category.id,
      name: category.name,
      depth: tree.depth.get(category.id),
      direct: counts.direct.get(category.id),
      target: localTree.byId.has(target) ? pathLabel(localTree, target) : null,
    }
  })
  return {
    scope, documents, legacy, hasPreferences, categories, merge, replace,
    entries: journal.entries.length,
    path: root ? pathLabel(tree, root) : journal.prefs.name,
  }
}

function mergeJournal(base, incoming, mappings) {
  const categories = new Map(base.categories.map(category => [category.id, category]))
  for (const category of incoming.tree.ordered) {
    const id = mappings.get(category.id)
    const local = categories.get(id)
    if (local) {
      const fields = [...new Set([...local.fields, ...category.fields])]
      categories.set(id, { ...local, fields })
    } else {
      const parentId = category.parentId ? mappings.get(category.parentId) : null
      categories.set(id, { ...category, parentId })
    }
  }
  const existingIds = new Set(base.entries.map(entry => entry.id))
  const additions = incoming.journal.entries
    .filter(entry => !existingIds.has(entry.id))
    .map(entry => ({ ...entry, category: mappings.get(entry.category) }))

  return {
    ...base,
    categories: [...categories.values()],
    entries: [...base.entries, ...additions],
  }
}

function replaceCategory(base, incoming, target) {
  const category = incoming.tree.byId.get(incoming.root)
  if (!category || incoming.journal.entries.some(entry => entry.category !== category.id)) {
    throw new Error('A single DOCX can replace only its own direct entries.')
  }
  return {
    ...base,
    categories: base.categories.map(local => local.id === target.id
      ? { ...category, id: local.id, parentId: local.parentId, name: target.name }
      : local
    ),
    entries: [
      ...base.entries.filter(entry => entry.category !== target.id),
      ...incoming.journal.entries.map(entry => ({ ...entry, category: target.id })),
    ],
  }
}

// Recompute the proposed mapping at the point of use. Never trust a UI flag
// to decide whether a branch or a ZIP of loose documents can replace a journal.
export function prepareImport(base, incoming, mode) {
  const preview = previewImport(base, incoming)
  let candidate
  let focus = 'overview'
  if (mode === 'merge') {
    if (preview.merge.error) throw new Error(preview.merge.error)
    candidate = mergeJournal(base, incoming, preview.merge.mappings)
    if (incoming.root) focus = preview.merge.mappings.get(incoming.root)
  } else if (mode === 'replace') {
    if (!preview.replace) throw new Error('This archive supports merging only.')
    if (preview.replace.error) throw new Error(preview.replace.error)
    if (incoming.scope === 'category') {
      candidate = replaceCategory(base, incoming, preview.replace)
      focus = preview.replace.id
    } else {
      candidate = { ...incoming.journal, prefs: incoming.hasPreferences ? incoming.journal.prefs : base.prefs }
    }
  } else {
    throw new Error('Choose merge or replacement.')
  }
  return { ...normalizeJournal(candidate), focus }
}
