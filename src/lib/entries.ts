// Logged foods (story 3 saves them, story 2 adds them up). Stored in IndexedDB `entries`.
//
// Each entry keeps USDA's nutrients per 100 g and the grams eaten, so totals are always
// per100g x grams / 100. A nutrient USDA doesn't have is null: shown as "not available", never 0.

import type { NutrientKey } from './nutrients'
import type { Portion } from './portions'

export type Meal = 'breakfast' | 'lunch' | 'dinner' | 'snacks'

export const MEALS: { id: Meal; label: string; color: string }[] = [
  { id: 'breakfast', label: 'Breakfast', color: 'var(--amber)' },
  { id: 'lunch', label: 'Lunch', color: 'var(--cyan)' },
  { id: 'dinner', label: 'Dinner', color: 'var(--violet)' },
  { id: 'snacks', label: 'Snacks', color: 'var(--rose)' },
]

export type Per100g = Record<NutrientKey, number | null>

export interface Entry {
  id: string
  date: string // YYYY-MM-DD (local)
  meal: Meal
  name: string // "Eggs"
  amount: string // "2 large"
  grams: number
  fdcId: number | null
  usdaDescription: string // "Egg, whole, cooked, fried"
  per100g: Per100g
  loggedAt: string // ISO date-time
  // Since Sprint 2, so "Your foods" can repeat it offline. Older entries don't have these.
  quantity?: number
  unit?: string // portion name ("cup") or "g"
  portions?: Portion[] // USDA servings for this food
  portionsPartial?: boolean // true if USDA's full list wasn't available (offline)
}

export interface Total {
  value: number // sum of the foods that have data
  missing: number // how many foods have no USDA value for this nutrient
  count: number // foods counted
}

export type Totals = Record<NutrientKey, Total>

const KEYS: NutrientKey[] = [
  'calories',
  'protein',
  'fiber',
  'carbs',
  'fat',
  'saturatedFat',
  'sodium',
  'addedSugars',
  'vitaminD',
  'calcium',
  'iron',
  'potassium',
]

export function nutrientOf(entry: Entry, key: NutrientKey): number | null {
  const per100 = entry.per100g[key]
  return per100 === null || per100 === undefined ? null : (per100 * entry.grams) / 100
}

export function totals(entries: Entry[]): Totals {
  const result = {} as Totals
  for (const key of KEYS) {
    let value = 0
    let missing = 0
    for (const e of entries) {
      const v = nutrientOf(e, key)
      if (v === null) missing++
      else value += v
    }
    result[key] = { value, missing, count: entries.length }
  }
  return result
}

export function newEntryId(): string {
  return crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

// USDA's "NFS" / "NS as to ..." mean "not further specified": noise on screen. Stored names stay as they are.
export const plainUsdaName = (description: string) => description.replace(/,\s*(NFS|NS as to [^,]+)$/, '')

// "2 large · 92 g", but just "500 g" when it was logged in grams.
export const amountWithGrams = (e: Entry) => (/^[\d.]+ g$/.test(e.amount) ? e.amount : `${e.amount} · ${formatAmount(e.grams)} g`)

// Display: whole numbers from 10 up, one decimal below (e.g. 2.5 µg vitamin D).
export function formatAmount(value: number): string {
  if (value >= 10 || value === 0) return Math.round(value).toLocaleString()
  return (Math.round(value * 10) / 10).toLocaleString()
}
