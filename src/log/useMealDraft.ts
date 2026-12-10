// Story 3: the state behind "Describe your meal" -> confirm -> save.
// Text is kept through errors, so a failed lookup never loses what you typed or dictated.

import { useCallback, useRef, useState } from 'react'
import { ApiError, fetchPortions, parseMeal, searchFoods, type ParsedFood, type UsdaMatch } from '../lib/api'
import { newEntryId, type Entry, type Meal } from '../lib/entries'
import { GRAMS, gramsFor, pickAmount, unitName, type Portion } from '../lib/portions'

export interface DraftRow {
  key: string
  name: string
  ai: { quantity: number; unit: string; grams: number }
  usdaQuery: string
  matches: UsdaMatch[]
  matchIndex: number
  status: 'ok' | 'failed' | 'retrying'
  quantityText: string
  unit: string // portion name ("large") or GRAMS
}

export type Phase = 'input' | 'loading' | 'review' | 'error'

export function mealForNow(d = new Date()): Meal {
  const h = d.getHours()
  if (h >= 4 && h < 11) return 'breakfast'
  if (h >= 11 && h < 15) return 'lunch'
  if (h >= 17 && h < 22) return 'dinner'
  return 'snacks'
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const fmtQty = (n: number) => String(Math.round(n * 10) / 10)

export function useMealDraft(passcode: string) {
  const [text, setText] = useState('')
  const [meal, setMeal] = useState<Meal>(mealForNow)
  const [phase, setPhase] = useState<Phase>('input')
  const [error, setError] = useState('')
  const [rows, setRows] = useState<DraftRow[]>([])
  const [portions, setPortions] = useState<Record<number, Portion[]>>({})
  const portionsRef = useRef(portions)
  portionsRef.current = portions

  const patchRow = (key: string, patch: Partial<DraftRow> | ((r: DraftRow) => Partial<DraftRow>)) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...(typeof patch === 'function' ? patch(r) : patch) } : r)))

  // Fetch USDA serving sizes we don't have yet; returns the full cache. Failure is quiet:
  // the row then keeps grams, which you can still edit.
  const loadPortions = useCallback(
    async (ids: number[]) => {
      const missing = ids.filter((id) => !(id in portionsRef.current))
      if (missing.length === 0) return portionsRef.current
      try {
        const res = await fetchPortions(missing, passcode)
        const next = { ...portionsRef.current }
        for (const id of missing) next[id] = res.portions[String(id)] ?? []
        portionsRef.current = next
        setPortions(next)
        return next
      } catch {
        return portionsRef.current
      }
    },
    [passcode],
  )

  const amountFor = (row: Pick<DraftRow, 'name' | 'ai'>, list: Portion[]) => {
    const a = pickAmount({ name: row.name, ...row.ai }, list)
    return { quantityText: fmtQty(a.quantity), unit: a.unit }
  }

  const lookup = useCallback(async () => {
    const meal = text.trim()
    if (!meal) return
    setPhase('loading')
    setError('')
    try {
      const { foods } = await parseMeal(meal, passcode)
      if (!foods.length) {
        setError("Couldn't find any foods in that. Try naming them, like \"two eggs and toast\".")
        setPhase('error')
        return
      }
      const draft: DraftRow[] = foods.map((f: ParsedFood, i) => ({
        key: `${Date.now()}-${i}`,
        name: capitalize(f.name),
        ai: { quantity: f.quantity, unit: f.unit, grams: f.grams },
        usdaQuery: f.usdaQuery,
        matches: f.matches,
        matchIndex: 0,
        status: f.lookupFailed || f.matches.length === 0 ? 'failed' : 'ok',
        quantityText: fmtQty(f.grams),
        unit: GRAMS,
      }))
      const cache = await loadPortions(draft.filter((r) => r.matches[0]).map((r) => r.matches[0].fdcId))
      setRows(draft.map((r) => (r.matches[0] ? { ...r, ...amountFor(r, cache[r.matches[0].fdcId] ?? []) } : r)))
      setPhase('review')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.')
      setPhase('error')
    }
  }, [text, passcode, loadPortions])

  const retryRow = async (key: string) => {
    const row = rows.find((r) => r.key === key)
    if (!row) return
    patchRow(key, { status: 'retrying' })
    try {
      const { matches } = await searchFoods(row.usdaQuery || row.name, passcode)
      const cache = matches[0] ? await loadPortions([matches[0].fdcId]) : portionsRef.current
      patchRow(key, (r) => ({
        matches,
        matchIndex: 0,
        status: matches.length ? 'ok' : 'failed',
        ...(matches[0] ? amountFor(r, cache[matches[0].fdcId] ?? []) : {}),
      }))
    } catch {
      patchRow(key, { status: 'failed' })
    }
  }

  const changeMatch = async (key: string, index: number) => {
    const row = rows.find((r) => r.key === key)
    const match = row?.matches[index]
    if (!row || !match) return
    patchRow(key, { matchIndex: index })
    const cache = await loadPortions([match.fdcId])
    patchRow(key, (r) => amountFor(r, cache[match.fdcId] ?? []))
  }

  const setQuantity = (key: string, quantityText: string) => patchRow(key, { quantityText })

  // Switching unit keeps the amount sensible: to grams keeps the same weight; to a portion starts at 1.
  const setUnit = (key: string, unit: string) =>
    patchRow(key, (r) => {
      const grams = gramsOf(r)
      return { unit, quantityText: unit === GRAMS ? fmtQty(grams) : '1' }
    })

  const removeRow = (key: string) => setRows((rs) => rs.filter((r) => r.key !== key))

  const portionsOf = (r: DraftRow): Portion[] => {
    const m = r.matches[r.matchIndex]
    return m ? (portions[m.fdcId] ?? []) : []
  }

  const gramsOf = (r: DraftRow) => {
    const q = Number(r.quantityText)
    return Number.isFinite(q) && q > 0 ? gramsFor(q, r.unit, portionsOf(r)) : 0
  }

  const toEntries = (date: string): Entry[] => {
    const now = Date.now()
    return rows.map((r, i) => {
      const m = r.matches[r.matchIndex]
      const q = Number(r.quantityText)
      return {
        id: newEntryId(),
        date,
        meal,
        name: r.name,
        amount: r.unit === GRAMS ? `${fmtQty(q)} g` : `${fmtQty(q)} ${r.unit}`,
        grams: gramsOf(r),
        fdcId: m.fdcId,
        usdaDescription: m.description,
        per100g: m.per100g,
        loggedAt: new Date(now + i).toISOString(),
      }
    })
  }

  const reset = () => {
    setText('')
    setRows([])
    setPhase('input')
    setError('')
    setMeal(mealForNow())
  }

  const unsaveable = rows.filter((r) => r.status !== 'ok' || gramsOf(r) <= 0)

  return {
    text,
    setText,
    meal,
    setMeal,
    phase,
    setPhase,
    error,
    rows,
    lookup,
    retryRow,
    changeMatch,
    setQuantity,
    setUnit,
    removeRow,
    portionsOf,
    gramsOf,
    toEntries,
    reset,
    canSave: rows.length > 0 && unsaveable.length === 0,
    unsaveableCount: unsaveable.length,
    unitOptions: (r: DraftRow) => [...portionsOf(r).map((p) => unitName(p.label)), GRAMS],
  }
}
