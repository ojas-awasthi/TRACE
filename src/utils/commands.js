import { pathLabel } from './categories.js'

export function commandsFor(tree, activeId, selectedCount, focusMode) {
  const commands = [
    ['log', 'Log a new item', 'N', 'new entry add record'],
    ['search', 'Search entries', '/', 'find filter'],
    ['overview', 'Open overview', '', 'dashboard journal home'],
    ['all', 'Open all entries', '', 'list journal'],
    ['favorites', 'Open favorites', '', 'star saved'],
    ['queue', 'Open watch / read later', '', 'pending in progress'],
    ['archive', 'Import / export', '', 'zip backup archive word docx category'],
    ['category', 'Create top-level category', '', 'new folder root'],
    ['manager', 'Manage categories', '', 'reorder rename fields'],
    ['prefs', 'Preferences', '', 'theme color density'],
    ['focus', focusMode ? 'Exit focus mode' : 'Enter focus mode', 'F', 'zen distraction free'],
    ['guide', 'Keyboard guide', '', 'help keyboard shortcuts'],
    ['diagnostics', 'Local diagnostics', '', 'health performance storage'],
  ]
  if (tree.byId.has(activeId)) {
    commands.push(
      ['docx', 'Export current category DOCX', '', 'word download'],
      ['child', 'Create subcategory', '', 'nested child folder'],
      ['branch', 'Export current branch ZIP', '', 'subtree archive'],
    )
  }
  if (selectedCount) commands.push(['batch', 'Batch edit selected entries', '', 'multi select modify'])

  for (const node of tree.ordered) {
    const path = pathLabel(tree, node.id)
    commands.push(['category:' + node.id, 'Open ' + path, '', 'category ' + path])
  }
  return commands.map(([id, label, shortcut, keywords]) => ({ id, label, shortcut, keywords }))
}

export function findCommands(commands, query) {
  const phrase = query.toLowerCase().trim()
  if (!phrase) return commands
  const terms = phrase.split(/\s+/)
  // Keep the original registry order within each rank.
  const groups = [[], [], [], []]
  for (const command of commands) {
    const label = command.label.toLowerCase()
    const text = label + ' ' + command.keywords.toLowerCase()
    if (!terms.every(term => text.includes(term))) continue
    if (label === phrase) groups[0].push(command)
    else if (label.startsWith(phrase)) groups[1].push(command)
    else if (label.includes(phrase)) groups[2].push(command)
    else groups[3].push(command)
  }
  return groups.flat()
}

export function shortcut(event, { dialog, focusMode, selected }) {
  if (event.defaultPrevented || event.isComposing || event.repeat) return
  const key = event.key.toLowerCase()
  if ((event.ctrlKey || event.metaKey) && key === 'k') {
    if (!dialog) return 'commands'
    return dialog === 'commands' ? 'dismiss' : 'ignore'
  }
  if (dialog || event.ctrlKey || event.metaKey || event.altKey) return
  if (key === 'escape') {
    if (focusMode) return 'focus'
    if (selected) return 'clear'
    return
  }
  const field = event.target
  if (field?.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(field?.tagName)) return
  return { n: 'log', '/': 'search', f: 'focus' }[key]
}
