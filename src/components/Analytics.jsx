import { formatDate, formatDuration } from '../utils/entries.js'

export function Summary({ summary }) {
  const { total, consumed, month, minutes, tags } = summary
  return (
    <dl className="metrics" aria-label="Scope totals">
      {[
        ['Logged items', total.toLocaleString(), 'Across this view'],
        ['Consumed', consumed.toLocaleString(), month + ' this month'],
        ['Time invested', formatDuration(minutes), 'Completed items'],
        ['Topics', tags.length.toLocaleString(), 'Distinct tags'],
      ].map(([label, value, detail]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}<small>{detail}</small></dd>
        </div>
      ))}
    </dl>
  )
}

export default function Analytics({ summary, onNavigate }) {
  const { total, ranked, days } = summary
  const peak = Math.max(1, ...days.map(day => day.count))
  return (
    <aside className="analytics" aria-label="Scope analytics">
      <section>
        <h2>Category breakdown</h2>
        {!total && <p>No entries in this scope.</p>}
        {ranked.map(({ category, count }) => (
          <button key={category.id} onClick={() => onNavigate(category.id)}>
            <span>{category.name}</span>
            <span className="track" aria-hidden="true">
              <span style={{ width: (count / total) * 100 + '%', background: category.color }} />
            </span>
            {count.toLocaleString()}
          </button>
        ))}
      </section>
      <section>
        <h2>Last 7 days</h2>
        <div className="days">
          {days.map(({ date, count }) => (
            <div key={date} title={formatDate(date)}>
              <strong>{count.toLocaleString()}</strong>
              <span style={{ height: Math.max(4, Math.round(count / peak * 46)) }}
                className={count ? 'activity' : 'zero'} />
              <time dateTime={date}>
                {new Date(date + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short' })}
              </time>
            </div>
          ))}
        </div>
      </section>
    </aside>
  )
}
