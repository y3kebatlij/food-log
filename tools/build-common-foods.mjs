// Rebuilds src/lib/commonFoods.json: USDA numbers and portions for the built-in common foods.
// Every value comes from USDA through the food-log-api Worker; nothing is typed in by hand.
//
// Usage (food-log folder): node tools/build-common-foods.mjs
//   --branded-only   refresh just the brand products below (fast)
// The passcode and USDA key are read from worker/.dev.vars and never printed.

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')
const API = process.env.WORKER ?? 'https://food-log-api.eyuelkt.workers.dev'
const OUT = join(root, 'src', 'lib', 'commonFoods.json')
const secret = (name) =>
  readFileSync(join(root, 'worker', '.dev.vars'), 'utf8')
    .split(/\r?\n/)
    .find((l) => l.startsWith(`${name}=`))
    .slice(name.length + 1)
    .trim()
    .replace(/^"|"$/g, '')
const passcode = secret('APP_PASSCODE')

const get = async (path) => {
  const res = await fetch(API + path, { headers: { 'X-Passcode': passcode } })
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`)
  return res.json()
}

// Exact USDA descriptions, grouped by food. The first one in a group is the default match.
const FOODS = {
  eggs: ['Egg, whole, cooked, fried', 'Egg, whole, cooked, hard-boiled', 'Egg, whole, cooked, scrambled', 'Egg, whole, cooked, poached'],
  oatmeal: [
    'Oatmeal, regular or quick, made with milk, no added fat',
    'Oatmeal, regular or quick, made with water, no added fat',
    'Oatmeal, regular or quick, made with non-dairy milk, no added fat',
    'Oatmeal, regular or quick, made with milk, fat added',
    'Oats, raw',
  ],
  'protein-powder': ['Nutritional powder mix, protein, NFS', 'Nutritional powder mix, whey based, NFS', 'Nutritional powder mix, high protein, NFS'],
  'protein-shake': [
    'Nutritional drink or shake, high protein, ready-to-drink, NFS',
    'Nutritional drink or shake, high protein, light, ready-to-drink, NFS',
  ],
  milk: [
    'Milk, reduced fat (2%)',
    'Milk, whole',
    'Milk, fat free (skim)',
    'Almond milk, unsweetened',
    'Oat milk',
    'Soy milk, unsweetened',
  ],
  pasta: [
    'Pasta with tomato-based sauce, home recipe',
    'Pasta with tomato-based sauce and meat, home recipe',
    'Pasta with tomato-based sauce and poultry, home recipe',
    'Pasta with cream sauce, home recipe',
    'Pasta, cooked',
  ],
  macaroni: [
    'Macaroni or noodles with cheese',
    'Macaroni or noodles with cheese and meat',
    'Macaroni or noodles with cheese and chicken or turkey',
    'Macaroni or noodles with cheese and tomato',
    'Pasta, cooked',
  ],
  'chicken-rice': [
    'Chicken or turkey and rice, no sauce',
    'Chicken or turkey and rice with tomato-based sauce',
    'Chicken or turkey and rice with cream sauce',
    'Chicken curry with rice',
    'Rice, fried, with chicken',
  ],
  'fish-rice': ['Fish and rice with tomato-based sauce', 'Fish and rice with cream sauce', 'Fish and rice with mushroom sauce', 'Fish curry with rice'],
  'beef-rice': [
    'Beef and rice, no sauce',
    'Beef and rice with tomato-based sauce',
    'Beef and rice with gravy',
    'Beef curry with rice',
    'Rice, fried, with beef',
  ],
  soup: ['Soup, NFS', 'Soup, vegetable', 'Soup, vegetable, with meat', 'Soup, chicken', 'Soup, chicken noodle', 'Soup, beef', 'Soup, lentil', 'Soup, tomato'],
  'store-soup': ['Soup, chicken noodle, canned', 'Soup, vegetable, canned', 'Soup, chicken, canned', 'Soup, lentil, canned', 'Soup, tomato, canned'],
  croissant: ['Croissant', 'Croissant, cheese', 'Croissant, chocolate'],
}

// Brand products from USDA's Branded database, put first in their group. USDA gives the numbers
// and the serving weight; `units` are what the label calls that serving.
const BRANDED = [
  {
    group: 'protein-powder',
    fdcId: 2507077, // "RAW ORGANIC PLANT-BASED PROTEIN 20 G MEAL REPLACEMENT SHAKE POWDER, CHOCOLATE"
    name: 'Garden of Life Raw Organic Meal, chocolate (protein powder)',
    units: ['scoop', 'serving'],
  },
]
const NUTRIENTS = { calories: 1008, protein: 1003, carbs: 1005, fat: 1004, saturatedFat: 1258, fiber: 1079, addedSugars: 1235, sodium: 1093, vitaminD: 1114, calcium: 1087, iron: 1089, potassium: 1092 }

async function addBranded(groups, foods) {
  for (const b of BRANDED) {
    const res = await fetch(`https://api.nal.usda.gov/fdc/v1/food/${b.fdcId}?api_key=${encodeURIComponent(secret('USDA_API_KEY'))}`)
    if (!res.ok) throw new Error(`USDA ${b.fdcId}: HTTP ${res.status}`)
    const food = await res.json()
    const amount = (id) => food.foodNutrients.find((n) => n.nutrient?.id === id)?.amount ?? null
    const per100g = Object.fromEntries(Object.entries(NUTRIENTS).map(([key, id]) => [key, amount(id)]))
    // Brand labels give vitamin D in IU: 40 IU = 1 µg.
    if (per100g.vitaminD === null && amount(1110) !== null) per100g.vitaminD = Math.round((amount(1110) / 40) * 10) / 10
    if (!(food.servingSize > 0) || !/^(g|grm)$/i.test(food.servingSizeUnit)) throw new Error(`USDA ${b.fdcId}: no serving weight in grams`)
    foods[b.fdcId] = { fdcId: b.fdcId, description: b.name, dataType: 'Branded', per100g, portions: b.units.map((u) => ({ label: `1 ${u}`, grams: food.servingSize })) }
    groups[b.group] = [b.fdcId, ...groups[b.group].filter((id) => id !== b.fdcId)]
    console.log(`${b.name}: USDA "${food.description}", ${food.servingSize} g per serving`)
  }
}

