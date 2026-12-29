export function buildHierarchy(categories) {
  const byId = new Map()
  const children = new Map([[null, []]])
  const ordered = []
  const paths = new Map()
  const depth = new Map()
  const siblingRank = new Map()

  // A child can appear before its parent in the saved array.
  for (const category of categories) {
    if (!category.id || byId.has(category.id)) {
      throw new Error('Duplicate or missing category ID.')
    }
    byId.set(category.id, category)
    children.set(category.id, [])
  }

  for (const category of categories) {
    const parent = category.parentId || null
    if (parent === category.id || !children.has(parent)) {
      throw new Error('Invalid category parent.')
    }
    const siblings = children.get(parent)
    siblingRank.set(category.id, siblings.length)
    siblings.push(category)
  }

  // Reverse the pushes so the stack visits siblings in journal order.
  const stack = [...children.get(null)].reverse()
  while (stack.length) {
    const category = stack.pop()
    const ancestors = paths.get(category.parentId) ?? []
    paths.set(category.id, [...ancestors, category])
    depth.set(category.id, ancestors.length)
    ordered.push(category)

    const kids = children.get(category.id)
    for (let i = kids.length - 1; i >= 0; i--) {
      stack.push(kids[i])
    }
  }

  // Each node has just one parent, so a cycle cannot be reached from a root.
  if (ordered.length !== categories.length) {
    throw new Error('Circular or unreachable category hierarchy.')
  }
  return { byId, children, ordered, paths, depth, siblingRank }
}

export function subtreeIds(tree, id) {
  const ids = new Set()
  if (!tree.byId.has(id)) return ids
  const stack = [id]
  while (stack.length) {
    const current = stack.pop()
    ids.add(current)
    for (const child of tree.children.get(current)) {
      stack.push(child.id)
    }
  }
  return ids
}

export function pathLabel(tree, id) {
  return (tree.paths.get(id) ?? []).map(category => category.name).join(' / ')
}

export function categoryCounts(tree, entries) {
  const direct = new Map(tree.ordered.map(category => [category.id, 0]))
  for (const entry of entries) {
    direct.set(entry.category, direct.get(entry.category) + 1)
  }

  // Children contribute their completed totals to their parent exactly once.
  const branch = new Map(direct)
  for (const { id, parentId } of [...tree.ordered].reverse()) {
    if (parentId) {
      branch.set(parentId, branch.get(parentId) + branch.get(id))
    }
  }
  return { direct, branch }
}
