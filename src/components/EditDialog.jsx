import { useEffect, useRef, useState } from 'react'
import { pathLabel } from '../utils/categories.js'

export function CategoryOptions({ tree, exclude = new Set() }) {
  return tree.ordered.filter(node => !exclude.has(node.id)).map(node => (
    <option key={node.id} value={node.id}>{pathLabel(tree, node.id)}</option>
  ))
}

export function StatusOptions({ statuses }) {
  return statuses.map(status => <option key={status}>{status}</option>)
}

export default function EditDialog({
  title, onDismiss, onSave, submitText, onDelete, deleteText, children, saving,
}) {
  const dialog = useRef(null)
  const errorBox = useRef(null)
  const [dirty, setDirty] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const element = dialog.current
    const trigger = document.activeElement
    element.showModal()
    element.querySelector('input, select, textarea')?.focus()
    return () => {
      element.close()
      if (trigger?.isConnected) trigger.focus({ preventScroll: true })
      else document.getElementById('journal')?.focus({ preventScroll: true })
    }
  }, [])

  useEffect(() => {
    if (!dirty) return
    function warn(event) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  function cancel() {
    if (!dirty || window.confirm('Discard your unsaved changes?')) onDismiss()
  }

  function run(action) {
    try {
      action()
    } catch (error) {
      setError(error.message)
      errorBox.current.focus()
    }
  }

  return (
    <dialog className="editor" ref={dialog} aria-labelledby="editor-title" onCancel={event => {
      event.preventDefault()
      cancel()
    }}>
      <h2 id="editor-title">{title}</h2>
      <form onChange={() => setDirty(true)} onSubmit={event => {
        event.preventDefault()
        run(onSave)
      }}>
        {children}
        <p role="alert" tabIndex={-1} ref={errorBox}>{error}</p>
        <footer className="editor-actions">
          {onDelete && <button className="danger" type="button" disabled={saving}
            onClick={() => run(onDelete)}>{deleteText}</button>}
          <button className="secondary" type="button" onClick={cancel}>Cancel</button>
          <button className="primary" type="submit" disabled={saving}>{submitText}</button>
        </footer>
      </form>
    </dialog>
  )
}
