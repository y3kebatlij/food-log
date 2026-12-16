// Foods you can add with one tap, no AI and no internet needed:
//   - Your foods: what you've logged before, most used first, with your last amount.
//   - Common foods: a built-in list. All numbers and portions come from USDA
//     (commonFoods.json, rebuilt with tools/build-common-foods.mjs).

import type { UsdaMatch } from './api'
import common from './commonFoods.json'
import { plainUsdaName, type Entry } from './entries'
import { GRAMS, amountLabel, friendlyPortions, unitName, type Portion } from './portions'

export interface QuickFood {
  key: string
  name: string
  hint: string // "2 large"
  quantity: number
  unit: string
  grams: number // for the whole amount; used if the unit is not available
  matches: UsdaMatch[] // first = default; the rest are choices under "Change"
  portions: Record<number, Portion[]>
  partial?: boolean // portions may be incomplete: ask USDA for the full list when online
  legacy?: boolean // last logged before Sprint 2, when matches were less reliable
  lastLoggedAt?: string
}

type Group = keyof typeof common.groups
const usda = common.foods as unknown as Record<string, UsdaMatch & { portions: Portion[] }>

function group(id: Group) {
  const rows = common.groups[id].map((fdcId) => usda[String(fdcId)])
  return {
    matches: rows.map(({ fdcId, description, dataType, per100g }): UsdaMatch => ({ fdcId, description, dataType, per100g })),
    portions: Object.fromEntries(rows.map((r) => [r.fdcId, r.portions])) as Record<number, Portion[]>,
  }
}

function commonFood(id: Group, name: string, quantity: number, unit: string): QuickFood {
  const g = group(id)
  const first = g.matches[0]
  const portion = friendlyPortions(g.portions[first.fdcId], first.description, 1).find((p) => unitName(p.label) === unit)
  return { key: `common-${id}`, name, hint: amountLabel(quantity, unit), quantity, unit, grams: quantity * (portion?.grams ?? 100), ...g }
}

// Asking for a "protein shake" can mean a bottle or a home-made one: offer powder under "Change" too.
function withChoicesFrom(food: QuickFood, other: QuickFood): QuickFood {
  return { ...food, matches: [...food.matches, ...other.matches], portions: { ...food.portions, ...other.portions } }
}

const powder = commonFood('protein-powder', 'Protein powder', 1, 'scoop')

const BY_ID = {
  eggs: commonFood('eggs', 'Eggs', 2, 'large'),
  oatmeal: commonFood('oatmeal', 'Oatmeal', 1, 'cup'),
  powder,
  shake: withChoicesFrom(commonFood('protein-shake', 'Protein shake (bottled)', 1, 'cup'), powder),
  pasta: commonFood('pasta', 'Pasta', 1, 'serving'),
  macaroni: commonFood('macaroni', 'Macaroni', 1, 'serving'),
  chickenRice: commonFood('chicken-rice', 'Chicken with rice', 1, 'serving'),
  fishRice: commonFood('fish-rice', 'Fish with rice', 1, 'serving'),
  beefRice: commonFood('beef-rice', 'Beef with rice', 1, 'serving'),
  soup: commonFood('soup', 'Homemade soup', 1, 'bowl'),
  storeSoup: commonFood('store-soup', 'Store-bought soup', 1, 'bowl'),
  croissant: commonFood('croissant', 'Croissant', 1, 'large croissant'),
  milk: commonFood('milk', 'Milk', 1, 'cup'),
}

export const COMMON_FOODS: QuickFood[] = Object.values(BY_ID)

function oatmealMade(withWhat: string): QuickFood {
  const { matches } = BY_ID.oatmeal
  const first = matches.filter((m) => m.description.includes(`made with ${withWhat}`))
  return { ...BY_ID.oatmeal, matches: [...first, ...matches.filter((m) => !first.includes(m))] }
}

// Names people say -> common food, so "oats" means cooked oatmeal and not a bag of dry oats.
const ALIASES: [RegExp, QuickFood][] = [
  [/^(cooked )?(oats?|oatmeal|porridge)( with milk)?$/, BY_ID.oatmeal],
  [/^(oats?|oatmeal|porridge) with water$/, oatmealMade('water')],
  [/^(oats?|oatmeal|porridge) with (almond|oat|soy|non-dairy) milk$/, oatmealMade('non-dairy milk')],
  [/^(whey )?protein( powder)?$|^whey$|^whey protein (shake|drink)s?$/, BY_ID.powder],
  [/^protein (shake|drink)s?$/, BY_ID.shake],
  [/^(pasta|spaghetti)( with (tomato )?sauce)?$/, BY_ID.pasta],
  [/^(mac|macaroni)( (and|&|n) cheese)?$/, BY_ID.macaroni],
  [/^chicken (and|with|&) rice$/, BY_ID.chickenRice],
  [/^fish (and|with|&) rice$/, BY_ID.fishRice],
  [/^beef (and|with|&) rice$/, BY_ID.beefRice],
  [/^(home ?made )?soup$/, BY_ID.soup],
  [/^(costco|store[- ]bought|canned) soup$/, BY_ID.storeSoup],
  [/^(costco |butter )?croissants?$/, BY_ID.croissant],
]

