import { buildHierarchy, subtreeIds } from './categories.js'
import { normalizeJournal, uniqueId } from './journal.js'
import { makeDocx, parseDocx } from './docx.js'
import { checkpoint, limits, zipRead, zipWrite } from './zip.js'

export function cleanFilename(value, max = 90) {
  const cleaned = value.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim()
  return [...cleaned].slice(0, max).join('').replace(/[. ]+$/, '') || 'Category'
}

function archivePath(tree, category) {
  const folders = tree.paths.get(category.id).map(node => {
    const number = String(tree.siblingRank.get(node.id) + 1).padStart(2, '0')
    return number + ' - ' + cleanFilename(node.name, 65)
  })
  return 'TRACE Archive/' + folders.join('/') + '/Category - ' + cleanFilename(category.name) + '.docx'
}

export async function exportArchive(journal, scope = 'journal', categoryId = null, job) {
  const tree = buildHierarchy(journal.categories)
  if (scope === 'category') {
    if (!tree.byId.has(categoryId)) throw new Error('Choose a category first.')
    await checkpoint(job, 'Preparing category document', 0, 1)
    const direct = journal.entries.filter(entry => entry.category === categoryId)
    return makeDocx(tree.paths.get(categoryId), direct, { job })
  }
  if (scope !== 'journal' && scope !== 'branch') throw new Error('Unknown export scope.')
  const root = scope === 'branch' ? categoryId : null
  if (scope === 'branch' && !tree.byId.has(root)) throw new Error('Choose a branch first.')
  const ids = root ? subtreeIds(tree, root) : null
  const categories = ids ? tree.ordered.filter(node => ids.has(node.id)) : tree.ordered
  if (categories.length > limits.categoryDocs) {
    throw new Error('Export smaller branches. A ZIP supports at most 300 category documents.')
  }

  const byCategory = new Map(categories.map(node => [node.id, []]))
  for (const entry of journal.entries) byCategory.get(entry.category)?.push(entry)
  const batch = { id: uniqueId(), count: categories.length }
  const files = []
  let size = 22
  for (const category of categories) {
    const order = files.length
    await checkpoint(job, 'Preparing ' + category.name, order, batch.count)
    const name = archivePath(tree, category)
    const bytes = await makeDocx(tree.paths.get(category.id), byCategory.get(category.id), {
      order, scope, root, batch, prefs: journal.prefs, job,
    })
    size += bytes.length + 76 + 2 * new TextEncoder().encode(name).length
    if (size > limits.zipBytes) throw new Error('ZIP exceeds 100 MiB. Export a smaller branch.')
    files.push({ name, bytes })
  }
  await checkpoint(job, 'Assembling ZIP', batch.count, batch.count)
  return zipWrite(files)
}

function legacyCategories(items) {
  const actual = new Map()
  const created = new Map()
  const key = parts => JSON.stringify(parts.map(part => part.toLowerCase()))

  // Read all paths before inventing a folder ID. Parent documents may come last.
  for (const item of items) {
    const parts = item.filename.split('/').slice(0, -1)
    if (parts[0]?.toLowerCase() === 'trace archive') parts.shift()
    const path = parts.map(part => part.replace(/^\d+\s+-\s+/, '').trim()).filter(Boolean)
    if (path.at(-1)?.toLowerCase() !== item.category.name.toLowerCase()) path.push(item.category.name)
    if (actual.has(key(path))) throw new Error('Duplicate legacy folder path.')
    actual.set(key(path), item.category)
    item.legacyPath = path
  }

  for (const { legacyPath } of items) {
    let parentId = null
    for (let i = 0; i < legacyPath.length; i++) {
      const path = key(legacyPath.slice(0, i + 1))
      if (!created.has(path)) {
        const category = actual.get(path) ?? {
          id: uniqueId(), name: legacyPath[i], icon: '◇', color: '#789477', fields: [],
        }
        created.set(path, { ...category, parentId })
      }
      parentId = created.get(path).id
    }
  }
  return [...created.values()]
}

