import { useCallback, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { Sheet } from '../components/Sheet'
import { Segmented } from '../components/Fields'
import { Icon } from '../components/Icon'
import { useToast } from '../components/Toast'
import { MEALS, type Meal } from '../lib/entries'
import { useStore } from '../lib/store'
import { FoodRow } from './FoodRow'
import { MatchPicker } from './MatchPicker'
import { useMealDraft } from './useMealDraft'

export interface LogMealHandle {
  // Opens the sheet and focuses the meal box in the same tap, so the iPhone keyboard (and its
  // mic key for dictation) comes up right away.
  open: () => void
}

export function LogMealSheet({ handleRef, onNeedsPasscode }: { handleRef: Ref<LogMealHandle>; onNeedsPasscode: () => void }) {
  const { data, addEntries, removeEntries } = useStore()
  const toast = useToast()
  const draft = useMealDraft(data.passcode)
  const [open, setOpen] = useState(false)
  const [picking, setPicking] = useState<string | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const textarea = useRef<HTMLTextAreaElement>(null)

  useImperativeHandle(handleRef, () => ({
    open: () => {
      if (root.current) root.current.inert = false
      textarea.current?.focus({ preventScroll: true })
      setOpen(true)
    },
  }))

  const close = useCallback(() => {
    setOpen(false)
    setPicking(null)
    textarea.current?.blur()
  }, [])

  const save = async () => {
    const entries = draft.toEntries(data.today)
    const mealLabel = MEALS.find((m) => m.id === draft.meal)?.label ?? 'your meal'
    try {
      await addEntries(entries)
      close()
      // Clear the form after the sheet has slid away, so it doesn't flicker while closing.
      window.setTimeout(draft.reset, 300)
      toast(`Added to ${mealLabel}`, {
        label: 'Undo',
        run: () => {
          removeEntries(entries.map((e) => e.id)).catch(() => toast("Couldn't undo. Try again."))
        },
      })
    } catch {
      toast("Couldn't save. Try again.")
    }
  }

  const pickingRow = draft.rows.find((r) => r.key === picking) ?? null
  const reviewing = draft.phase === 'review'
  const mealLabel = MEALS.find((m) => m.id === draft.meal)?.label ?? ''
  const totalKcal = Math.round(
    draft.rows.reduce((sum, r) => {
      const kcal = r.matches[r.matchIndex]?.per100g.calories
      return sum + (kcal ? (kcal * draft.gramsOf(r)) / 100 : 0)
    }, 0),
  )

  const footer = reviewing ? (
    <>
      {draft.unsaveableCount > 0 && (
        <p className="meta footer-note">
          {draft.unsaveableCount === 1 ? '1 food needs' : `${draft.unsaveableCount} foods need`} a match and an amount, or remove{' '}
          {draft.unsaveableCount === 1 ? 'it' : 'them'}.
        </p>
      )}
      <button type="button" className="btn btn-primary btn-block" disabled={!draft.canSave} onClick={save}>
        Save to {mealLabel} · {totalKcal.toLocaleString()} kcal
      </button>
    </>
  ) : (
    <button
      type="button"
      className="btn btn-primary btn-block"
      disabled={!draft.text.trim() || draft.phase === 'loading' || !data.passcode}
      onClick={draft.lookup}
    >
      {draft.phase === 'loading' ? 'Looking up foods…' : 'Find foods'}
    </button>
  )

  return (
    <>
      <Sheet open={open} onClose={picking ? () => setPicking(null) : close} title="Log a meal" full rootRef={root} footer={footer}>
        <Segmented<Meal>
          name="meal"
          legend="Meal"
          value={draft.meal}
          options={MEALS.map((m) => ({ value: m.id, label: m.label }))}
          onChange={draft.setMeal}
        />

        {!reviewing && (
          <div className="field">
            <label htmlFor="meal-text">Describe your meal</label>
            <textarea
              ref={textarea}
              id="meal-text"
              className="textarea"
              rows={4}
              maxLength={500}
              placeholder="Two eggs, toast with butter and a coffee with milk"
              value={draft.text}
              onChange={(e) => draft.setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) draft.lookup()
              }}
              aria-describedby="meal-text-hint"
            />
            <p id="meal-text-hint" className="field-hint">
              Tip: tap the mic on your keyboard to say it instead.
            </p>
          </div>
        )}

        {!data.passcode && (
          <div className="banner" role="note">
            <Icon name="alert" size={18} />
            <span className="grow">Add your passcode in Settings to look up meals.</span>
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                close()
                onNeedsPasscode()
              }}
            >
              Settings
            </button>
          </div>
        )}

        {draft.phase === 'loading' && (
          <div aria-busy="true" aria-label="Looking up foods">
            <div className="skeleton skeleton-row" />
            <div className="skeleton skeleton-row" />
            <div className="skeleton skeleton-row" />
          </div>
        )}

        {draft.phase === 'error' && (
          <div className="card log-error" role="alert">
            <p>{draft.error}</p>
            <p className="meta">Your text is kept.</p>
            <button type="button" className="btn btn-secondary" onClick={draft.lookup}>
              Retry
            </button>
          </div>
        )}

        {reviewing && (
          <>
            <div className="review-head">
              <p className="meta">Check what was understood. Tap a match to change it.</p>
              <button type="button" className="link-btn" onClick={() => draft.setPhase('input')}>
                Edit text
              </button>
            </div>
            {draft.rows.length === 0 ? (
              <p className="meta">All foods removed. Edit the text to start again.</p>
            ) : (
              <ul className="food-list">
                {draft.rows.map((row) => (
                  <FoodRow
                    key={row.key}
                    row={row}
                    grams={draft.gramsOf(row)}
                    unitOptions={draft.unitOptions(row)}
                    onQuantity={(t) => draft.setQuantity(row.key, t)}
                    onUnit={(u) => draft.setUnit(row.key, u)}
                    onChangeMatch={() => setPicking(row.key)}
                    onRemove={() => draft.removeRow(row.key)}
                    onRetry={() => draft.retryRow(row.key)}
                  />
                ))}
              </ul>
            )}
          </>
        )}
      </Sheet>

      {pickingRow && (
        <MatchPicker
          open
          foodName={pickingRow.name}
          matches={pickingRow.matches}
          current={pickingRow.matchIndex}
          onPick={(i) => {
            draft.changeMatch(pickingRow.key, i)
            setPicking(null)
          }}
          onClose={() => setPicking(null)}
        />
      )}
    </>
  )
}