export function commonFoodFor(name: string, unit: string): QuickFood | undefined {
  const n = name.trim().toLowerCase().replace(/^(a|an|the|some)\s+/, '')
  const food = ALIASES.find(([pattern]) => pattern.test(n))?.[1] ?? milkFor(n)
  // "A protein shake" or "2 scoops of protein shake" is powder; by the cup or bottle it's a ready-made drink.
  return food === BY_ID.shake && /^(scoops?|servings?|shakes?|)$/i.test(unit.trim()) ? BY_ID.powder : food
}

export const isProteinPowder = (match: UsdaMatch | undefined) =>
  !!match && /powder/i.test(match.description) && /protein|whey/i.test(match.description)

const [reduced, whole, skim, almond, oat, soy] = common.groups.milk
const milkNames: Record<number, string> = {
  [reduced]: 'Milk (2%)',
  [whole]: 'Whole milk',
  [skim]: 'Skim milk',
  [almond]: 'Almond milk',
  [oat]: 'Oat milk',
  [soy]: 'Soy milk',
}
export const MILK = { ...group('milk'), names: milkNames }

// "oat milk" -> the Milk food with oat milk as the first choice.
function milkFor(name: string): QuickFood | undefined {
  const m = /^(?:unsweetened )?(?:(whole|skim|fat[- ]free|2%|reduced fat|almond|oat|soy) ?)?milk(?: 2%)?$/.exec(name)
  if (!m) return undefined
  const id = { whole, skim, 'fat free': skim, 'fat-free': skim, almond, oat, soy }[m[1] ?? ''] ?? reduced
  const { matches } = BY_ID.milk
  return { ...BY_ID.milk, matches: [...matches.filter((x) => x.fdcId === id), ...matches.filter((x) => x.fdcId !== id)] }
}

// ---------- Your foods ----------

export const MAX_YOURS = 15 // shown as buttons; typed names search all of them

export function yourFoodsFrom(entries: Entry[]): QuickFood[] {
  const groups = new Map<string, { last: Entry; count: number }>()
  for (const e of entries) {
    if (e.fdcId === null || !(e.grams > 0)) continue
    const key = `${e.name.trim().toLowerCase()}|${e.fdcId}`
    const g = groups.get(key)
    if (!g) groups.set(key, { last: e, count: 1 })
    else {
      g.count++
      if (e.loggedAt > g.last.loggedAt) g.last = e
    }
  }
  const foods = [...groups.entries()]
    .sort(([, a], [, b]) => b.count - a.count || b.last.loggedAt.localeCompare(a.last.loggedAt))
    .map(([key, { last }]) => fromEntry(key, last))
  // Two "Eggs, 2 large" (fried and boiled) would look the same: add the USDA name.
  const names = foods.map((f) => f.name.toLowerCase())
  return foods.map((f, i) =>
    names.indexOf(names[i]) === names.lastIndexOf(names[i]) ? f : { ...f, hint: `${f.hint} · ${plainUsdaName(f.matches[0].description)}` },
  )
}

// What you last logged under this name, whatever you logged most.
export function lastLogged(foods: QuickFood[], name: string): QuickFood | undefined {
  const n = name.trim().toLowerCase()
  return foods
    .filter((f) => f.name.trim().toLowerCase() === n)
    .sort((a, b) => (b.lastLoggedAt ?? '').localeCompare(a.lastLoggedAt ?? ''))[0]
}

function fromEntry(key: string, e: Entry): QuickFood {
  const fdcId = e.fdcId as number
  const { quantity, unit, portions } = amountOf(e)
  const logged: UsdaMatch = { fdcId, description: e.usdaDescription, dataType: 'USDA', per100g: e.per100g }
  // If it came from a common food, keep that food's other choices under "Change".
  const relatives = COMMON_FOODS.find((c) => c.matches.some((m) => m.fdcId === fdcId))
  return {
    key,
    name: e.name,
    hint: amountLabel(quantity, unit),
    quantity,
    unit,
    grams: e.grams,
    matches: [logged, ...(relatives?.matches.filter((m) => m.fdcId !== fdcId) ?? [])],
    // The built-in list has every portion; an older entry only has the one it was logged with.
    portions: { ...(portions.length ? { [fdcId]: portions } : {}), ...relatives?.portions },
    partial: !relatives && (!e.quantity || !!e.portionsPartial || portions.length === 0),
    legacy: !e.quantity,
    lastLoggedAt: e.loggedAt,
  }
}

// Foods logged before Sprint 2 only kept text like "2 large" and the grams: rebuild one portion from it.
function amountOf(e: Entry): { quantity: number; unit: string; portions: Portion[] } {
  if (e.quantity && e.unit) return { quantity: e.quantity, unit: e.unit, portions: e.portions ?? [] }
  const m = /^([\d.]+)\s+(.+)$/.exec(e.amount)
  const quantity = Number(m?.[1])
  if (m && quantity > 0 && m[2] !== GRAMS) {
    const portions = [{ label: `1 ${m[2]}`, grams: e.grams / quantity }]
    const friendly = friendlyPortions(portions, e.usdaDescription, 1)[0]
    if (friendly) return { quantity, unit: unitName(friendly.label), portions }
  }
  return { quantity: Math.round(e.grams), unit: GRAMS, portions: [] }
}
