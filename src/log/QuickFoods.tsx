import { useId } from 'react'
import type { QuickFood } from '../lib/quickFoods'

// One-tap foods: "Your foods" (from your log), "Common foods" (built in), "Add another".
export function QuickFoods({
  title,
  foods,
  onAdd,
  scroll = false,
}: {
  title: string
  foods: QuickFood[]
  onAdd: (food: QuickFood) => void
  scroll?: boolean // one sideways-scrolling line instead of wrapping
}) {
  const id = useId()
  return (
    <section className={`quick-foods${scroll ? ' quick-scroll' : ''}`} aria-labelledby={id}>
      <h3 id={id} className="quick-title">
        {title}
      </h3>
      <ul className="quick-list">
        {foods.map((f) => (
          <li key={f.key}>
            <button type="button" className="quick-btn pressable" onClick={() => onAdd(f)} aria-label={`Add ${f.name}, ${f.hint}`}>
              <span>{f.name}</span>
              <span className="meta">{f.hint}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
