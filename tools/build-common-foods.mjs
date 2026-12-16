// Rebuilds src/lib/commonFoods.json: USDA numbers and portions for the built-in common foods.
// Every value comes from USDA through the food-log-api Worker; nothing is typed in by hand.
//
// Usage (food-log folder): node tools/build-common-foods.mjs
// The passcode is read from worker/.dev.vars and never printed.

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')
const API = process.env.WORKER ?? 'https://food-log-api.eyuelkt.workers.dev'
const passcode = readFileSync(join(root, 'worker', '.dev.vars'), 'utf8')
  .split(/\r?\n/)
  .find((l) => l.startsWith('APP_PASSCODE='))
  .slice('APP_PASSCODE='.length)
  .trim()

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

writeFileSync(join(root, 'src', 'lib', 'commonFoods.json'), JSON.stringify({ source: 'USDA FoodData Central', builtOn: new Date().toLocaleDateString('en-CA'), groups, foods }, null, 1) + '\n')
console.log(`${Object.keys(groups).length} foods, ${ids.length} USDA entries saved to src/lib/commonFoods.json`)
