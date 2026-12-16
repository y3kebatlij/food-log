import { useCallback, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { Sheet } from '../components/Sheet'
import { Segmented } from '../components/Fields'
import { Icon } from '../components/Icon'
import { useToast } from '../components/Toast'
import { getAll } from '../lib/db'
import { MEALS, type Entry, type Meal } from '../lib/entries'
import { COMMON_FOODS, MAX_YOURS, yourFoodsFrom, type QuickFood } from '../lib/quickFoods'
import { useStore } from '../lib/store'
import { FoodRow } from './FoodRow'
import { MatchPicker } from './MatchPicker'
import { QuickFoods } from './QuickFoods'
import { useMealDraft } from './useMealDraft'

export interface LogMealHandle {
  // Opens the sheet and focuses the meal box in the same tap, so the iPhone keyboard (and its
  // mic key for dictation) comes up right away.
  open: () => void
}

export function LogMealSheet({ handleRef, onNeedsPasscode }: { handleRef: Ref<LogMealHandle>; onNeedsPasscode: () => void }) {
  const { data, addEntries, removeEntries } = useStore()
  const toast = useToast()
  const [yourFoods, setYourFoods] = useState<QuickFood[]>([])
  const draft = useMealDraft(data.passcode, data.bowlCups, yourFoods)
  const [open, setOpen] = useState(false)
  const [picking, setPicking] = useState<string | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const textarea = useRef<HTMLTextAreaElement>(null)

  useImperativeHandle(handleRef, () => ({
    open: () => {
      if (root.current) root.current.inert = false
      textarea.current?.focus({ preventScroll: true })
      setOpen(true)
      draft.startFresh()
      // Refresh "Your foods" from the log. If it can't be read, Common foods still work.
      getAll<Entry>('entries')
        .then((entries) => setYourFoods(yourFoodsFrom(entries)))
        .catch(console.error)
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
  // Total calories for the Save button. A matched food with no USDA calorie value is counted
  // as "not available", never as 0 (project rule); rows with no match yet can't be saved anyway.
  let knownKcal = 0
  let kcalKnownRows = 0
  let kcalMissingRows = 0
  for (const r of draft.rows) {
    const match = r.matches[r.matchIndex]
    if (!match) continue
    const kcal = match.per100g.calories
    if (kcal === null || kcal === undefined) kcalMissingRows++
    else {
      knownKcal += (kcal * draft.gramsOf(r)) / 100
      kcalKnownRows++
    }
  }
  const totalKcal = Math.round(knownKcal)
  const kcalLabel = kcalKnownRows === 0 && kcalMissingRows > 0 ? 'calories not available' : `${totalKcal.toLocaleString()} kcal`

  const footer = reviewing ? (
    <>
      {draft.unsaveableCount > 0 && (
        <p className="meta footer-note">
          {draft.unsaveableCount === 1 ? '1 food needs' : `${draft.unsaveableCount} foods need`} a match and an amount, or remove{' '}
          {draft.unsaveableCount === 1 ? 'it' : 'them'}.
        </p>
      )}
      {kcalMissingRows > 0 && kcalKnownRows > 0 && (
        <p className="meta footer-note">
          Calories not available for {kcalMissingRows === 1 ? '1 food' : `${kcalMissingRows} foods`}, so the total leaves{' '}
          {kcalMissingRows === 1 ? 'it' : 'them'} out.
        </p>
      )}
      <button type="button" className="btn btn-primary btn-block" disabled={!draft.canSave} onClick={save}>
        Save to {mealLabel} · {kcalLabel}
      </button>
    </>
  ) : (
    <>
      {draft.rows.length > 0 && draft.phase !== 'loading' && (
        <button type="button" className="btn btn-secondary btn-block back-to-foods" onClick={() => draft.setPhase('review')}>
          Back to your {draft.rows.length === 1 ? '1 food' : `${draft.rows.length} foods`}
        </button>
      )}
      <button
        type="button"
        className="btn btn-primary btn-block"
        disabled={!draft.text.trim() || draft.phase === 'loading' || !data.passcode}
        onClick={draft.lookup}
      >
        {draft.phase === 'loading' ? 'Looking up foods…' : 'Find foods'}
      </button>
    </>
  )
  const yourButtons = yourFoods.slice(0, MAX_YOURS)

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

        {!reviewing && yourButtons.length > 0 && <QuickFoods title="Your foods" foods={yourButtons} onAdd={draft.addQuick} scroll />}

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

        {!reviewing && draft.phase !== 'loading' && <QuickFoods title="Common foods" foods={COMMON_FOODS} onAdd={draft.addQuick} />}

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
                    mix={draft.mixOf(row.key)}
                    onMix={(id) => draft.setMix(row.key, id)}
                    onQuantity={(t) => draft.setQuantity(row.key, t)}
                    onStep={(d) => draft.step(row.key, d)}
                    onUnit={(u) => draft.setUnit(row.key, u)}
                    onChangeMatch={() => setPicking(row.key)}
                    onRemove={() => draft.removeRow(row.key)}
                    onRetry={() => draft.retryRow(row.key)}
                  />
                ))}
              </ul>
            )}
            <QuickFoods
              title="Add another"
              foods={[...yourButtons, ...COMMON_FOODS.filter((c) => !yourFoods.some((y) => y.name === c.name))]}
              onAdd={draft.addQuick}
              scroll
            />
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
