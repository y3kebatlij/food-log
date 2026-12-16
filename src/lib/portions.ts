// Turns "2 large eggs" or "1 bowl of soup" into grams using USDA's own serving sizes.
// The AI's gram guess is only a fallback (it guessed 140-180 g for two eggs; USDA says 2 x 46 g).

export interface Portion {
  label: string // "1 large", "1 cup", "1 serving (typical)"
  grams: number // grams in ONE of that portion
}

export const GRAMS = 'g' // the always-available unit
export const DEFAULT_BOWL_CUPS = 1.5 // changed in Settings > My bowl

export interface Amount {
  quantity: number
  unit: string // a portion label without the leading "1 " ("large", "cup"), or GRAMS
  grams: number
}

export const unitName = (label: string) => label.replace(/^1\s+/, '')

const round = (n: number) => Math.round(n * 10) / 10
const round2 = (n: number) => Math.round(n * 100) / 100

// ---------- Friendly units ----------
// USDA lists odd or brand-only servings ("1 cup, dry, yields", "1 linear inch", "1 RACC").
// Keep the ones a person would use, in plain words, and add "bowl" from the user's own bowl size.

const ODD_UNITS =
  /yields|\b(linear|cubic|surface) inch|crust not eaten|snack-size|\bRACC\b|keurig|microwave cup|school container|package, prepared|^unit \(|myoplex|monster milk|slim fast|beneprotein|reliv/i
const NO_BOWL = /^(milk|almond milk|oat milk|soy milk|egg|bread|beverages?|nutritional|coffee|tea|juice|water|oil|butter|sugar)\b/i

export function friendlyPortions(raw: Portion[], food: string, bowlCups: number): Portion[] {
  const out: Portion[] = []
  const add = (unit: string, grams: number) => {
    if (grams > 0 && !out.some((p) => unitName(p.label) === unit)) out.push({ label: `1 ${unit}`, grams })
  }

  // Plain "cup" and "scoop" win over variants like "cup shells" or "scoop, NFS".
  const cups = raw.filter((p) => /^1 cup\b/i.test(p.label) && !ODD_UNITS.test(unitName(p.label)))
  const cup = cups.find((p) => /^1 cup(, cooked)?$/i.test(p.label)) ?? cups[0]
  const scoops = raw.filter((p) => /^1 scoop\b/i.test(p.label))
  const scoop = scoops.find((p) => /^1 scoop(, NFS)?$/i.test(p.label)) ?? scoops[0]
  if (cup) add('cup', cup.grams)
  if (cup && !NO_BOWL.test(food)) add('bowl', Math.round(cup.grams * bowlCups))
  if (scoop) add('scoop', scoop.grams)

  let serving: Portion | undefined
  for (const p of raw) {
    const unit = unitName(p.label)
    if (ODD_UNITS.test(unit) || /^(cup|bowl|scoop)\b/i.test(unit)) continue
    if (/^serving\b/i.test(unit)) {
      serving ??= p
      continue
    }
    const plain = unit
      .replace(/\s*\([^)]*\)/g, '') // medium (7" to 7-7/8" long)
      .replace(/\s+([A-Z]\.){2,}[A-Z]?.*$/, '') // packet D.E.L.T.A
      .replace(/,\s*regular$/i, '')
      .replace(/\bmedium or regular\b/i, 'medium')
      .replace(/^tablespoon$/i, 'tbsp')
      .replace(/^teaspoon$/i, 'tsp')
      .replace(/^(single serving|individual) container$/i, 'container')
      .replace(/^croissant, (\w+)$/i, '$1 croissant')
      .replace(/,\s*(NFS|any size)$/i, '')
    if (plain) add(plain, p.grams)
  }
  const list = out.slice(0, 8)
  if (serving) list.push({ label: '1 serving', grams: serving.grams })
  return list
}

// ---------- Showing and stepping amounts ----------

const FRACTIONS: Record<string, string> = { '0.25': '¼', '0.5': '½', '0.75': '¾' }
const NEVER_PLURAL = /^(g|oz|fl oz|tbsp|tsp|large|medium|small|extra large|jumbo)$/i

export function unitLabel(unit: string, quantity: number): string {
  if (unit === GRAMS) return 'grams'
  if (!(quantity > 1) || NEVER_PLURAL.test(unit) || !/^[a-z]+( [a-z]+)?$/i.test(unit) || /s$/i.test(unit)) return unit
  if (/(ch|sh|x)$/i.test(unit)) return `${unit}es`
  if (/[^aeiou]y$/i.test(unit)) return `${unit.slice(0, -1)}ies`
  return `${unit}s`
}

