// Checks how the Worker understands everyday phrases, using the real AI and USDA.
//
// Usage: run `npx.cmd wrangler dev --port 8787` in worker/, then here: npm.cmd run test:worker
// To check the live Worker instead, set WORKER to its address first.
// The passcode is read from worker/.dev.vars and never printed.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const API = process.env.WORKER ?? 'http://127.0.0.1:8787'
const passcode = readFileSync(join(import.meta.dirname, '..', 'worker', '.dev.vars'), 'utf8')
  .split(/\r?\n/)
  .find((l) => l.startsWith('APP_PASSCODE='))
  .slice('APP_PASSCODE='.length)
  .trim()

const has = (foods, pattern) => foods.some((f) => pattern.test(f.name))
const count = (foods, pattern) => foods.filter((f) => pattern.test(f.name)).length
const top = (foods) => foods[0]?.matches[0]?.description ?? ''

// [what you say, what must be true]
const CASES = [
  ['2 eggs', (f) => f.length === 1 && f[0].quantity === 2 && /^Egg/.test(top(f))],
  ['1 bowl of chicken noodle soup', (f) => f.length === 1 && f[0].unit === 'bowl' && /^Soup, chicken noodle/.test(top(f))],
  ['chicken with rice', (f) => f.length === 1 && /rice/i.test(top(f))],
  ['fish with rice', (f) => f.length === 1 && /rice/i.test(top(f))],
  ['beef with rice', (f) => f.length === 1 && /rice/i.test(top(f))],
  ['6 oz chicken with rice', (f) => f.length === 2 && f[0].quantity === 6 && f[0].unit === 'oz' && has(f, /rice/i)],
  ['1 cup of rice and 200 g of salmon', (f) => f.length === 2 && f.some((x) => /rice/i.test(x.name) && x.quantity === 1 && x.unit === 'cup') && f.some((x) => /salmon/i.test(x.name) && x.quantity === 200 && x.unit === 'g')],
  ['3 scoops of whey protein with almond milk', (f) => f.length === 2 && f[0].quantity === 3 && f[0].unit === 'scoop' && /almond milk/i.test(f[1].name)],
  ['500 gm of oats', (f) => f.length === 1 && f[0].quantity === 500 && /^g/.test(f[0].unit)],
  ['a bowl of oatmeal with milk', (f) => f.length === 1 && /made with milk/.test(top(f))],
  ['1 cup of oats with water', (f) => f.length === 1 && /made with water/.test(top(f))],
  ['oatmeal with almond milk', (f) => f.length === 1 && /made with non-dairy milk/.test(top(f))],
  ['2 scoops of protein shake with milk', (f) => f.length === 2 && f[0].unit.startsWith('scoop') && /milk/i.test(f[1].name)],
  ['1 scoop protein powder with oat milk', (f) => f.length === 2 && /oat milk/i.test(f[1].name)],
  ['a protein bar and milk chocolate', (f) => count(f, /milk(?! chocolate)/i) === 0],
  ['1 scoop of protein with water and a coffee with milk', (f) => count(f, /^(2% )?milk/i) <= 1 && has(f, /coffee/i)],
  ['two eggs, toast with butter and a coffee with milk', (f) => ['egg', 'toast', 'butter', 'coffee', 'milk'].every((w) => has(f, new RegExp(w, 'i')))],
]

let failed = 0
for (const [text, ok] of CASES) {
  const res = await fetch(`${API}/parse`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Passcode': passcode },
    body: JSON.stringify({ text }),
  }).catch((err) => ({ ok: false, status: err.message }))
  const foods = res.ok ? (await res.json()).foods : []
  const pass = res.ok && ok(foods)
  if (!pass) failed++
  const got = res.ok ? foods.map((f) => `${f.quantity} ${f.unit} ${f.name} [${f.matches[0]?.description ?? 'no match'}]`).join(' + ') : `HTTP ${res.status}`
  console.log(`${pass ? 'PASS' : 'FAIL'}  "${text}" -> ${got}`)
}
console.log(`\n${CASES.length - failed} passed, ${failed} failed.`)
process.exit(failed ? 1 : 0)