function archiveCategories(items) {
  const categories = new Map()
  const explicit = items.filter(item => item.hierarchy)
  for (const item of explicit) {
    for (const node of [...item.ancestors, item.category]) {
      const previous = categories.get(node.id)
      if (previous && (previous.parentId ?? null) !== (node.parentId ?? null)) {
        throw new Error('Conflicting category parents.')
      }
      if (!previous) categories.set(node.id, node)
    }
  }
  // A category's own editable table takes precedence over cached ancestor labels.
  for (const item of explicit) categories.set(item.category.id, item.category)
  for (const category of legacyCategories(items.filter(item => !item.hierarchy))) {
    if (categories.has(category.id)) throw new Error('Duplicate category IDs across documents.')
    categories.set(category.id, category)
  }
  return [...categories.values()]
}

function validateBatch(items) {
  const batch = items.find(item => item.batchId)
  if (batch && items.some(item =>
    item.batchId !== batch.batchId || item.batchCount !== items.length ||
    item.scope !== batch.scope || item.root !== batch.root
  )) throw new Error('Incomplete or mixed archive batch.')

  const ids = new Set()
  const orders = new Set()
  for (const item of items) {
    if (batch && batch.scope !== 'category' &&
        (item.order < 0 || item.order >= items.length || orders.has(item.order))) {
      throw new Error('Invalid or duplicate document order in archive batch.')
    }
    orders.add(item.order)
    if (ids.has(item.category.id)) throw new Error('Duplicate category IDs in ZIP.')
    ids.add(item.category.id)
  }
  return ids
}

function checkBranch(items, tree, ids, root) {
  if (!root || !ids.has(root) || items.some(item => item.scope !== 'branch' || item.root !== root)) {
    throw new Error('Incomplete or mixed branch archive.')
  }
  const allowed = subtreeIds(tree, root)
  if (items.some(item => !allowed.has(item.category.id))) {
    throw new Error('Category outside the archived branch.')
  }
  if (items[0].batchId && [...allowed].some(id => !ids.has(id))) {
    throw new Error('Missing category document in branch.')
  }
}

export async function parseArchive(bytes, kind, localPrefs, job) {
  if (kind === 'docx') {
    await checkpoint(job, 'Checking category document', 0, 1)
    const { category, ancestors, entries } = await parseDocx(bytes, job)
    const result = normalizeJournal({ categories: [...ancestors, category], entries, prefs: localPrefs })
    return { ...result, scope: 'category', root: category.id, documents: 1 }
  }
  if (kind !== 'zip') throw new Error('Choose a ZIP or DOCX file.')
  const files = await zipRead(bytes, limits.zipBytes, job)
  const documents = [...files].filter(([name]) => {
    const filename = name.split('/').at(-1)
    return /\.docx$/i.test(filename) && !name.includes('__MACOSX/') &&
      !filename.startsWith('~$') && !filename.startsWith('._')
  })
  if (!documents.length) throw new Error('No category DOCX documents found in ZIP.')
  if (documents.length > limits.categoryDocs) throw new Error('ZIP contains more than 300 category documents.')

  const budget = { remaining: limits.decodedArchive }
  const items = []
  for (const [filename, data] of documents) {
    await checkpoint(job, 'Checking ' + filename, items.length, documents.length)
    const parsed = await parseDocx(data, job, budget)
    items.push({ ...parsed, filename })
  }
  await checkpoint(job, 'Checking hierarchy and IDs', items.length, items.length)
  const ids = validateBatch(items)
  items.sort((a, b) => a.order - b.order)
  const prefs = items.find(item => item.prefs)?.prefs
  const { journal, tree } = normalizeJournal({
    categories: archiveCategories(items),
    entries: items.flatMap(item => item.entries),
    prefs: prefs ?? localPrefs,
  })
  const branch = items.find(item => item.scope === 'branch')
  const legacy = !items[0].batchId
  let scope = 'journal'
  if (branch) {
    checkBranch(items, tree, ids, branch.root)
    scope = 'branch'
  } else if (items.some(item => item.scope === 'category')) {
    scope = 'merge-only'
  } else if (!legacy && journal.categories.some(category => !ids.has(category.id))) {
    throw new Error('Missing category document in journal.')
  }
  return {
    journal, tree, scope, root: branch?.root, legacy: legacy && scope === 'journal', documents: items.length,
    hasPreferences: Boolean(prefs),
  }
}
