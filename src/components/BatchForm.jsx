import { useState } from 'react'
import { statuses } from '../utils/journal.js'
import { batchUpdate, removeEntries } from '../utils/edits.js'
import EditDialog, { CategoryOptions, StatusOptions } from './EditDialog.jsx'

export default function BatchForm({ journal, tree, selected, onSave, onDismiss, saving }) {
  const [changes, setChanges] = useState({ status: '', category: '', favorite: '', tags: '' })
  const count = selected.size.toLocaleString()
  const label = count + (selected.size === 1 ? ' entry' : ' entries')

  function change(event) {
    setChanges({ ...changes, [event.target.name]: event.target.value })
  }

  function remove() {
    if (window.confirm('Permanently delete ' + label + ' selected across all pages?')) {
      onSave(removeEntries(journal, selected), 'Deleted ' + label + '.')
    }
  }

  return (
    <EditDialog title={'Batch edit ' + label} onDismiss={onDismiss} saving={saving}
      submitText="Apply changes" deleteText="Delete selected" onDelete={remove}
      onSave={() => onSave(batchUpdate(journal, selected, changes), 'Updated ' + label + '.')}>
      <div className="fields">
        <label>Change status
          <select name="status" value={changes.status} onChange={change}>
            <option value="">Keep unchanged</option>
            <StatusOptions statuses={statuses} />
          </select>
        </label>
        <label>Move to category
          <select name="category" value={changes.category} onChange={change}>
            <option value="">Keep unchanged</option>
            <CategoryOptions tree={tree} />
          </select>
        </label>
        <label>Favorite
          <select name="favorite" value={changes.favorite} onChange={change}>
            <option value="">Keep unchanged</option>
            <option value="yes">Mark favorite</option>
            <option value="no">Remove favorite</option>
          </select>
        </label>
        <label className="wide">Add tags (one per line)
          <textarea name="tags" rows="3" value={changes.tags} onChange={change} />
        </label>
      </div>
      <p>Only the chosen fields change. Existing custom values and notes stay with each entry.</p>
    </EditDialog>
  )
}
