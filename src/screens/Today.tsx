import { useMemo, useState } from 'react'
import { ScreenHeader } from '../components/ScreenHeader'
import { InstallTip, OfflineBanner } from '../components/Banners'
import { Icon } from '../components/Icon'
import { useStore } from '../lib/store'
import { totals as sumTotals } from '../lib/entries'
import { CalorieCard } from '../today/CalorieCard'
import { NutrientBars } from '../today/NutrientBars'
import { MealSections } from '../today/MealSections'
import { FoodDetailSheet } from '../today/FoodDetailSheet'
import { BackupReminder } from '../backup/BackupReminder'
import type { Entry } from '../lib/entries'

const dateLabel = () =>
  new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })

// Story 2: one screen that shows how the day is going.
export function Today({ onOpenSettings }: { onOpenSettings: () => void }) {
  const { data, targets } = useStore()
  const totals = useMemo(() => sumTotals(data.entries), [data.entries])
  const [openEntry, setOpenEntry] = useState<Entry | null>(null)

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

      <BackupReminder />

      {targets ? (
        <div className="stack">
          <CalorieCard total={totals.calories} target={targets.calories} />
          <NutrientBars totals={totals} targets={targets} hidden={data.hidden} />
        </div>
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

      <h2 className="section-title">Meals</h2>
      <MealSections entries={data.entries} onOpen={setOpenEntry} />
      <FoodDetailSheet entry={openEntry} onClose={() => setOpenEntry(null)} />
    </>
  )
}
