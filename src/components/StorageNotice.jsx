import { currentKey, legacyKey } from '../services/journalStorage.js'

const problems = {
  unavailable: 'Storage access failed. Check browser permissions or private browsing settings.',
  quota: 'The browser storage limit was reached. Free space or review site permissions, then retry.',
  busy: 'Another tab is saving. Retry when it finishes.',
  reload: 'The saved copy still cannot be read. The open journal is intact.',
}

export function storageLabel(state) {
  if (state.saving) return 'Saving…'
  if (state.dirty) return 'Unsaved changes'
  if (state.block || state.problem) return 'Saving paused'
  if (state.source.key === legacyKey) return 'Legacy journal · Original retained'
  return state.source.raw === null ? 'New journal · No saved copy yet' : 'Saved on this device'
}

function downloadOriginal(copy) {
  const link = document.createElement('a')
  const url = URL.createObjectURL(new Blob([copy.raw], { type: 'text/plain;charset=utf-8' }))
  link.href = url
  link.download = 'TRACE_protected_' + (copy.key === currentKey ? 'v3' : 'v1') + '.txt'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

export default function StorageNotice({ state, session, onBackup, onReload }) {
  const { block, problem, saving, dirty, journal } = state
  if (!block && !problem) return null
  const protectedCopy = state.external ?? state.source
  const canOverwrite = dirty || (state.source?.raw != null && block === 'conflict')

  function reload() {
    const message = 'Discard this session and load the saved copy? If storage was cleared, the journal will open empty. Back up your session first.'
    if (window.confirm(message) && session.reload()) onReload()
  }

  function overwrite() {
    const message = 'Save this session instead? This will write ' + journal.categories.length +
      ' categories and ' + journal.entries.length + ' entries to the current journal key. ' +
      'Any existing current copy will be lost. Download the protected copy first. This cannot be undone.'
    if (window.confirm(message)) session.save(journal, protectedCopy)
  }

  return (
    <section className="storage-notice" aria-label="Storage recovery">
      <div role="alert">
        {block === 'conflict' && <p>The saved journal changed in another tab or was cleared. Automatic saves are blocked.</p>}
        {block === 'unreadable' && (
          <p>The saved journal is unreadable or uses an unsupported version. Its original data is protected.</p>
        )}
        {problem && <p>{problems[problem]}</p>}
        {dirty && <p>Your changes are in this tab. Export a backup before closing or reloading.</p>}
      </div>
      <div className="recovery-actions">
        <button onClick={onBackup}>Back up this session</button>
        {block && protectedCopy?.raw != null && (
          <button onClick={() => downloadOriginal(protectedCopy)}>Download protected copy (.txt)</button>
        )}
        {dirty && !block && (
          <button disabled={saving} onClick={() => session.save(journal)}>Retry saving</button>
        )}
        {(block || !dirty) && <button disabled={saving} onClick={reload}>Reload saved copy…</button>}
        {block && canOverwrite && (
          <button className="replace" disabled={saving} onClick={overwrite}>Save this session instead…</button>
        )}
      </div>
    </section>
  )
}
