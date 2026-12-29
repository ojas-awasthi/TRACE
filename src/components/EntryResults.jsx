import { createPortal } from 'react-dom'
import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { statuses } from '../utils/journal.js'
import { emptyFilters, filterEntries, pageParts, sortEntries } from '../utils/entries.js'
import EntryViews from './EntryViews.jsx'

const sorts = [
  ['date-desc', 'Newest'], ['date-asc', 'Oldest'], ['title', 'Title A–Z'],
  ['rating', 'Highest rated'], ['duration', 'Longest'], ['created', 'Recently logged'],
]
const periods = [['week', 'Last 7 days'], ['month', 'This month'], ['year', 'This year']]

export default function EntryResults({
  entries, tree, index, tags, today, prefs, onPreferences, journalSize, page, onPage, saving,
  searchSlot, searchRef, preparation, selected, onSelection, onBatch, onEdit, onFavorite,
}) {
  const [filters, setFilters] = useState(emptyFilters)
  const [query, setQuery] = useState('')
  const { view, sort, pageSize } = prefs
  // A pending search or a page turn can reuse the previous result order.
  const { sorted, filterMs } = useMemo(() => {
    const begin = performance.now()
    const matches = filterEntries(entries, index, filters, today)
    const sorted = sortEntries(matches, sort, view)
    return { sorted, filterMs: performance.now() - begin }
  }, [entries, index, filters, today, sort, view])
  const pageStart = performance.now()
  const { items, current, pages, start } = pageParts(sorted, page, pageSize)
  const elapsed = filterMs + performance.now() - pageStart
  useLayoutEffect(() => {
    preparation.current = elapsed
  }, [preparation, sorted, page, pageSize])

  const hasFilters = Object.values(filters).some(Boolean)
  const topics = filters.tag && !tags.includes(filters.tag) ? [...tags, filters.tag] : tags

  useEffect(() => {
    if (query === filters.search) return
    const timer = setTimeout(() => {
      setFilters(previous => ({ ...previous, search: query }))
    }, 60)
    return () => clearTimeout(timer)
  }, [query, filters.search])

  function toggleIds(ids) {
    if (query !== filters.search) return
    const next = new Set(selected)
    const remove = ids.every(id => next.has(id))
    for (const id of ids) {
      if (remove) next.delete(id)
      else next.add(id)
    }
    onSelection(next)
  }

  const pageIds = items.map(entry => entry.id)
  const visibleSelected = pageIds.filter(id => selected.has(id)).length

  function updateFilters(changes) {
    onSelection(new Set())
    setFilters(previous => ({ ...previous, search: query, ...changes }))
    onPage(0)
  }

  function handleSearch(event) {
    const value = event.target.value
    setQuery(value)
    if (journalSize <= 1000) {
      updateFilters({ search: value })
    } else {
      onSelection(new Set())
      onPage(0)
    }
  }

  function clearFilters() {
    setQuery('')
    updateFilters(emptyFilters)
  }

  function changePreference(changes) {
    onPreferences({ ...prefs, ...changes })
    if (!changes.view) onPage(0)
  }

  return (
    <section className="results" aria-labelledby="results-heading">
      {searchSlot && createPortal(
        <input ref={searchRef} aria-keyshortcuts="/" type="search" value={query} aria-label="Search entries" placeholder="Search entries…"
          onChange={handleSearch} onKeyDown={event => {
            if (event.key === 'Enter') updateFilters({})
          }} />,
        searchSlot,
      )}
      <div className="result-head">
        <h2 id="results-heading">
          Entries <small aria-live="polite">
            {sorted.length.toLocaleString()}
            {sorted.length !== entries.length && ' of ' + entries.length.toLocaleString()}
          </small>
        </h2>
        {hasFilters && <button onClick={clearFilters}>Reset filters</button>}
      </div>
      <div className="panel">
        <div className="tools">
          <select aria-label="Status" value={filters.status}
            onChange={event => updateFilters({ status: event.target.value })}>
            <option value="">All statuses</option>
            {statuses.map(status => <option key={status}>{status}</option>)}
          </select>
          <select aria-label="Topic tag" value={filters.tag}
            onChange={event => updateFilters({ tag: event.target.value })}>
            <option value="">All tags</option>
            {topics.map(tag => <option key={tag} value={tag}>{tag}</option>)}
          </select>
          <select aria-label="Minimum rating" value={filters.rating}
            onChange={event => updateFilters({ rating: event.target.value })}>
            <option value="">Any rating</option>
            {[5, 4, 3, 2, 1].map(rating => (
              <option key={rating} value={rating}>{rating}+ stars</option>
            ))}
          </select>
          <select aria-label="Date range" value={filters.period}
            onChange={event => updateFilters({ period: event.target.value })}>
            <option value="">Any date</option>
            {periods.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
          <select aria-label="Sort" value={sort} disabled={saving}
            onChange={event => changePreference({ sort: event.target.value })}>
            {sorts.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
          <div className="scope" role="group" aria-label="Display mode">
            {['list', 'cards', 'timeline'].map(mode => (
              <button key={mode} aria-pressed={view === mode} disabled={saving}
                onClick={() => changePreference({ view: mode })}>
                {mode[0].toUpperCase() + mode.slice(1)}
              </button>
            ))}
          </div>
        </div>
        {(items.length > 0 || selected.size > 0) && (
          <div className="selection-bar">
            <span aria-live="polite">
              {selected.size ? selected.size.toLocaleString() + ' selected' : 'Select entries'}
              {selected.size > visibleSelected && ' across pages'}
            </span>
            <button disabled={!items.length || query !== filters.search} onClick={() => toggleIds(pageIds)}>
              {visibleSelected === items.length && items.length ? 'Deselect page' : 'Select page'}
            </button>
            {selected.size > 0 && (
              <>
                <button className="primary" disabled={saving} onClick={onBatch}>Batch edit</button>
                <button onClick={() => onSelection(new Set())}>Clear selection</button>
              </>
            )}
          </div>
        )}
        {items.length ? (
          <>
            <EntryViews items={items} tree={tree} view={view} onTag={tag => updateFilters({ tag })}
              selectedIds={selected} onSelect={id => toggleIds([id])} onEdit={onEdit}
              onFavorite={onFavorite} saving={saving} />
            <nav className="pager" aria-label="Entry pages">
              <span>{(start + 1).toLocaleString()}–{(start + items.length).toLocaleString()} of {sorted.length.toLocaleString()}</span>
              <label>Per page <select aria-label="Entries per page" value={pageSize} disabled={saving}
                onChange={event => changePreference({ pageSize: Number(event.target.value) })}>
                {[25, 50, 100, 200].map(size => <option key={size}>{size}</option>)}
              </select></label>
              <button disabled={!current} aria-label="Previous page" onClick={() => onPage(current - 1)}>‹</button>
              <span aria-live="polite">Page {current + 1} / {pages}</span>
              <button disabled={current === pages - 1} aria-label="Next page" onClick={() => onPage(current + 1)}>›</button>
            </nav>
          </>
        ) : (
          <div className="empty">
            <h3>{journalSize ? 'Nothing matches this view.' : 'Your journal starts here.'}</h3>
            {hasFilters && <button onClick={clearFilters}>Clear filters</button>}
          </div>
        )}
      </div>
    </section>
  )
}
