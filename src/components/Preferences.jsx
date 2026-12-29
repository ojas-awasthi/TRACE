import { useEffect, useRef, useState } from 'react'
import { normalizePrefs, assertXmlText } from '../utils/journal.js'
import { applyAccent } from '../utils/appearance.js'

export default function Preferences({ journal, onPreferences, onDismiss, onErase, saving }) {
  const dialog = useRef(null)
  const picker = useRef(null)
  const { prefs } = journal
  const [name, setName] = useState(prefs.name)
  const [accent, setAccent] = useState(prefs.accent)
  const [error, setError] = useState('')

  useEffect(() => {
    dialog.current.showModal()
  }, [])

  // Native change fires when the picker commits. Input events only preview the color.
  useEffect(() => {
    const input = picker.current
    function saveColor() {
      commit({ accent: input.value })
    }
    input.addEventListener('change', saveColor)
    return () => input.removeEventListener('change', saveColor)
  })

  function commit(changes = {}) {
    try {
      assertXmlText(name, 'Journal name')
      const next = normalizePrefs({ ...prefs, name: name.trim(), accent, ...changes })
      setName(next.name)
      setAccent(next.accent)
      onPreferences(next)
      applyAccent(document.documentElement, next.accent)
      setError('')
      return true
    } catch (error) {
      setError(error.message)
      return false
    }
  }

  function done() {
    if (commit()) dialog.current.close()
  }

  function erase() {
    const message = 'Permanently erase all ' + journal.entries.length +
      ' entries? Your categories and preferences will stay in place. Export a full ZIP first to keep a backup.'
    if (error || saving) return
    if (window.confirm(message)) {
      onErase()
      dialog.current.close()
    }
  }

  return (
    <dialog className="editor preferences" ref={dialog} aria-labelledby="prefs-heading"
      onClose={onDismiss} onCancel={event => {
        event.preventDefault()
        done()
      }}>
      <h2 id="prefs-heading">Preferences</h2>
      <p>Changes apply immediately. Back up your journal before clearing browser data.</p>
      <form onSubmit={event => {
        event.preventDefault()
        done()
      }}>
        <label>Journal name
          <input value={name} maxLength={Math.max(60, prefs.name.length)}
            onChange={event => setName(event.target.value)} onBlur={() => commit()} />
        </label>
        <label>Appearance
          <select value={prefs.theme} onChange={event => commit({ theme: event.target.value })}>
            <option value="system">System</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
        <div className="color-row">
          <label>Accent color
            <input ref={picker} type="color" value={accent || '#43634d'} onChange={event => {
              setAccent(event.target.value)
              applyAccent(document.documentElement, event.target.value)
            }} />
          </label>
          <button type="button" className="secondary" onClick={() => commit({ accent: '' })}>Reset</button>
        </div>
        <label>Interface density
          <select value={prefs.density} onChange={event => commit({ density: event.target.value })}>
            <option value="comfortable">Comfortable</option>
            <option value="compact">Compact</option>
          </select>
        </label>
        {error && (
          <p role="alert">
            {error} <button type="button" className="secondary" onClick={() => {
              setName(prefs.name)
              setError('')
            }}>Revert name</button>
          </p>
        )}
        <footer className="editor-actions">
          <button type="button" className="danger" disabled={saving || Boolean(error) || !journal.entries.length}
            onClick={erase}>Erase all entries</button>
          <button className="primary" type="submit">Done</button>
        </footer>
      </form>
    </dialog>
  )
}
