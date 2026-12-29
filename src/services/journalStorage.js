import { defaults, normalizeJournal } from '../utils/journal.js'

export const currentKey = 'trace.internet.journal.v3'
export const legacyKey = 'trace.internet.journal.v1'

// Keep the exact string for comparisons. Parsing and serializing can change
// whitespace, default values and property order even when nothing was edited.
function readCopy(storage) {
  const current = storage.getItem(currentKey)
  if (current !== null) return { key: currentKey, raw: current }
  const legacy = storage.getItem(legacyKey)
  if (legacy !== null) return { key: legacyKey, raw: legacy }
  return { key: currentKey, raw: null }
}

function sameCopy(a, b) {
  return a?.key === b.key && a.raw === b.raw
}

function load(access) {
  let source
  try {
    source = readCopy(access())
  } catch {
    return { ...normalizeJournal(defaults()), source: null, problem: 'unavailable' }
  }
  try {
    const data = source.raw === null ? defaults() : JSON.parse(source.raw)
    if (data?.version != null && ![1, 2, 3].includes(data.version)) {
      throw new Error('Unsupported journal version.')
    }
    return { ...normalizeJournal(data), source }
  } catch {
    return { ...normalizeJournal(defaults()), source, block: 'unreadable' }
  }
}

function writeProblem(error) {
  return error?.name === 'QuotaExceededError' ? 'quota' : 'unavailable'
}

// One in-memory session per tab. React subscribes to snapshots, while writes
// happen only in response to a user action, including under Strict Mode.
export function createJournalSession({
  access = () => window.localStorage,
  locks,
} = {}) {
  let state = { ...load(access), dirty: false, saving: false }
  const listeners = new Set()

  function publish(next) {
    state = next
    for (const listener of listeners) listener()
  }

  function conflict(copy, saving = false) {
    publish({ ...state, block: 'conflict', external: copy, problem: null, saving })
  }

  function storageChanged(event) {
    if (event.key !== null && event.key !== currentKey && event.key !== legacyKey) return
    try {
      const storage = access()
      if (event.storageArea && event.storageArea !== storage) return
      // Check the current bytes too, since events from an earlier save can arrive late.
      const latest = readCopy(storage)
      if (!sameCopy(state.external ?? state.source, latest)) conflict(latest, state.saving)
    } catch {
      publish({ ...state, problem: 'unavailable' })
    }
  }

  function reload() {
    if (state.saving) return false
    const fresh = load(access)
    if (fresh.problem || fresh.block) {
      // A failed reload should never discard a recoverable in-memory journal.
      publish({
        ...state,
        problem: fresh.problem ?? 'reload',
        block: fresh.block ?? state.block,
        external: fresh.source ?? state.external,
      })
      return false
    }
    publish({ ...fresh, dirty: false, saving: false })
    return true
  }

  async function save(candidate, approvedCopy = null) {
    if (state.saving) throw new Error('A save is already in progress.')
    const normalized = normalizeJournal(candidate)
    const payload = JSON.stringify(normalized.journal)
    const expected = state.external ?? state.source
    const blocked = Boolean(state.block && !approvedCopy)
    if (approvedCopy && (!state.block || expected !== approvedCopy)) {
      throw new Error('The protected copy changed. Review the new copy before replacing it.')
    }

    publish({ ...state, ...normalized, dirty: true, saving: !blocked })
    if (blocked) return false

    function commit() {
      const storage = access()
      const current = readCopy(storage)
      // A denied initial read gives no authority to overwrite a discovered copy.
      if (expected ? !sameCopy(expected, current) : current.raw !== null) {
        conflict(current)
        return false
      }
      storage.setItem(currentKey, payload)
      const verified = readCopy(storage)
      if (verified.key !== currentKey || verified.raw !== payload) {
        conflict(verified)
        return false
      }
      publish({ ...normalized, source: verified, dirty: false, saving: false })
      return true
    }

    try {
      // Serialize cooperating TRACE tabs. The byte check still guards older V5 clients.
      const coordinator = locks === undefined ? globalThis.navigator?.locks : locks
      if (coordinator?.request) {
        return await coordinator.request(currentKey, { ifAvailable: true }, lock => {
          if (!lock) {
            publish({ ...state, saving: false, problem: 'busy' })
            return false
          }
          return commit()
        })
      }
      return commit()
    } catch (error) {
      publish({ ...state, saving: false, problem: writeProblem(error) })
      return false
    }
  }

  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    storageChanged,
    save,
    reload,
  }
}
