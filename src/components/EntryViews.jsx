import { useEffect, useRef, useState } from 'react'
import { pathLabel } from '../utils/categories.js'
import { formatDate, formatDuration, safeURL } from '../utils/entries.js'

function EntryTitle({ entry, onOpen, onTag, onEdit, onFavorite, saving, selected, onSelect }) {
  const url = safeURL(entry.url)
  return (
    <div className="entry-title">
      <div className="entry-controls">
        <input type="checkbox" aria-label={'Select ' + entry.title} checked={selected}
          onChange={() => onSelect(entry.id)} />
        <button className="favorite" disabled={saving} aria-pressed={entry.favorite}
          aria-label={(entry.favorite ? 'Remove favorite ' : 'Add favorite ') + entry.title}
          onClick={() => onFavorite(entry.id)}>{entry.favorite ? '★' : '☆'}</button>
        <button className="title-link" onClick={() => onEdit(entry)}>{entry.title}</button>
        <button className="more" onClick={() => onEdit(entry)} aria-label={'Edit ' + entry.title}>⋯</button>
      </div>
      <button className="details-button" onClick={() => onOpen(entry)}>Details</button>
      {url && (
        <a href={url} target="_blank" rel="noopener noreferrer" aria-label={'Open source for ' + entry.title}>↗</a>
      )}
      {entry.creator && <small>{entry.creator}</small>}
      {entry.tags.map(tag => (
        <button className="tag" key={tag} onClick={() => onTag(tag)}>{tag}</button>
      ))}
    </div>
  )
}

function EntryDetails({ entry, tree, onClose }) {
  const dialog = useRef(null)
  const url = safeURL(entry.url)
  useEffect(() => {
    dialog.current.showModal()
  }, [])

  return (
    <dialog ref={dialog} aria-labelledby="entry-title" onClose={onClose}>
      <button className="close" onClick={() => dialog.current.close()}>Close</button>
      <h2 id="entry-title">{entry.title}</h2>
      <p>{pathLabel(tree, entry.category)}</p>
      {url && <a href={url} target="_blank" rel="noopener noreferrer">Open source ↗</a>}
      <dl>
        {Object.entries({
          Creator: entry.creator,
          Date: formatDate(entry.date),
          Status: entry.status,
          Duration: entry.duration ? formatDuration(entry.duration) : '',
          Rating: entry.rating ? entry.rating + '/5' : '',
          Tags: entry.tags.join(', '),
          Notes: entry.notes,
          Takeaways: entry.takeaways,
        }).map(([label, value]) => value && (
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
        ))}
        {Object.entries(entry.custom).map(([key, value]) => (
          <div key={key}><dt>{key}</dt><dd>{value}</dd></div>
        ))}
      </dl>
    </dialog>
  )
}

export default function EntryViews({ items, tree, view, onTag, selectedIds, onSelect, onEdit, onFavorite, saving }) {
  const [selected, setSelected] = useState(null)

  function renderItem(entry) {
    const category = tree.byId.get(entry.category)
    const checked = selectedIds.has(entry.id)
    const title = (
      <EntryTitle entry={entry} onOpen={setSelected} onTag={onTag} onEdit={onEdit}
        onFavorite={onFavorite} saving={saving} selected={checked} onSelect={onSelect} />
    )
    const label = (
      <span className="category-label" title={pathLabel(tree, category.id)}>
        <span style={{ color: category.color }} aria-hidden="true">{category.icon}</span> {category.name}
      </span>
    )
    const status = <span className="status" data-status={entry.status}>{entry.status}</span>
    const date = <time dateTime={entry.date}>{formatDate(entry.date)}</time>
    const duration = entry.duration ? formatDuration(entry.duration) : '—'
    const rating = entry.rating ? '★ ' + entry.rating + '/5' : '—'

    if (view === 'list') {
      return (
        <tr key={entry.id} data-selected={checked}>
          <td>{title}</td><td>{label}</td><td>{date}</td>
          <td>{status}</td><td>{duration}</td><td>{rating}</td>
        </tr>
      )
    }
    if (view === 'timeline') {
      return <article key={entry.id} data-selected={checked}>{title}{label}{status}</article>
    }
    return (
      <article key={entry.id} data-selected={checked}>
        <div>{label} {status}</div>
        {title}
        {(entry.notes || entry.takeaways) && <p>{entry.notes || entry.takeaways}</p>}
        <footer>{date} · {duration} · {rating}</footer>
      </article>
    )
  }

  let results
  if (view === 'list') {
    results = (
      <div className="table-scroll" tabIndex={0} role="region" aria-label="Entry list">
        <table>
          <thead>
            <tr>
              {['Title / source', 'Category', 'Date', 'Status', 'Time', 'Rating'].map(name => (
                <th scope="col" key={name}>{name}</th>
              ))}
            </tr>
          </thead>
          <tbody>{items.map(renderItem)}</tbody>
        </table>
      </div>
    )
  } else if (view === 'timeline') {
    const days = new Map()
    for (const entry of items) {
      if (!days.has(entry.date)) days.set(entry.date, [])
      days.get(entry.date).push(entry)
    }
    results = (
      <div className="timeline">
        {[...days].map(([date, entries]) => (
          <section key={date}>
            <h3><time dateTime={date}>{formatDate(date)}</time></h3>
            {entries.map(renderItem)}
          </section>
        ))}
      </div>
    )
  } else {
    results = <div className="cards">{items.map(renderItem)}</div>
  }

  return (
    <>
      {results}
      {selected && <EntryDetails entry={selected} tree={tree} onClose={() => setSelected(null)} />}
    </>
  )
}
