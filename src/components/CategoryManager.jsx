import { useMemo, useState } from 'react'
import { icons } from '../utils/journal.js'
import { pathLabel, subtreeIds } from '../utils/categories.js'
import { removeBranch, saveCategory, swapSiblings } from '../utils/edits.js'
import EditDialog, { CategoryOptions } from './EditDialog.jsx'

export function CategoryManager({ journal, tree, counts, onOpen, onDismiss, onMove, saving }) {
  function move(id, direction) {
    const next = swapSiblings(journal, tree, id, direction)
    if (next !== journal) onMove(next)
  }

  return (
    <EditDialog title="Manage categories" onDismiss={onDismiss}>
      <button className="primary" type="button" disabled={saving}
        onClick={() => onOpen({ kind: 'category' })}>+ Top-level category</button>
      <p>Use the arrows to reorder siblings. Edit a category to change its parent and move its entire branch.</p>
      <ul className="manager">
        {tree.ordered.map(node => {
          const { id, name } = node
          const siblings = tree.children.get(node.parentId)
          const rank = tree.siblingRank.get(id)
          const path = pathLabel(tree, id)
          return (
            <li key={id} style={{ paddingLeft: Math.min(tree.depth.get(id), 8) * 14 }}>
              <span className="glyph" aria-hidden="true" style={{ color: node.color }}>{node.icon}</span>
              <span title={path}>
                <strong>{name}</strong>
                <small>{counts.direct.get(id)} direct · {counts.branch.get(id)} in branch</small>
              </span>
              <div className="row-actions">
                <button type="button" aria-label={'Add subcategory to ' + path} disabled={saving}
                  onClick={() => onOpen({ kind: 'category', parentId: id })}>+</button>
                <button type="button" aria-label={'Move up ' + path} disabled={saving || !rank}
                  onClick={() => move(id, -1)}>↑</button>
                <button type="button" aria-label={'Move down ' + path} disabled={saving || rank === siblings.length - 1}
                  onClick={() => move(id, 1)}>↓</button>
                <button type="button" aria-label={'Edit ' + path} disabled={saving}
                  onClick={() => onOpen({ kind: 'category', category: node })}>Edit</button>
              </div>
            </li>
          )
        })}
      </ul>
      <div className="editor-actions"><button type="button" className="secondary" onClick={onDismiss}>Done</button></div>
    </EditDialog>
  )
}

export function CategoryForm({
  journal, tree, counts, activeId, category, parentId, onSave, onDismiss, saving,
}) {
  const [draft, setDraft] = useState(() => ({
    name: category?.name ?? '',
    parentId: category?.parentId ?? parentId ?? '',
    icon: category?.icon ?? '◇',
    color: category?.color ?? '#789477',
    fields: category?.fields.join('\n') ?? '',
  }))
  const blocked = useMemo(() => subtreeIds(tree, category?.id), [tree, category])
  const isBranch = blocked.size > 1

  function change(event) {
    setDraft({ ...draft, [event.target.name]: event.target.value })
  }

  function submit() {
    const result = saveCategory(journal, tree, draft, category)
    onSave(result.journal, category ? 'Category updated.' : 'Category created.', result.id)
  }

  function deleteCategory() {
    const next = removeBranch(journal, tree, category.id)
    const question = 'Permanently delete “' + pathLabel(tree, category.id) + '”, including ' +
      (blocked.size - 1) + ' descendant categories and ' + counts.branch.get(category.id) +
      ' entries? Back up your journal first. This cannot be undone.'
    if (!window.confirm(question)) return
    const focus = blocked.has(activeId) ? category.parentId ?? 'overview' : activeId
    onSave(next, isBranch ? 'Category branch deleted.' : 'Category deleted.', focus)
  }

  return (
    <EditDialog title={category ? 'Edit category' : parentId ? 'Create subcategory' : 'Create category'}
      onDismiss={onDismiss} onSave={submit} saving={saving} submitText="Save category"
      onDelete={category && deleteCategory} deleteText={isBranch ? 'Delete branch' : 'Delete category'}>
      <div className="fields">
        <label className="wide">Category name *
          <input name="name" required maxLength={Math.max(100, category?.name.length ?? 0)}
            value={draft.name} onChange={change} />
        </label>
        <label className="wide">Parent category
          <select name="parentId" value={draft.parentId} onChange={change}>
            <option value="">Top level</option>
            <CategoryOptions tree={tree} exclude={blocked} />
          </select>
        </label>
        <label>Symbol
          <select name="icon" value={draft.icon} onChange={change}>
            {icons.map(icon => <option key={icon}>{icon}</option>)}
          </select>
        </label>
        <label>Color
          <input type="color" name="color" value={draft.color} onChange={change} />
        </label>
        <label className="wide">Custom fields (one name per line)
          <textarea name="fields" rows="4" placeholder="Chapter" value={draft.fields} onChange={change} />
        </label>
      </div>
      <p>Moving a category moves its children and entries. Removing a field leaves saved entry values intact.</p>
    </EditDialog>
  )
}