const save = (groups, foods) =>
  writeFileSync(OUT, JSON.stringify({ source: 'USDA FoodData Central', builtOn: new Date().toLocaleDateString('en-CA'), groups, foods }, null, 1) + '\n')

if (process.argv.includes('--branded-only')) {
  const current = JSON.parse(readFileSync(OUT, 'utf8'))
  await addBranded(current.groups, current.foods)
  save(current.groups, current.foods)
  process.exit(0)
}

const foods = {} // fdcId -> match + portions
const groups = {}
for (const [key, names] of Object.entries(FOODS)) {
  groups[key] = []
  for (const name of names) {
    const { matches } = await get(`/search?n=20&q=${encodeURIComponent(name)}`)
    const m = matches.find((x) => x.description === name)
    if (!m) throw new Error(`USDA has no exact match for "${name}". Closest: ${matches.slice(0, 3).map((x) => x.description).join(' | ')}`)
    foods[m.fdcId] = { ...m, portions: [] }
    groups[key].push(m.fdcId)
  }
}
const ids = Object.keys(foods)
for (let i = 0; i < ids.length; i += 12) {
  const { portions } = await get(`/portions?ids=${ids.slice(i, i + 12).join(',')}`)
  for (const [id, list] of Object.entries(portions)) foods[id].portions = list
}
const empty = Object.values(foods).filter((f) => !f.portions.length).map((f) => f.description)
if (empty.length) console.warn('No USDA portions for:', empty.join(' | '))

await addBranded(groups, foods)
save(groups, foods)
console.log(`${Object.keys(groups).length} foods, ${ids.length} USDA entries saved to src/lib/commonFoods.json`)