// "3 large", "1½ cups", "2 large croissants", "500 g"
export function amountLabel(quantity: number, unit: string): string {
  const q = round2(quantity)
  if (unit === GRAMS) return `${q} g`
  const part = FRACTIONS[String(round2(q % 1))]
  const number = part ? `${Math.floor(q) || ''}${part}` : String(q)
  return `${number} ${unitLabel(unit, q)}`
}

// What one tap on − or + changes: grams by 25, cups / bowls / servings by a half, the rest by 1.
export const stepFor = (unit: string) => (unit === GRAMS ? 25 : /^(cup|bowl|serving)$/.test(unit) ? 0.5 : 1)

// Moves to the next multiple of the step (92 g, + -> 100 g), and never down to 0.
export function stepQuantity(quantity: number, unit: string, direction: 1 | -1): number {
  const step = stepFor(unit)
  const q = Number.isFinite(quantity) && quantity > 0 ? quantity : 0
  if (direction === 1) return round2((Math.floor(q / step + 1e-6) + 1) * step)
  const next = (Math.ceil(q / step - 1e-6) - 1) * step
  return round2(next > 0 ? next : Math.min(q || step, step))
}

// ---------- The AI's amount -> a portion ----------

const SYNONYMS: Record<string, string[]> = {
  tbsp: ['tablespoon', 'tbsp'],
  tablespoon: ['tablespoon', 'tbsp'],
  tsp: ['teaspoon', 'tsp'],
  teaspoon: ['teaspoon', 'tsp'],
  medium: ['medium', 'regular'],
}

const GRAM_UNITS = ['g', 'gm', 'gms', 'gram', 'grams']
const OZ_UNITS = ['oz', 'ounce', 'ounces']
// "Use the usual portion": a serving, or the food itself ("1 medium croissant").
const GENERIC_UNITS = ['serving', 'servings', 'shake', 'shakes', 'portion', 'plate', 'piece', 'pieces', 'whole', 'item', '']

const singular = (w: string) => w.toLowerCase().replace(/(ies)$/, 'y').replace(/(es|s)$/, '')

// `portions` is the friendly list, so every unit picked here is one the screen can show.
export function pickAmount(food: { name: string; quantity: number; unit: string; grams: number }, portions: Portion[]): Amount {
  const unit = food.unit.trim().toLowerCase()
  const qty = food.quantity > 0 ? food.quantity : 1

  if (GRAM_UNITS.includes(unit)) return { quantity: round(qty), unit: GRAMS, grams: qty }
  if (OZ_UNITS.includes(unit)) return { quantity: round(qty * 28.35), unit: GRAMS, grams: qty * 28.35 }

  const nameWords = food.name.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2).map(singular)
  const generic = GENERIC_UNITS.includes(unit)
  // "serving" is not a real unit: it would match "1 serving" ahead of "1 banana".
  const unitWords = generic ? [] : (SYNONYMS[unit] ?? [singular(unit)])

  let best: { p: Portion; score: number } | null = null
  for (const p of portions) {
    const label = p.label.toLowerCase()
    let score = 0
    if (unitWords.some((w) => label.includes(w))) score += 4
    if (nameWords.some((w) => label.includes(w))) score += generic ? 3 : 2 // "1 banana", "1 egg"
    if (/\b(medium|regular)\b/.test(label)) score += 0.5 // the usual size among several
    if (generic && /^1 serving$/.test(label)) score += 2
    if (generic && /^1 (large|medium|small)$/.test(label)) score += 2 // SR eggs: "1 large"
    if (score > (best?.score ?? 0)) best = { p, score }
  }

  if (best && best.score >= 2) {
    return { quantity: qty, unit: unitName(best.p.label), grams: qty * best.p.grams }
  }
  // No USDA portion fits: use the AI's estimate in grams (editable on the confirm screen).
  return { quantity: round(food.grams), unit: GRAMS, grams: food.grams }
}

// After picking another match: the same amount in the new food's units.
// "3 large croissants" -> "3 croissants"; if no unit fits, keep the same weight.
export function convertAmount(name: string, quantity: number, units: string[], grams: number, portions: Portion[]): Amount {
  for (const unit of units) {
    if (portions.some((p) => unitName(p.label) === unit)) return { quantity, unit, grams: gramsFor(quantity, unit, portions) }
    for (const word of [unit, unit.split(' ').at(-1) ?? unit]) {
      const a = pickAmount({ name, quantity, unit: word, grams }, portions)
      if (a.unit !== GRAMS) return a
    }
  }
  return { quantity: round(grams), unit: GRAMS, grams }
}

// 0 when the unit isn't known, so a missing portion can never be saved as "1 g".
export function gramsFor(quantity: number, unit: string, portions: Portion[]): number {
  if (unit === GRAMS) return quantity
  const p = portions.find((x) => unitName(x.label) === unit)
  return p ? quantity * p.grams : 0
}
