// Story 3: the state behind "Describe your meal" -> confirm -> save.
// Text is kept through errors, so a failed lookup never loses what you typed or dictated.

import { useCallback, useMemo, useRef, useState } from 'react'
import { ApiError, fetchPortions, parseMeal, searchFoods, type ParsedFood, type UsdaMatch } from '../lib/api'
import { newEntryId, type Entry, type Meal } from '../lib/entries'
import { GRAMS, amountLabel, convertAmount, friendlyPortions, gramsFor, pickAmount, stepQuantity, unitName, type Portion } from '../lib/portions'
import { MILK, commonFoodFor, isProteinPowder, lastLogged, type QuickFood } from '../lib/quickFoods'

export interface DraftRow {
  key: string
  source: 'text' | 'quick' // looked up from the text, or tapped in Your foods / Common foods
  name: string
  ai: { quantity: number; unit: string; grams: number }
  usdaQuery: string
  matches: UsdaMatch[]
  matchIndex: number
  status: 'ok' | 'failed' | 'retrying'
  quantityText: string
  unit: string // portion name ("large") or GRAMS
  edited?: boolean // you changed the amount
  mixFor?: string // this milk row belongs to that protein powder row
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
const fmtQty = (n: number) => String(Math.round(n * 100) / 100)
const isMilk = (m: UsdaMatch | undefined) => !!m && m.fdcId in MILK.names
// Adds portions we didn't have; never drops or replaces ones we did.
const mergePortions = (a: Portion[], b: Portion[]) => [...a, ...b.filter((p) => !a.some((x) => x.label === p.label))]
let rowCount = 0
const newKey = () => `row-${Date.now()}-${rowCount++}`

// Puts the best-known matches first: what you last logged under this name, then our common food
// with that name, then USDA's search results. Foods logged before Sprint 2 come after the common
// food, because "oats" could be matched to dry oats then. No duplicates.
function rankMatches(food: ParsedFood, yours: QuickFood[]) {
  const mine = lastLogged(yours, food.name)
  const common = commonFoodFor(food.name, food.unit)
  const known = (mine?.legacy ? [common, mine] : [mine, common]).filter((q) => q !== undefined)
  const matches: UsdaMatch[] = []
  for (const m of [...known.flatMap((q) => q.matches), ...food.matches]) {
    if (!matches.some((x) => x.fdcId === m.fdcId)) matches.push(m)
  }
  return { matches: matches.slice(0, 10), known }
}

// "2 scoops of protein with oat milk": ties the milk to the powder, so "Mixed with" shows it.
function linkMilk(rows: DraftRow[]): DraftRow[] {
  // Only milk named straight after the powder: "protein with water and a coffee with milk" is the coffee's.
  return rows.map((r, i) => (i > 0 && isMilk(r.matches[0]) && isProteinPowder(rows[i - 1].matches[0]) ? { ...r, mixFor: rows[i - 1].key } : r))
}

export function useMealDraft(passcode: string, bowlCups: number, yourFoods: QuickFood[]) {
  const [text, setText] = useState('')
  const [meal, setMeal] = useState<Meal>(mealForNow)
  const [phase, setPhase] = useState<Phase>('input')
  const [error, setError] = useState('')
  const [rows, setRows] = useState<DraftRow[]>([])
  const [portions, setPortions] = useState<Record<number, Portion[]>>({})
  const portionsRef = useRef(portions)
  portionsRef.current = portions

  const partial = useRef(new Set<number>()) // foods whose portions may be incomplete

  const cachePortions = useCallback((food: Pick<QuickFood, 'portions' | 'partial'>) => {
    const next = { ...portionsRef.current }
    for (const [key, list] of Object.entries(food.portions)) {
      const id = Number(key)
      if (!list.length) continue
      if (!food.partial) partial.current.delete(id)
      else if (!(id in next)) partial.current.add(id)
      next[id] = mergePortions(next[id] ?? [], list)
    }
    portionsRef.current = next
    setPortions(next)
  }, [])

  const patchRow = (key: string, patch: Partial<DraftRow> | ((r: DraftRow) => Partial<DraftRow>)) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...(typeof patch === 'function' ? patch(r) : patch) } : r)))

  // Fetch USDA serving sizes we don't have yet; returns the full cache. Failure is quiet:
  // the row then keeps grams, which you can still edit.
  const loadPortions = useCallback(
    async (ids: number[]) => {
      const missing = ids.filter((id) => !(id in portionsRef.current) || partial.current.has(id))
      if (missing.length === 0) return portionsRef.current
      try {
        const res = await fetchPortions(missing, passcode)
        const next = { ...portionsRef.current }
        for (const id of missing) {
          next[id] = mergePortions(next[id] ?? [], res.portions[String(id)] ?? [])
          partial.current.delete(id)
        }
        portionsRef.current = next
        setPortions(next)
        return next
      } catch {
        return portionsRef.current
      }
    },
    [passcode],
  )

  const amountFor = useCallback(
    (row: Pick<DraftRow, 'name' | 'ai'>, match: UsdaMatch, cache: Record<number, Portion[]>) => {
      const a = pickAmount({ name: row.name, ...row.ai }, friendlyPortions(cache[match.fdcId] ?? [], match.description, bowlCups))
      return { quantityText: fmtQty(a.quantity), unit: a.unit }
    },
    [bowlCups],
  )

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
      const draft = foods.map((f): DraftRow => {
        const ranked = rankMatches(f, yourFoods)
        ranked.known.forEach(cachePortions)
        return {
          key: newKey(),
          source: 'text',
          name: capitalize(f.name),
          ai: { quantity: f.quantity, unit: f.unit, grams: f.grams },
          usdaQuery: f.usdaQuery,
          matches: ranked.matches,
          matchIndex: 0,
          status: ranked.matches.length === 0 ? 'failed' : 'ok',
          quantityText: fmtQty(f.grams),
          unit: GRAMS,
        }
      })
      const cache = await loadPortions(draft.filter((r) => r.matches[0]).map((r) => r.matches[0].fdcId))
      const found = linkMilk(draft.map((r) => (r.matches[0] ? { ...r, ...amountFor(r, r.matches[0], cache) } : r)))
      // A new lookup replaces the foods from the text, and keeps the ones you tapped.
      setRows((rs) => [...rs.filter((r) => r.source === 'quick'), ...found])
      setPhase('review')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.')
      setPhase('error')
    }
  }, [text, passcode, loadPortions, cachePortions, amountFor, yourFoods])

  // One tap in Your foods / Common foods: adds it with the usual amount. Works offline.
  const addQuick = (food: QuickFood) => {
    cachePortions(food)
    const match = food.matches[0]
    if (food.partial && navigator.onLine) void loadPortions([match.fdcId]) // more units to choose from
    const units = friendlyPortions(portionsRef.current[match.fdcId] ?? [], match.description, bowlCups).map((p) => unitName(p.label))
    const known = food.unit === GRAMS || units.includes(food.unit)
    const row: DraftRow = {
      key: newKey(),
      source: 'quick',
      name: food.name,
      ai: { quantity: food.quantity, unit: food.unit, grams: food.grams },
      usdaQuery: food.name,
      matches: food.matches,
      matchIndex: 0,
      status: 'ok',
      quantityText: fmtQty(known ? food.quantity : food.grams),
      unit: known ? food.unit : GRAMS,
    }
    setRows((rs) => [...rs, row])
    setError('')
    setPhase('review')
  }

  // Protein powder "Mixed with": water adds nothing; a milk adds its own row (1 cup to start).
  const setMix = (key: string, milkId: number | null) => {
    const match = MILK.matches.find((m) => m.fdcId === milkId)
    if (match) cachePortions(MILK)
    setRows((rs) => {
      const old = rs.find((r) => r.mixFor === key)
      const rest = rs.filter((r) => r.mixFor !== key)
      const at = rest.findIndex((r) => r.key === key)
      if (!match || at < 0) return rest
      const milk: DraftRow = {
        key: old?.key ?? newKey(),
        source: rest[at].source,
        name: MILK.names[match.fdcId],
        ai: { quantity: 1, unit: 'cup', grams: 244 },
        usdaQuery: match.description,
        matches: [match],
        matchIndex: 0,
        status: 'ok',
        quantityText: old?.quantityText ?? '1',
        unit: old?.unit ?? 'cup',
        mixFor: key,
      }
      return [...rest.slice(0, at + 1), milk, ...rest.slice(at + 1)]
    })
  }

  const mixOf = (key: string): number | null => {
    const milk = rows.find((r) => r.mixFor === key)
    return milk ? milk.matches[milk.matchIndex].fdcId : null
  }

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
        ...(matches[0] ? amountFor(r, matches[0], cache) : {}),
      }))
    } catch {
      patchRow(key, { status: 'failed' })
    }
  }

  const changeMatch = async (key: string, index: number) => {
    const row = rows.find((r) => r.key === key)
    const match = row?.matches[index]
    if (!row || !match) return
    const cache = await loadPortions([match.fdcId])
    const list = friendlyPortions(cache[match.fdcId] ?? [], match.description, bowlCups)
    const toPowder = isProteinPowder(match)
    const formChanged = toPowder !== isProteinPowder(row.matches[row.matchIndex])

    const newAmount = (r: DraftRow): Partial<DraftRow> => {
      const has = (unit: string) => list.some((p) => unitName(p.label) === unit)
      if (has(r.unit)) return {}
      // Drink <-> powder: the old weight makes no sense (a 256 g drink is not 256 g of powder).
      if (formChanged) {
        const unit = [toPowder ? 'scoop' : 'cup', 'serving'].find(has)
        return unit ? { quantityText: '1', unit } : amountFor(r, match, cache)
      }
      if (r.unit === GRAMS && (r.edited || /^(g|gms?|grams?)$/i.test(r.ai.unit))) return {}
      // Grams you didn't choose means no unit fitted before: try the one you said.
      const a =
        r.unit === GRAMS
          ? convertAmount(r.name, r.ai.quantity, [r.ai.unit], gramsOf(r), list)
          : convertAmount(r.name, Number(r.quantityText) || r.ai.quantity, [r.unit, r.ai.unit], gramsOf(r), list)
      return { quantityText: fmtQty(a.quantity), unit: a.unit }
    }

    setRows((rs) =>
      rs
        // A bottled shake isn't mixed with milk: take the linked milk away with the powder.
        .filter((r) => toPowder || r.mixFor !== key)
        .map((r) => {
          if (r.key !== key) return r
          const { mixFor, ...rest } = { ...r, matchIndex: index, ...newAmount(r) }
          return mixFor && isMilk(match) ? { ...rest, mixFor } : rest
        }),
    )
  }

  const setQuantity = (key: string, quantityText: string) => patchRow(key, { quantityText, edited: true })
  const step = (key: string, direction: 1 | -1) =>
    patchRow(key, (r) => ({ quantityText: fmtQty(stepQuantity(Number(r.quantityText), r.unit, direction)), edited: true }))

  // Switching unit keeps the amount sensible: to grams keeps the same weight; to a portion starts at 1.
  const setUnit = (key: string, unit: string) =>
    patchRow(key, (r) => {
      const grams = gramsOf(r)
      return { unit, quantityText: unit === GRAMS ? fmtQty(grams) : '1', edited: true }
    })

  const removeRow = (key: string) => setRows((rs) => rs.filter((r) => r.key !== key && r.mixFor !== key))

  const friendly = useMemo(() => {
    const byId = new Map<number, Portion[]>()
    for (const r of rows) {
      const m = r.matches[r.matchIndex]
      if (m) byId.set(m.fdcId, friendlyPortions(portions[m.fdcId] ?? [], m.description, bowlCups))
    }
    return byId
  }, [rows, portions, bowlCups])

  const portionsOf = (r: DraftRow): Portion[] => {
    const m = r.matches[r.matchIndex]
    return (m && friendly.get(m.fdcId)) ?? []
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
        amount: amountLabel(q, r.unit),
        grams: gramsOf(r),
        fdcId: m.fdcId,
        usdaDescription: m.description,
        per100g: m.per100g,
        loggedAt: new Date(now + i).toISOString(),
        quantity: q,
        unit: r.unit,
        portions: portions[m.fdcId] ?? [],
        ...(partial.current.has(m.fdcId) ? { portionsPartial: true } : {}),
      }
    })
  }

  // The meal follows the clock each time you start fresh, not the time the app was first opened.
  const startFresh = () => {
    if (rows.length === 0 && !text.trim()) setMeal(mealForNow())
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
    addQuick,
    setMix,
    mixOf,
    setQuantity,
    step,
    setUnit,
    removeRow,
    portionsOf,
    gramsOf,
    toEntries,
    startFresh,
    reset,
    canSave: rows.length > 0 && unsaveable.length === 0,
    unsaveableCount: unsaveable.length,
    unitOptions: (r: DraftRow) => [...portionsOf(r).map((p) => unitName(p.label)), GRAMS],
  }
}
