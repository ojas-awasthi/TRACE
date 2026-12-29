import { pathLabel, subtreeIds } from './categories.js'

export function scopeEntries(entries, tree, active, includeDescendants) {
  if (active === 'favorites') return entries.filter(entry => entry.favorite)
  if (active === 'queue') return entries.filter(entry => entry.status !== 'Consumed')
  if (!tree.byId.has(active)) return entries
  if (!includeDescendants) return entries.filter(entry => entry.category === active)

  const ids = subtreeIds(tree, active)
  return entries.filter(entry => ids.has(entry.category))
}

// Journal dates are local calendar days. UTC conversion can shift them by a day.
export function localDay(date, offset = 0) {
  const day = new Date(date)
  day.setDate(day.getDate() + offset)
  const month = String(day.getMonth() + 1).padStart(2, '0')
  return [day.getFullYear(), month, String(day.getDate()).padStart(2, '0')].join('-')
}

function periodStart(period, today) {
  if (period === 'week') return localDay(new Date(today + 'T12:00:00'), -6)
  if (period === 'month') return today.slice(0, 7) + '-01'
  if (period === 'year') return today.slice(0, 4) + '-01-01'
  return ''
}

export function searchIndex(entries, tree) {
  const index = new Map()
  for (const entry of entries) {
    const fields = [
      entry.title, entry.url, entry.creator, entry.notes, entry.takeaways,
      entry.tags.join(' '), pathLabel(tree, entry.category), entry.status,
      ...Object.keys(entry.custom), ...Object.values(entry.custom),
    ]
    index.set(entry.id, fields.join(' ').toLowerCase())
  }
  return index
}

export const emptyFilters = { search: '', status: '', tag: '', rating: '', period: '' }

export function filterEntries(entries, index, filters, today) {
  const { search, status, tag, rating, period } = filters
  const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const start = periodStart(period, today)

  return entries.filter(entry => {
    if (status && entry.status !== status) return false
    if (tag && !entry.tags.includes(tag)) return false
    if (rating && entry.rating < Number(rating)) return false
    if (start && (entry.date < start || entry.date > today)) return false
    return terms.every(term => index.get(entry.id).includes(term))
  })
}

export function sortEntries(entries, sort, view) {
  return [...entries].sort((a, b) => {
    // Timeline days must stay together even when sorting by a different field.
    if (view === 'timeline' && a.date !== b.date) {
      return sort === 'date-asc' ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)
    }
    let difference
    switch (sort) {
      case 'date-asc': difference = a.date.localeCompare(b.date); break
      case 'title': difference = a.title.localeCompare(b.title); break
      case 'rating': difference = b.rating - a.rating; break
      case 'duration': difference = b.duration - a.duration; break
      case 'created': return b.created.localeCompare(a.created)
      default: difference = b.date.localeCompare(a.date)
    }
    return difference || b.created.localeCompare(a.created)
  })
}

export function pageParts(entries, page, size) {
  const pages = Math.max(1, Math.ceil(entries.length / size))
  const current = Math.max(0, Math.min(page, pages - 1))
  const start = current * size
  return { current, pages, start, items: entries.slice(start, start + size) }
}

export function summarize(entries, categories, today) {
  const categoryCounts = new Map()
  const dayCounts = new Map()
  const topics = new Set()
  let consumed = 0
  let minutes = 0
  let month = 0
  for (const entry of entries) {
    categoryCounts.set(entry.category, (categoryCounts.get(entry.category) ?? 0) + 1)
    dayCounts.set(entry.date, (dayCounts.get(entry.date) ?? 0) + 1)
    for (const tag of entry.tags) topics.add(tag)
    if (entry.status === 'Consumed') {
      consumed++
      minutes += entry.duration
      if (entry.date.startsWith(today.slice(0, 7))) month++
    }
  }

  const ranked = categories
    .map(category => ({ category, count: categoryCounts.get(category.id) ?? 0 }))
    .filter(row => row.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 6)

  const end = new Date(today + 'T12:00:00')
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = localDay(end, i - 6)
    return { date, count: dayCounts.get(date) ?? 0 }
  })

  return {
    total: entries.length, consumed, month, minutes, ranked, days,
    tags: [...topics].sort((a, b) => a.localeCompare(b)),
  }
}

const dateFormatter = new Intl.DateTimeFormat(undefined, {
  day: 'numeric', month: 'short', year: 'numeric',
})

export function formatDate(date) {
  return dateFormatter.format(new Date(date + 'T12:00:00'))
}

export function formatDuration(minutes) {
  const hours = Math.floor(minutes / 60)
  const rest = Number((minutes % 60).toFixed(2))
  if (!hours) return rest + 'm'
  return hours + 'h' + (rest ? ' ' + rest + 'm' : '')
}

export function safeURL(value) {
  try {
    const url = new URL(value)
    return ['https:', 'http:'].includes(url.protocol) ? url.href : ''
  } catch {
    return ''
  }
}
