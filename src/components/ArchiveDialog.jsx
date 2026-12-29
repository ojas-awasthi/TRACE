import { useEffect, useRef, useState } from 'react'
import { cleanFilename, exportArchive, parseArchive } from '../utils/archive.js'
import { limits } from '../utils/zip.js'
import { previewImport } from '../utils/importPreview.js'
import { pathLabel } from '../utils/categories.js'
import { localDay } from '../utils/entries.js'
import '../styles/archive.css'

const scopes = {
  journal: 'Full journal ZIP',
  branch: 'Category branch ZIP',
  category: 'Category DOCX',
  'merge-only': 'ZIP of category documents',
}

function download(bytes, name, isWord) {
  const type = isWord
    ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    : 'application/zip'
  const url = URL.createObjectURL(new Blob([bytes], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

function ImportPreview({ preview, onApply, saving }) {
  const { scope, categories, merge, replace, entries, documents } = preview
  return (
    <section className="preview" aria-label="Import preview">
      <h3>{scopes[scope]}</h3>
      <strong>{preview.path}</strong>
      <p>
        Documents: {documents} · Categories including ancestors: {categories.length} · Entries: {entries.toLocaleString()}
      </p>
      {preview.legacy && <p>Legacy ZIP. This format cannot verify whether all documents are present.</p>}
      <ul aria-label="Incoming category tree" tabIndex={0}>
        {categories.map(category => (
          <li key={category.id} style={{ paddingLeft: Math.min(category.depth, 8) * 15 }}>
            <strong>{category.name}</strong> · {category.direct} direct
            {!merge.error && <small>{category.target ? 'Matches ' + category.target : 'New category'}</small>}
          </li>
        ))}
      </ul>
      <h3>Merge preview</h3>
      {merge.error ? <p role="alert">{merge.error}</p> : (
        <>
          <p>New categories: {merge.added} · Additional fields: {merge.fields} · New entries: {merge.newEntries}</p>
          <p>Skipped entry IDs: {merge.skipped}. Local preferences and category locations would stay in place.</p>
          <button className="archive-button" disabled={saving} onClick={() => onApply('merge')}>
            Merge into journal…
          </button>
        </>
      )}
      {replace ? (
        <>
          <h3>Replacement preview</h3>
          {replace.error ? <p>{replace.error}</p> : (
            <>
              <p>
                Target: <strong>{replace.target}</strong>. Local entry count would change from {replace.removed} to {entries}.
                {scope === 'category'
                  ? ' Only the category metadata and direct entries would change. Children stay in place.'
                  : ' The whole category tree would be replaced.'}
                {preview.hasPreferences && ' Archived preferences would be restored.'}
              </p>
              <button className="replace" disabled={saving} onClick={() => onApply('replace')}>
                {scope === 'category' ? 'Replace matching category…' : 'Replace entire journal…'}
              </button>
            </>
          )}
        </>
      ) : <p>This archive supports merging only.</p>}
    </section>
  )
}

export default function ArchiveDialog({ journal, tree, categoryId, initialExport, state, onImport, onDismiss }) {
  const dialog = useRef(null)
  const active = useRef(null)
  const [selected, setSelected] = useState(categoryId ?? tree.ordered[0].id)
  const [progress, setProgress] = useState(null)
  const [pending, setPending] = useState(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    dialog.current.showModal()
    // Strict Mode mounts effects twice. Only the still-open dialog may start a download.
    let cancelled = false
    if (initialExport) {
      queueMicrotask(() => {
        if (!cancelled) exportFile(initialExport)
      })
    }
    return () => {
      cancelled = true
      active.current?.abort()
    }
  }, [])

  async function transfer(operation) {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    const job = { signal: controller.signal, progress: setProgress }
    setProgress({ message: 'Preparing file…', step: 0, total: 1 })
    setPending(null)
    setError('')
    setMessage('')
    try {
      await operation(job)
    } catch (problem) {
      if (job.signal.aborted) setMessage('Transfer cancelled.')
      else setError(problem.message || 'Unable to process this archive. Choose another file.')
    } finally {
      active.current = null
      setProgress(null)
    }
  }

  function exportFile(scope) {
    transfer(async job => {
      const bytes = await exportArchive(journal, scope, selected, job)
      job.signal.throwIfAborted()
      const name = cleanFilename(tree.byId.get(selected).name)
      let prefix = 'TRACE_Archive'
      if (scope === 'branch') prefix = 'TRACE_Branch_' + name
      if (scope === 'category') prefix = 'TRACE_' + name
      const isWord = scope === 'category'
      download(bytes, prefix + '_' + localDay(new Date()) + (isWord ? '.docx' : '.zip'), isWord)
      setMessage('Download prepared.')
    })
  }

  function inspectFile(event) {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return
    transfer(async job => {
      const kind = file.name.split('.').at(-1).toLowerCase()
      if (!/\.(zip|docx)$/i.test(file.name)) throw new Error('Select a ZIP or DOCX file.')
      const cap = kind === 'zip' ? limits.zipBytes : limits.docxBytes
      if (file.size > cap) throw new Error('File exceeds the allowed size.')
      const bytes = new Uint8Array(await file.arrayBuffer())
      job.signal.throwIfAborted()
      const incoming = await parseArchive(bytes, kind, journal.prefs, job)
      job.signal.throwIfAborted()
      setPending({ incoming, preview: previewImport(journal, incoming), base: journal })
    })
  }

  function apply(mode) {
    if (!pending || active.current || state.saving) return
    if (pending.base !== journal) {
      setError('The open journal changed. Review the file again.')
      return
    }
    const { preview, incoming } = pending
    let question
    if (mode === 'merge') {
      const { added, newEntries, skipped, fields } = preview.merge
      question = 'Merge into this session? New categories: ' + added + '. Additional fields: ' +
        fields + '. New entries: ' + newEntries + '. Skipped duplicate IDs: ' + skipped + '.'
    } else if (preview.scope === 'category') {
      question = 'Replace the metadata and ' + preview.replace.removed + ' direct entries in “' +
        preview.replace.target + '” with the DOCX contents? Children and other categories stay in place.'
    } else {
      question = 'Replace the entire journal, including ' + journal.categories.length +
        ' categories and ' + journal.entries.length + ' entries, with this ZIP?' +
        (preview.hasPreferences ? ' This also restores the archived preferences.' : '') +
        (preview.legacy ? ' This legacy ZIP cannot prove completeness.' : '')
    }
    if (mode === 'replace') question += ' This cannot be undone. Back up your journal first.'
    if (state.block || state.problem) question += ' Browser saving is blocked or unavailable. Keep a session backup.'
    if (!window.confirm(question)) return

    try {
      onImport(incoming, mode)
      dialog.current.close()
    } catch (problem) {
      setError(problem.message)
    }
  }

  function dismiss() {
    if (active.current) active.current.abort()
    else dialog.current.close()
  }

  return (
    <dialog className="archive" ref={dialog} aria-labelledby="archive-title" onClose={onDismiss}
      onCancel={event => {
        event.preventDefault()
        dismiss()
      }}>
      <button className="close" onClick={dismiss}>{progress ? 'Cancel transfer' : 'Close'}</button>
      <h2 id="archive-title">Import / export</h2>
      <p>Files stay on this device. Previewing a file leaves the journal unchanged. Export a backup before replacing data.</p>
      {progress ? (
        <div role="status">
          <p>{progress.message}</p>
          <progress value={progress.step} max={progress.total} aria-label="Transfer progress" />
        </div>
      ) : (
        <>
          <h3>Import preview</h3>
          <label>TRACE ZIP or category DOCX
            <input type="file" accept=".zip,.docx" onChange={inspectFile} />
          </label>
          {error && <p role="alert">{error}</p>}
          {message && <p role="status">{message}</p>}
          {pending ? (
            <>
              <ImportPreview preview={pending.preview} onApply={apply} saving={state.saving} />
              <button className="archive-button" onClick={() => { setPending(null); setError('') }}>Discard preview</button>
            </>
          ) : (
            <section className="exports">
              <h3>Export</h3>
              <button onClick={() => exportFile('journal')}>Full journal ZIP</button>
              <label>Category
                <select value={selected} onChange={event => setSelected(event.target.value)}>
                  {tree.ordered.map(node => (
                    <option key={node.id} value={node.id}>{pathLabel(tree, node.id)}</option>
                  ))}
                </select>
              </label>
              <button onClick={() => exportFile('branch')}>Branch ZIP</button>
              <button onClick={() => exportFile('category')}>Category DOCX</button>
              <small>Branch ZIP includes subcategories. DOCX includes direct entries only.</small>
            </section>
          )}
        </>
      )}
    </dialog>
  )
}
