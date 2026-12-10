import { useStore } from '../lib/store'

// Story 1: weight history is kept every time a new weight is saved (one entry per day).
const formatDate = (key: string) =>
  new Date(`${key}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

export function WeightHistory() {
  const { data } = useStore()
  if (data.weights.length === 0) return null
  const recent = [...data.weights].reverse().slice(0, 10)

  return (
    <section className="card" aria-labelledby="weights-title">
      <h2 id="weights-title" className="card-title">
        Weight history
      </h2>
      <p className="meta" style={{ marginBottom: 'var(--space-3)' }}>
        Update your weight in Your details. Latest first.
      </p>
      <ul className="rows" style={{ listStyle: 'none', padding: 0 }}>
        {recent.map((w, i) => {
          const previous = recent[i + 1]
          const change = previous ? Math.round((w.lb - previous.lb) * 10) / 10 : null
          return (
            <li key={w.date} className="row">
              <span className="row-text">{formatDate(w.date)}</span>
              {change !== null && change !== 0 && (
                <span className="meta">
                  {change > 0 ? '+' : '−'}
                  {Math.abs(change)} lb
                </span>
              )}
              <span className="row-value">{w.lb} lb</span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
