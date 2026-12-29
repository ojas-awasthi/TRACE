import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { commandsFor, findCommands } from '../utils/commands.js'
import { storageLabel } from './StorageNotice.jsx'
import { rawDecoder } from '../utils/zip.js'

function Palette({ tree, activeId, selectionSize, focusMode, onRun }) {
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const current = useRef(null)
  const commands = useMemo(
    () => commandsFor(tree, activeId, selectionSize, focusMode),
    [tree, activeId, selectionSize, focusMode],
  )
  const results = useMemo(() => findCommands(commands, query), [commands, query])
  const active = results[cursor]

  useLayoutEffect(() => {
    current.current?.scrollIntoView({ block: 'nearest' })
  }, [cursor, results])

  function handleKey(event) {
    if (event.nativeEvent.isComposing || !active) return
    if (event.key === 'Enter') {
      event.preventDefault()
      onRun(active.id)
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      setCursor(Math.max(0, Math.min(results.length - 1, cursor + step)))
    }
  }

  return (
    <>
      <input type="text" role="combobox" aria-label="Search commands" aria-autocomplete="list"
        aria-controls="command-options" aria-expanded="true" autoComplete="off"
        aria-activedescendant={active ? 'command-' + cursor : undefined}
        placeholder="Type a command or category…" value={query}
        onKeyDown={handleKey} onChange={event => {
          setQuery(event.target.value)
          setCursor(0)
        }} />
      <div id="command-options" role="listbox" aria-label="Available commands">
        {results.map(({ id, label, shortcut }, index) => (
          <button key={id} id={'command-' + index} type="button" role="option"
            ref={index === cursor ? current : null} tabIndex={-1}
            aria-selected={index === cursor} aria-label={label} onClick={() => onRun(id)}>
            {label}{shortcut && <kbd>{shortcut}</kbd>}
          </button>
        ))}
      </div>
      <p role="status" className={active ? 'sr-only' : undefined}>
        {active ? active.label + ' · ' + results.length + ' commands' : 'No matching commands.'}
      </p>
      <p>↑ ↓ navigate · Enter run · Escape close</p>
    </>
  )
}

const guide = [
  ['Log a new item', 'N'], ['Search entries', '/'], ['Command palette', 'Ctrl / Cmd + K'],
  ['Toggle focus mode', 'F'], ['Close dialog, exit focus or clear selection', 'Esc'],
  ['Move between controls', 'Tab / Shift + Tab'], ['Run focused command', 'Enter / Space'],
]

function Guide() {
  return (
    <>
      <dl>{guide.map(([action, keys]) => (
        <div key={action}><dt>{action}</dt><dd><kbd>{keys}</kbd></dd></div>
      ))}</dl>
      <p>Single-letter and slash shortcuts pause while typing. Escape handles the dialog first, then focus mode, then selection.</p>
    </>
  )
}

function Diagnostics({ state, preparation }) {
  const { journal } = state
  const bytes = new Blob([JSON.stringify(journal)]).size
  const native = Boolean(rawDecoder())
  return (
    <>
      <dl>
        <div><dt>Serialized journal size</dt><dd>{bytes.toLocaleString()} B</dd></div>
        <div><dt>Last results preparation</dt><dd>{preparation.toFixed(1)} ms</dd></div>
        <div><dt>Total entries / page size</dt><dd>{journal.entries.length.toLocaleString()} / {journal.prefs.pageSize}</dd></div>
        <div><dt>Compressed ZIP support</dt><dd>{native ? 'Native raw DEFLATE + local fallback' : 'Local DEFLATE fallback'}</dd></div>
        <div><dt>Browser storage</dt><dd>{storageLabel(state)}</dd></div>
      </dl>
      {(state.dirty || state.block || state.problem) && <p role="alert">Back up this session before reloading or closing.</p>}
      <p>Size covers the current journal as UTF-8 JSON. Timing covers filtering, sorting and pagination, excluding browser paint. These measurements stay in this tab.</p>
    </>
  )
}

const titles = { commands: 'Command palette', guide: 'Keyboard guide', diagnostics: 'Local diagnostics' }

export default function Commands({ kind, state, preparation, onDismiss, onRun, ...context }) {
  const dialog = useRef(null)
  useLayoutEffect(() => {
    const element = dialog.current
    element.showModal()
    return () => element.close()
  }, [])

  return (
    <dialog className="commands" ref={dialog} aria-labelledby="command-title" onCancel={event => {
      event.preventDefault()
      onDismiss()
    }}>
      <h2 id="command-title">{titles[kind]}</h2>
      {kind === 'commands' && <Palette {...context} onRun={id => {
        dialog.current.close()
        onRun(id)
      }} />}
      {kind === 'guide' && <Guide />}
      {kind === 'diagnostics' && <Diagnostics state={state} preparation={preparation} />}
      <footer className="editor-actions">
        <button className="secondary" onClick={onDismiss}>{kind === 'commands' ? 'Close' : 'Done'}</button>
      </footer>
    </dialog>
  )
}
