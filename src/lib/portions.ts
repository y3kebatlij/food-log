// Story 3: turn the AI's "2 large eggs" into grams using USDA's own serving sizes.
// The AI's gram guess is only a fallback (it guessed 140-180 g for two eggs; USDA says 2 x 46 g).

export interface Portion {
  label: string // "1 large", "1 cup", "1 serving (typical)"
  grams: number // grams in ONE of that portion
}

export const GRAMS = 'g' // the always-available unit

export interface Amount {
  quantity: number
  unit: string // a portion label without the leading "1 " ("large", "cup"), or GRAMS
  grams: number
}

export const unitName = (label: string) => label.replace(/^1\s+/, '')

const SYNONYMS: Record<string, string[]> = {
  tbsp: ['tablespoon', 'tbsp'],
  tablespoon: ['tablespoon', 'tbsp'],
  tsp: ['teaspoon', 'tsp'],
  teaspoon: ['teaspoon', 'tsp'],
  cup: ['cup'],
  slice: ['slice'],
  piece: ['piece'],
  large: ['large'],
  medium: ['medium', 'regular'],
  small: ['small'],
  'fl oz': ['fl oz'],
}

const GRAM_UNITS = ['g', 'gram', 'grams']
const OZ_UNITS = ['oz', 'ounce', 'ounces']
const GENERIC_UNITS = ['serving', 'servings', 'piece', 'pieces', 'whole', 'item', '']

const singular = (w: string) => w.toLowerCase().replace(/(ies)$/, 'y').replace(/(es|s)$/, '')

export function pickAmount(food: { name: string; quantity: number; unit: string; grams: number }, portions: Portion[]): Amount {
  const unit = food.unit.trim().toLowerCase()
  const qty = food.quantity > 0 ? food.quantity : 1

  if (GRAM_UNITS.includes(unit)) return { quantity: round(qty), unit: GRAMS, grams: qty }
  if (OZ_UNITS.includes(unit)) return { quantity: round(qty * 28.35), unit: GRAMS, grams: qty * 28.35 }

  const nameWords = food.name.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2).map(singular)
  const generic = GENERIC_UNITS.includes(unit)
  // "serving" is not a real unit: it would match "1 serving (typical)" ahead of "1 banana".
  const unitWords = generic ? [] : (SYNONYMS[unit] ?? [singular(unit)])

  let best: { p: Portion; score: number } | null = null
  for (const p of portions) {
    const label = p.label.toLowerCase()
    let score = 0
    if (unitWords.some((w) => label.includes(w))) score += 4
    if (nameWords.some((w) => label.includes(w))) score += generic ? 3 : 2 // "1 banana", "1 egg"
    if (/\b(medium|regular)\b/.test(label)) score += 0.5 // the usual size among several
    if (/snack-size|crust not eaten|cubic inch|linear inch|school container/.test(label)) score -= 2
    if (generic && /serving \(typical\)/.test(label)) score += 2
    if (generic && /^1 (large|medium|small)$/.test(label)) score += 2 // SR eggs: "1 large"
    if (score > (best?.score ?? 0)) best = { p, score }
  }

  if (best && best.score >= 2) {
    return { quantity: qty, unit: unitName(best.p.label), grams: qty * best.p.grams }
  }
  // No USDA portion fits: use the AI's estimate in grams (editable on the confirm screen).
  return { quantity: round(food.grams), unit: GRAMS, grams: food.grams }
}

export function gramsFor(quantity: number, unit: string, portions: Portion[]): number {
  if (unit === GRAMS) return quantity
  const p = portions.find((x) => unitName(x.label) === unit)
  return p ? quantity * p.grams : quantity
}

const round = (n: number) => Math.round(n * 10) / 10
