import { Icon } from '../components/Icon'
import type { Total } from '../lib/entries'
import { ProgressBar } from './ProgressBar'

// Story 2: calories eaten vs goal, with what's left (or how far over, in text, not color alone).
export function CalorieCard({ total, target }: { total: Total; target: number }) {
  const eaten = Math.round(total.value)
  const left = target - eaten
  const over = left < 0

  return (
    <section className="card calorie-card" aria-labelledby="calories-title">
      <div className="calorie-head">
        <div>
          <h2 id="calories-title" className="meta">
            Calories
          </h2>
          <p className="stat">
            <span className="stat-value">{Math.abs(left).toLocaleString()}</span>
            <span className={over ? 'status-over' : 'muted'}>{over ? 'over' : 'left'}</span>
          </p>
        </div>
        <p className="meta calorie-goal">
          Eaten {eaten.toLocaleString()}
          <br />
          Goal {target.toLocaleString()}
        </p>
      </div>
      <ProgressBar value={eaten} max={target} over={over} />
      {over && (
        <p className="status status-over">
          <Icon name="alert" size={16} /> Over by {Math.abs(left).toLocaleString()} kcal
        </p>
      )}
      {total.missing > 0 && (
        <p className="meta">
          {total.missing} {total.missing === 1 ? 'food has' : 'foods have'} no calorie data
        </p>
      )}
    </section>
  )
}
