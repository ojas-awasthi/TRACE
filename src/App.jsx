import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import CategoryNav from './components/CategoryNav.jsx'
import ArchiveDialog from './components/ArchiveDialog.jsx'
import EntryResults from './components/EntryResults.jsx'
import Analytics, { Summary } from './components/Analytics.jsx'
import { createJournalSession } from './services/journalStorage.js'
import StorageNotice, { storageLabel } from './components/StorageNotice.jsx'
import { prepareImport } from './utils/importPreview.js'
import { categoryCounts } from './utils/categories.js'
import { localDay, scopeEntries, searchIndex, summarize } from './utils/entries.js'
import EntryForm from './components/EntryForm.jsx'
import BatchForm from './components/BatchForm.jsx'
import Preferences from './components/Preferences.jsx'
import { CategoryManager, CategoryForm } from './components/CategoryManager.jsx'
import { toggleFavorite } from './utils/edits.js'
import { applyAccent } from './utils/appearance.js'
import './styles/entries.css'
import './styles/editors.css'
import Commands from './components/Commands.jsx'
import { shortcut } from './utils/commands.js'
import './styles/commands.css'

const views = [
  ['overview', 'Overview'],
  ['all', 'All entries'],
  ['favorites', 'Favorites'],
  ['queue', 'Watch / read later'],
]

