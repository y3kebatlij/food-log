import { Icon } from '../components/Icon'
import { formatAmount, plainUsdaName } from '../lib/entries'
import { GRAMS, stepFor, unitLabel } from '../lib/portions'
import { MILK, isProteinPowder } from '../lib/quickFoods'
import type { DraftRow } from './useMealDraft'

// One food on the confirm screen: what the AI heard, the USDA match (tap to change),
// the amount (number + USDA serving or grams), and calories / protein from USDA.
export function FoodRow({
  row,
  grams,
  unitOptions,
  mix,
  onQuantity,
  onStep,
  onUnit,
  onMix,
  onChangeMatch,
  onRemove,
  onRetry,
}: {
  row: DraftRow
  grams: number
  unitOptions: string[]
  mix: number | null // milk added to this protein powder, or null for water
  onQuantity: (text: string) => void
  onStep: (direction: 1 | -1) => void
  onMix: (milkId: number | null) => void
  onUnit: (unit: string) => void
  onChangeMatch: () => void
  onRemove: () => void
  onRetry: () => void
}) {
  const match = row.matches[row.matchIndex]
  const per = (v: number | null | undefined) => (v === null || v === undefined ? null : (v * grams) / 100)
  const kcal = per(match?.per100g.calories)
  const protein = per(match?.per100g.protein)
  const qtyId = `qty-${row.key}`
  const unitId = `unit-${row.key}`
  const mixId = `mix-${row.key}`
  const quantity = Number(row.quantityText)

  return (
    <li className="card food-card">
      <div className="food-card-head">
        <h3 className="food-name">{row.name}</h3>
        <button type="button" className="icon-btn" aria-label={`Remove ${row.name}`} onClick={onRemove}>
          <Icon name="close" size={20} />
        </button>
      </div>

      {row.status !== 'ok' ? (
        <div className="food-problem" role="status">
          <p className="meta">
            {row.status === 'retrying' ? 'Looking it up again…' : "Couldn't look this one up in USDA."}
          </p>
          {row.status === 'failed' && (
            <div className="food-problem-actions">
              <button type="button" className="btn btn-secondary" onClick={onRetry}>
                Retry
              </button>
              <button type="button" className="link-btn" onClick={onRemove}>
                Remove it
              </button>
            </div>
          )}
        </div>
      ) : (
        <>
          <button type="button" className="match-btn pressable" onClick={onChangeMatch} aria-label={`USDA match: ${plainUsdaName(match.description)}. Change match`}>
            <span className="match-text">{plainUsdaName(match.description)}</span>
            <span className="match-change">
              Change
              <Icon name="chevronRight" size={16} />
            </span>
          </button>

          <div className="amount-row">
            <div className="stepper">
              <button
                type="button"
                className="step-btn pressable"
                aria-label={`Less ${row.name}`}
                disabled={!(quantity > stepFor(row.unit))}
                onClick={() => onStep(-1)}
              >
                <Icon name="minus" size={20} />
              </button>
              <label htmlFor={qtyId} className="visually-hidden">
                Amount of {row.name}
              </label>
              <input
                id={qtyId}
                inputMode="decimal"
                autoComplete="off"
                value={row.quantityText}
                onChange={(e) => onQuantity(e.target.value)}
                aria-invalid={grams <= 0 ? true : undefined}
              />
              <button type="button" className="step-btn pressable" aria-label={`More ${row.name}`} onClick={() => onStep(1)}>
                <Icon name="plus" size={20} />
              </button>
            </div>
            <label htmlFor={unitId} className="visually-hidden">
              Unit for {row.name}
            </label>
            <select id={unitId} className="select amount-unit" value={row.unit} onChange={(e) => onUnit(e.target.value)}>
              {unitOptions.map((u) => (
                <option key={u} value={u}>
                  {unitLabel(u, quantity)}
                </option>
              ))}
            </select>
          </div>
          {grams <= 0 && <p className="field-error">Enter an amount above 0.</p>}

          {isProteinPowder(match) && (
            <div className="mix-row">
              <label htmlFor={mixId}>Mixed with</label>
              <select id={mixId} className="select" value={mix ?? ''} onChange={(e) => onMix(e.target.value ? Number(e.target.value) : null)}>
                <option value="">Water</option>
                {MILK.matches.map((m) => (
                  <option key={m.fdcId} value={m.fdcId}>
                    {MILK.names[m.fdcId]}
                  </option>
                ))}
              </select>
            </div>
          )}

          <p className="food-facts">
            {row.unit !== GRAMS && grams > 0 && <span className="meta">{formatAmount(grams)} g · </span>}
            <span>{kcal === null ? 'Calories not available' : `${Math.round(kcal)} kcal`}</span>
            <span className="meta"> · </span>
            <span>{protein === null ? 'protein not available' : `${formatAmount(protein)} g protein`}</span>
          </p>
        </>
      )}
    </li>
  )
}
