import { useState } from 'react'
import { entryDraft, customDraft, saveEntry, removeEntries } from '../utils/edits.js'
import { statuses } from '../utils/journal.js'
import EditDialog, { CategoryOptions, StatusOptions } from './EditDialog.jsx'

export default function EntryForm({ journal, tree, activeId, today, entry, onSave, onDismiss, saving }) {
  const [draft, setDraft] = useState(() => {
    const initial = tree.byId.get(entry?.category ?? activeId) ?? journal.categories[0]
    return entryDraft(initial, today, entry)
  })

  function change(event) {
    const { name, value, checked, type } = event.target
    if (name === 'category') {
      const custom = customDraft(tree.byId.get(value), draft.custom)
      setDraft({ ...draft, category: value, custom })
    } else {
      setDraft({ ...draft, [name]: type === 'checkbox' ? checked : value })
    }
  }

  function deleteEntry() {
    if (window.confirm('Permanently delete “' + entry.title + '”?')) {
      onSave(removeEntries(journal, new Set([entry.id])), 'Entry deleted.')
    }
  }

  const category = tree.byId.get(draft.category)
  const fields = [...new Set([...category.fields, ...Object.keys(draft.custom)])]

  return (
    <EditDialog title={entry ? 'Edit entry' : 'Log a new item'} onDismiss={onDismiss} saving={saving}
      onSave={() => onSave(saveEntry(journal, draft, entry), entry ? 'Entry updated.' : 'Entry logged.')}
      onDelete={entry && deleteEntry} deleteText="Delete entry"
      submitText={entry ? 'Save changes' : 'Save entry'}>
      <div className="fields">
        <label className="wide">Title *
          <input name="title" required autoComplete="off" maxLength={Math.max(400, entry?.title.length ?? 0)}
            placeholder="What did you consume?" value={draft.title} onChange={change} />
        </label>
        <label>Category
          <select name="category" value={draft.category} onChange={change}>
            <CategoryOptions tree={tree} />
          </select>
        </label>
        <label>Status
          <select name="status" value={draft.status} onChange={change}>
            <StatusOptions statuses={statuses} />
          </select>
        </label>
        <label>Source / creator
          <input name="creator" value={draft.creator} onChange={change}
            maxLength={Math.max(300, entry?.creator.length ?? 0)} />
        </label>
        <label>Source link
          <input name="url" value={draft.url} onChange={change} inputMode="url"
            maxLength={Math.max(4000, entry?.url.length ?? 0)} placeholder="https://…" />
        </label>
        <label>Date *
          <input name="date" type="date" required value={draft.date} onChange={change} />
        </label>
        <label>Time spent (minutes)
          <input type="number" name="duration" min="0" max="100000" step="any"
            placeholder="Optional" value={draft.duration} onChange={change} />
        </label>
        <label>Your rating
          <select name="rating" value={draft.rating} onChange={change}>
            <option value="0">Unrated</option>
            {[1, 2, 3, 4, 5].map(number => (
              <option key={number} value={number}>{'★'.repeat(number)} · {number}/5</option>
            ))}
          </select>
        </label>
        <label>Topic tags (one per line)
          <textarea name="tags" rows="2" value={draft.tags} onChange={change} />
        </label>
        <label className="wide">Notes
          <textarea name="notes" rows="3" value={draft.notes} onChange={change}
            maxLength={Math.max(20000, entry?.notes.length ?? 0)} />
        </label>
        <label className="wide">Key takeaways
          <textarea name="takeaways" rows="3" value={draft.takeaways} onChange={change}
            maxLength={Math.max(20000, entry?.takeaways.length ?? 0)} />
        </label>
        {fields.length > 0 && <h3 className="wide">Custom details</h3>}
        {fields.map(name => (
          <label className="wide" key={name}>{name}
            <textarea rows="2" value={draft.custom[name]}
              maxLength={Math.max(20000, entry?.custom[name]?.length ?? 0)}
              onChange={event => setDraft({
                ...draft, custom: { ...draft.custom, [name]: event.target.value },
              })} />
          </label>
        ))}
        <label className="wide check">
          <input type="checkbox" name="favorite" checked={draft.favorite} onChange={change} />
          Mark as favorite
        </label>
      </div>
    </EditDialog>
  )
}