export default function App() {
  const [activeId, setActiveId] = useState('overview')
  const [navigation, setNavigation] = useState(0)
  const [includeDescendants, setIncludeDescendants] = useState(true)
  const [page, setPage] = useState(0)
  const [session] = useState(() => createJournalSession())
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot)
  const { journal, tree } = state
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [focusMode, setFocusMode] = useState(false)
  const search = useRef(null)
  const [searchSlot, setSearchSlot] = useState(null)
  const roots = useRef(null)
  const preparation = useRef(0)
  const [editor, setEditor] = useState(null)
  const [selected, setSelected] = useState(() => new Set())
  const [notice, setNotice] = useState('')
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 4500)
    return () => clearTimeout(timer)
  }, [notice])

  const counts = useMemo(() => categoryCounts(tree, journal.entries), [tree, journal.entries])
  const index = useMemo(() => searchIndex(journal.entries, tree), [journal.entries, tree])
  const [today, setToday] = useState(() => localDay(new Date()))
  const main = useRef(null)
  const header = useRef(null)

  useLayoutEffect(() => {
    // A wrapping toolbar changes the offset for skip links and mobile category jumps.
    const observer = new ResizeObserver(([record]) => {
      const height = record.target.offsetHeight
      document.documentElement.style.setProperty('--header-height', height + 'px')
    })
    observer.observe(header.current)
    return () => {
      observer.disconnect()
      document.documentElement.style.removeProperty('--header-height')
    }
  }, [])

  useEffect(() => {
    const timer = setInterval(() => setToday(localDay(new Date())), 60000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    window.addEventListener('storage', session.storageChanged)
    return () => window.removeEventListener('storage', session.storageChanged)
  }, [session])

  useEffect(() => {
    if (!state.dirty) return
    function warn(event) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [state.dirty])

  const { theme, accent, density } = journal.prefs
  useLayoutEffect(() => {
    const system = window.matchMedia('(prefers-color-scheme: dark)')
    function apply() {
      const root = document.documentElement
      root.dataset.theme = theme === 'system' ? (system.matches ? 'dark' : 'light') : theme
      root.dataset.density = density
      applyAccent(root, accent)
    }
    apply()
    if (theme !== 'system') return
    system.addEventListener('change', apply)
    return () => system.removeEventListener('change', apply)
  }, [theme, accent, density])

  const category = tree.byId.get(activeId)
  const children = tree.children.get(activeId) ?? []
  const path = tree.paths.get(activeId) ?? []
  const direct = counts.direct.get(activeId)
  const total = counts.branch.get(activeId)
  const entries = useMemo(
    () => scopeEntries(journal.entries, tree, activeId, includeDescendants),
    [journal.entries, tree, activeId, includeDescendants],
  )
  const summary = useMemo(() => summarize(entries, journal.categories, today), [entries, journal.categories, today])
  const heading = category?.name ?? views.find(([id]) => id === activeId)?.[1] ?? 'Overview'

  function changeScope(include) {
    setSelected(new Set())
    setIncludeDescendants(include)
    setPage(0)
  }

  function changePreferences(prefs) {
    const current = session.getSnapshot()
    if (current.saving || current.journal !== journal) return
    if (Object.keys(prefs).every(key => prefs[key] === journal.prefs[key])) return
    setNotice('')
    session.save({ ...journal, prefs })
  }

  function saveChanges(candidate, message, focus) {
    const current = session.getSnapshot()
    if (current.saving || current.journal !== journal) {
      throw new Error('The open journal changed. Review your changes and try again.')
    }
    session.save(candidate)
    if (focus) navigate(focus)
    setNotice(message ?? '')
  }

  function dismissEditor() {
    setEditor(null)
  }

  function finishEntry(candidate, message) {
    saveChanges(candidate, message)
    dismissEditor()
    const ids = new Set(candidate.entries.map(item => item.id))
    setSelected(new Set([...selected].filter(id => ids.has(id))))
  }

  function finishBatch(candidate, message) {
    saveChanges(candidate, message)
    dismissEditor()
    setSelected(new Set())
    setPage(0)
  }

  function importJournal(incoming, mode) {
    const current = session.getSnapshot()
    if (current.saving || current.journal !== journal) {
      throw new Error('The journal changed. Review the preview again.')
    }
    const result = prepareImport(journal, incoming, mode)
    saveChanges(result.journal, mode === 'merge' ? 'Merge applied to this session.' : 'Replacement applied to this session.', result.focus)
  }

  function navigate(id) {
    setNotice('')
    // Reopening the current view also clears its filters and page in V5.
    setNavigation(previous => previous + 1)
    setActiveId(id)
    changeScope(true)
    main.current.focus({ preventScroll: true })
    if (tree.byId.has(id) && window.matchMedia('(max-width: 700px)').matches) {
      main.current.scrollIntoView()
    } else {
      window.scrollTo(0, 0)
    }
  }

  function runCommand(id) {
    dismissEditor()
    if (id === 'dismiss') return
    if (id === 'clear') return setSelected(new Set())
    if (id === 'log') return setEditor({ kind: 'entry' })
    if (id === 'search') return search.current.focus()
    if (id === 'archive') return setArchiveOpen(true)
    if (id === 'branch' || id === 'docx') {
      return setArchiveOpen(id === 'docx' ? 'category' : 'branch')
    }
    if (id === 'child') return setEditor({ kind: 'category', parentId: activeId })
    if (id === 'focus') {
      setFocusMode(!focusMode)
      setNotice(focusMode ? 'Focus mode exited.' : 'Focus mode enabled. Escape to exit.')
      if (focusMode) search.current.focus()
      else main.current.focus({ preventScroll: true })
      return
    }
    if (id.startsWith('category:')) return navigate(id.slice('category:'.length))
    if (views.some(([key]) => key === id)) return navigate(id)
    setEditor({ kind: id })
  }

  useEffect(() => {
    function handleKey(event) {
      // Native dialogs include details and transfer previews owned by child components.
      const dialog = document.querySelector('dialog[open]') ? editor?.kind ?? 'modal' : null
      const id = shortcut(event, { dialog, focusMode, selected: selected.size })
      if (!id) return
      event.preventDefault()
      if (id !== 'ignore') runCommand(id)
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  })

  const editorProps = { journal, tree, saving: state.saving, onDismiss: dismissEditor }

  return (
    <>
      <a className="skip" href="#journal">Skip to journal</a>
      <header ref={header} className={focusMode ? 'focused' : undefined}>
        <div className="brand">
          <span className="mark" aria-hidden="true">T</span>
          <div>
            <strong>TRACE</strong>
            <small>{journal.prefs.name}</small>
            <small role="status">{storageLabel(state)}</small>
          </div>
        </div>
        <div className="search-slot" ref={setSearchSlot} />
        <div className="journal-actions">
          <button className="secondary category-jump" aria-controls="root-list" onClick={() => {
            roots.current.focus({ preventScroll: true })
            roots.current.scrollIntoView({ block: 'start' })
          }}>Categories</button>
          <button className="secondary" aria-label="Command palette" aria-keyshortcuts="Control+k Meta+k"
            title="Command palette (Ctrl or Cmd + K)" onClick={() => runCommand('commands')}>
            <span aria-hidden="true">⌘</span> Commands
          </button>
          <button className="secondary" aria-keyshortcuts="F" aria-pressed={focusMode} onClick={() => runCommand('focus')}>
            {focusMode ? 'Exit focus' : 'Focus'}
          </button>
          <button className="primary" aria-keyshortcuts="N" disabled={state.saving} onClick={() => setEditor({ kind: 'entry' })}>
            + Log entry
          </button>
        </div>
      </header>
      <StorageNotice state={state} session={session} onBackup={() => setArchiveOpen(true)}
        onReload={() => navigate('overview')} />
      {archiveOpen && (
        <ArchiveDialog initialExport={archiveOpen === true ? null : archiveOpen} journal={journal} tree={tree} categoryId={category?.id} state={state}
          onImport={importJournal} onDismiss={() => setArchiveOpen(false)} />
      )}
      {editor?.kind === 'entry' && (
        <EntryForm {...editorProps} activeId={activeId} today={today} entry={editor.entry} onSave={finishEntry} />
      )}
      {editor?.kind === 'batch' && (
        <BatchForm {...editorProps} selected={selected} onSave={finishBatch} />
      )}
      {editor?.kind === 'manager' && (
        <CategoryManager {...editorProps} counts={counts} onOpen={setEditor} onMove={saveChanges} />
      )}
      {editor?.kind === 'category' && (
        <CategoryForm {...editorProps} counts={counts} activeId={activeId}
          parentId={editor.parentId} category={editor.category}
          onSave={(next, message, focus) => {
            saveChanges(next, message, focus)
            dismissEditor()
          }} />
      )}
      {editor?.kind === 'prefs' && (
        <Preferences journal={journal} saving={state.saving} onPreferences={changePreferences}
          onDismiss={dismissEditor}
          onErase={() => saveChanges({ ...journal, entries: [] }, 'All entries erased.', 'overview')} />
      )}
      {['commands', 'guide', 'diagnostics'].includes(editor?.kind) && (
        <Commands key={editor.kind} kind={editor.kind} state={state} tree={tree}
          activeId={activeId} selectionSize={selected.size} focusMode={focusMode}
          preparation={preparation.current} onDismiss={dismissEditor} onRun={runCommand} />
      )}
      {notice && <p className="import-notice" role="status">{notice}</p>}
      <div className="journal-navigation" hidden={focusMode}>
        <nav className="views" aria-label="Journal views">
          {views.map(([id, label]) => (
            <button key={id} aria-current={activeId === id ? 'page' : undefined}
              onClick={() => navigate(id)}>
              {label}
              {id !== 'overview' && <span>{scopeEntries(journal.entries, tree, id).length}</span>}
            </button>
          ))}
          <div className="utilities" role="group" aria-label="Journal tools">
            <button onClick={() => setEditor({ kind: 'manager' })}>Manage categories</button>
            <button onClick={() => setArchiveOpen(true)}>Import / export</button>
            <button onClick={() => setEditor({ kind: 'prefs' })}>Preferences</button>
            <button onClick={() => runCommand('guide')}>Keyboard guide</button>
            <button onClick={() => runCommand('diagnostics')}>Local diagnostics</button>
          </div>
        </nav>
        <nav ref={roots} id="root-list" tabIndex={-1} className="roots" aria-label="Top-level categories">
          {tree.children.get(null).map(root => (
            <button key={root.id} onClick={() => navigate(root.id)}
              aria-label={root.name + ' ' + counts.branch.get(root.id)}
              aria-current={path[0]?.id === root.id ? 'location' : undefined}>
              <span aria-hidden="true" style={{ color: root.color }}>{root.icon}</span>
              {root.name} <small>{counts.branch.get(root.id)}</small>
            </button>
          ))}
          <button className="add-root" aria-label="Add top-level category" onClick={() => setEditor({ kind: 'category' })}>+ Category</button>
        </nav>
      </div>
      <main id="journal" ref={main} tabIndex={-1} aria-labelledby="heading">
        {category && (
          <nav className="path" aria-label="Category path">
            <button onClick={() => navigate('overview')}>Categories</button>
            {path.slice(0, -1).map(parent => (
              <button key={parent.id} onClick={() => navigate(parent.id)}>
                {parent.name}
              </button>
            ))}
            <span aria-current="page">{category.name}</span>
          </nav>
        )}
        <div className="journal-heading">
          <h1 id="heading">{heading}</h1>
          {category && (
            <div className="journal-actions">
              <button className="primary" onClick={() => setEditor({ kind: 'category', parentId: activeId })}>
                + Subcategory
              </button>
              <button className="secondary" onClick={() => setEditor({ kind: 'category', category })}>
                Edit category
              </button>
            </div>
          )}
        </div>
        {category && (
          <p>{direct} direct · {total - direct} in descendants</p>
        )}
        {children.length > 0 && (
          <div className="scope" role="group" aria-label="Category scope">
            <button aria-pressed={includeDescendants} onClick={() => changeScope(true)}>
              Entire branch
            </button>
            <button aria-pressed={!includeDescendants} onClick={() => changeScope(false)}>
              This category only
            </button>
          </div>
        )}
        {!focusMode && <Summary summary={summary} />}
        {!focusMode && children.length > 0 && (
          <CategoryNav tree={tree} categories={children} counts={counts} onNavigate={navigate} />
        )}
        <EntryResults searchSlot={searchSlot} searchRef={search} preparation={preparation} key={navigation} entries={entries} tree={tree} index={index} saving={state.saving}
          today={today} tags={summary.tags} prefs={journal.prefs} onPreferences={changePreferences}
          selected={selected} onSelection={setSelected} onBatch={() => setEditor({ kind: 'batch' })}
          onEdit={entry => setEditor({ kind: 'entry', entry })}
          onFavorite={id => saveChanges(toggleFavorite(journal, id))}
          page={page} onPage={setPage} journalSize={journal.entries.length} />
        {!focusMode && <Analytics summary={summary} onNavigate={navigate} />}
      </main>
    </>
  )
}
