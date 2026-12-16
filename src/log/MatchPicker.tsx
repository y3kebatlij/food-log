import { Sheet } from '../components/Sheet'
import type { UsdaMatch } from '../lib/api'
import { plainUsdaName } from '../lib/entries'

// Story 3: pick a better USDA match from a short list.
export function MatchPicker({
  open,
  foodName,
  matches,
  current,
  onPick,
  onClose,
}: {
  open: boolean
  foodName: string
  matches: UsdaMatch[]
  current: number
  onPick: (index: number) => void
  onClose: () => void
}) {
  return (
    <Sheet open={open} onClose={onClose} title={`Match for “${foodName}”`}>
      <p className="meta" style={{ marginBottom: 'var(--space-2)' }}>
        USDA foods. Calories are per 100 g.
      </p>
      <ul className="rows match-list" role="listbox" aria-label={`USDA matches for ${foodName}`}>
        {matches.map((m, i) => (
          <li key={m.fdcId} role="option" aria-selected={i === current}>
            <button type="button" className={`row match-option pressable${i === current ? ' is-current' : ''}`} onClick={() => onPick(i)}>
              <span className="row-text">
                <span>{plainUsdaName(m.description)}</span>
                <span className="meta">{m.dataType}</span>
              </span>
              <span className="row-value meta">{m.per100g.calories === null ? 'not available' : `${Math.round(m.per100g.calories)} kcal`}</span>
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  )
}
