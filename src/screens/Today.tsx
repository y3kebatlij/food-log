import { ScreenHeader } from '../components/ScreenHeader'
import { InstallTip, OfflineBanner } from '../components/Banners'
import { Icon } from '../components/Icon'
import { useStore } from '../lib/store'

const dateLabel = () =>
  new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })

// Story 2 fills this screen in (sprint step 3). For now: first-run empty state, then the targets.
export function Today({ onOpenSettings }: { onOpenSettings: () => void }) {
  const { targets } = useStore()

  return (
    <>
      <ScreenHeader
        title={
          <>
            Food <span className="brand">Log</span>
          </>
        }
        subtitle={dateLabel()}
      >
        <OfflineBanner />
        <InstallTip />
      </ScreenHeader>

      {targets ? (
        <section className="card" aria-labelledby="goal-title">
          <h2 id="goal-title" className="meta">
            Today's calorie target
          </h2>
          <p className="stat">
            <span className="stat-value">{targets.calories.toLocaleString()}</span>
            <span className="muted">kcal</span>
          </p>
          <p className="meta">
            Protein {targets.protein} g · Fiber {targets.fiber} g. Meal logging arrives in the next steps.
          </p>
        </section>
      ) : (
        <section className="card empty" aria-labelledby="empty-title">
          <span className="empty-icon">
            <Icon name="bowl" size={28} />
          </span>
          <h2 id="empty-title" className="card-title">
            Set your daily goals
          </h2>
          <p className="muted">Add a few details and Food Log suggests calories, protein and fiber targets.</p>
          <button type="button" className="btn btn-primary" onClick={onOpenSettings}>
            Set up profile
          </button>
        </section>
      )}
    </>
  )
}
