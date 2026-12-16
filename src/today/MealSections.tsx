import { Icon } from '../components/Icon'
import { MEALS, amountWithGrams, nutrientOf, type Entry } from '../lib/entries'

// Story 2: Breakfast / Lunch / Dinner / Snacks, each with its foods and calories.
// Tapping a food opens its details, where it can be deleted.
export function MealSections({ entries, onOpen }: { entries: Entry[]; onOpen: (entry: Entry) => void }) {
  return (
    <div className="stack">
      {MEALS.map((meal) => {
        const items = entries.filter((e) => e.meal === meal.id)
        const known = items.map((e) => nutrientOf(e, 'calories')).filter((v): v is number => v !== null)
        const kcal = Math.round(known.reduce((sum, v) => sum + v, 0))
        // No calorie data for any food in this meal: say so, never "0 kcal".
        const kcalLabel = items.length === 0 ? '' : known.length === 0 ? 'not available' : `${kcal.toLocaleString()} kcal`
        return (
          <section key={meal.id} className="card meal-card" style={{ borderLeftColor: meal.color }} aria-labelledby={`meal-${meal.id}`}>
            <div className="meal-head">
              <h2 id={`meal-${meal.id}`} className="meal-title">
                <span className="dot" style={{ background: meal.color }} aria-hidden="true" />
                {meal.label}
              </h2>
              <span className="meta">{kcalLabel}</span>
            </div>
            {items.length === 0 ? (
              <p className="meta meal-empty">Nothing logged yet</p>
            ) : (
              <ul className="rows food-rows">
                {items.map((e) => {
                  const cal = nutrientOf(e, 'calories')
                  return (
                    <li key={e.id}>
                      <button type="button" className="row food-row-btn pressable" onClick={() => onOpen(e)}>
                        <span className="row-text">
                          <span>{e.name}</span>
                          <span className="meta">
                            {amountWithGrams(e)}
                          </span>
                        </span>
                        <span className="row-value">{cal === null ? <span className="muted">not available</span> : `${Math.round(cal)} kcal`}</span>
                        <span className="row-chevron" aria-hidden="true">
                          <Icon name="chevronRight" size={18} />
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        )
      })}
    </div>
  )
}
