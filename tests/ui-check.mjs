// UI check: drives the app in a headless copy of the laptop's Chrome at iPhone 16 size,
// runs the sprint's acceptance checks and saves screenshots to tests/output/ (gitignored).
//
// Usage (VS Code terminal, food-log folder, with `npm.cmd run dev` running in another terminal):
//   npm.cmd run test:ui
//
// Every run starts from an empty profile (a fresh browser profile), so it never touches
// the data in your own browser. The passcode is read from worker/.dev.vars and never printed.

import { chromium } from 'playwright-core'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const BASE = process.env.APP_URL ?? 'http://localhost:5173'
const OUT = join(import.meta.dirname, 'output')
const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  `${process.env.LOCALAPPDATA}/Google/Chrome/Application/chrome.exe`,
].find((p) => existsSync(p))

mkdirSync(OUT, { recursive: true })

const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
async function attempt(name, fn) {
  try {
    await fn()
  } catch (err) {
    check(name, false, String(err.message ?? err).split('\n')[0])
  }
}
const shot = (page, name, fullPage = false) => page.screenshot({ path: join(OUT, `${name}.png`), fullPage })

function readPasscode() {
  try {
    const line = readFileSync(join(import.meta.dirname, '..', 'worker', '.dev.vars'), 'utf8')
      .split(/\r?\n/)
      .find((l) => l.startsWith('APP_PASSCODE='))
    return line ? line.slice('APP_PASSCODE='.length).trim() : ''
  } catch {
    return ''
  }
}

// Sample meals for the Today checks (per 100 g, like the Worker returns; null = USDA has no value).
const n = (calories, protein, fiber, carbs, fat, saturatedFat, sodium, addedSugars, vitaminD, calcium, iron, potassium) => ({
  calories, protein, fiber, carbs, fat, saturatedFat, sodium, addedSugars, vitaminD, calcium, iron, potassium,
})
const SAMPLE_MEALS = [
  { meal: 'breakfast', name: 'Eggs', amount: '2 large', grams: 100, per100g: n(196, 13.6, 0, 0.83, 14.8, 4.32, 207, null, 2.2, 62, 1.89, 152) },
  { meal: 'lunch', name: 'Pepperoni pizza', amount: '2 slices', grams: 300, per100g: n(290, 12, 2, 31, 13, 5.5, 700, 3, 0.2, 180, 2.4, 190) },
  { meal: 'dinner', name: 'Cheeseburger', amount: '1 burger', grams: 220, per100g: n(260, 14, 1.2, 25, 12, 5, 450, 4, 0.1, 110, 2.5, 220) },
  { meal: 'snacks', name: 'Mystery bar', amount: '1 bar', grams: 50, per100g: n(null, 20, null, null, null, null, null, null, null, null, null, null) },
]

// Fixed Worker answers for the story 3 checks (the real Worker is tested separately).
const WORKER = 'https://food-log-api.eyuelkt.workers.dev'
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Content-Type, X-Passcode' }
const match = (fdcId, description, per100g) => ({ fdcId, description, dataType: 'SR Legacy', per100g })
const MOCK_FOODS = [
  { name: 'eggs', quantity: 2, unit: 'large', grams: 140, usdaQuery: 'egg whole fried', matches: [match(1, 'Egg, whole, cooked, fried', n(196, 13.6, 0, 0.83, 14.8, 4.32, 207, null, 2.2, 62, 1.89, 152))] },
  { name: 'toast', quantity: 1, unit: 'slice', grams: 30, usdaQuery: 'bread white toasted', matches: [match(2, 'Bread, white, toasted', n(293, 10.4, 2.5, 54, 3.9, 0.9, 495, null, 0, 232, 3.7, 129)), match(3, 'Bread, whole wheat, toasted', n(306, 13, 6.8, 51, 4.3, 0.9, 470, null, 0, 160, 2.8, 290))] },
  { name: 'coffee', quantity: 1, unit: 'cup', grams: 240, usdaQuery: 'coffee brewed', matches: [match(4, 'Coffee, brewed', n(1, null, 0, 0, 0, 0, 2, 0, 0, 2, 0, 49))] },
  { name: 'mystery sauce', quantity: 1, unit: 'tbsp', grams: 15, usdaQuery: 'sauce', matches: [], lookupFailed: true },
]
const MOCK_PORTIONS = { 1: [{ label: '1 large', grams: 46 }], 2: [{ label: '1 medium or regular slice', grams: 25 }], 3: [{ label: '1 slice', grams: 32 }], 4: [{ label: '1 cup', grams: 237 }], 5: [{ label: '1 tbsp', grams: 16 }] }

async function mockWorker(page) {
  const ok = (route, body) => route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) })
  await page.route(`${WORKER}/parse`, (route) => ok(route, { foods: MOCK_FOODS }))
  await page.route(`${WORKER}/search*`, (route) => ok(route, { matches: [match(5, 'Sauce, generic', n(80, 1, 0, 10, 4, 1, 600, 5, 0, 10, 0.2, 50))] }))
  await page.route(`${WORKER}/portions*`, (route) => {
    const ids = new URL(route.request().url()).searchParams.get('ids').split(',')
    ok(route, { portions: Object.fromEntries(ids.map((id) => [id, MOCK_PORTIONS[id] ?? []])) })
  })
}

// Writes entries for today straight into the test browser's IndexedDB (never your own browser).
async function seedEntries(page, meals, replace = false) {
  await page.evaluate(
    async ({ meals, replace }) => {
      const d = new Date()
      const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open('food-log')
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
      const tx = db.transaction('entries', 'readwrite')
      const store = tx.objectStore('entries')
      if (replace) store.clear()
      meals.forEach((m, i) =>
        store.put({ ...m, id: `test-${i}-${m.name}`, date: today, fdcId: m.fdcId ?? null, usdaDescription: '', loggedAt: new Date(Date.now() + i).toISOString() }),
      )
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve
        tx.onerror = () => reject(tx.error)
      })
      db.close()
    },
    { meals, replace },
  )
}

if (!CHROME) {
  console.error('Chrome not found.')
  process.exit(1)
}

const browser = await chromium.launch({ executablePath: CHROME, headless: true })
const context = await browser.newContext({
  viewport: { width: 393, height: 852 }, // iPhone 16
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  colorScheme: 'light', // like your laptop: proves Dark is the default anyway
})
const page = await context.newPage()
const consoleErrors = []
// The deliberate wrong-passcode (401) and AI-unavailable (503) tests make the browser log those; expected.
page.on('console', (m) => m.type() === 'error' && !/status of (401|503)/.test(m.text()) && consoleErrors.push(m.text()))
page.on('pageerror', (e) => consoleErrors.push(e.message))

const noSideScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)

try {
  await page.goto(BASE, { waitUntil: 'networkidle' })

  // 1. Today, first run, dark by default
  await attempt('1. Today opens in dark theme', async () => {
    const theme = await page.evaluate(() => document.documentElement.dataset.theme)
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    check('1. Today opens in dark theme', theme === 'dark' && bg === 'rgb(15, 27, 36)', `theme=${theme}, bg=${bg}`)
  })
  await attempt('1. Empty state shows "Set up profile"', async () => {
    check('1. Empty state shows "Set up profile"', await page.getByRole('button', { name: 'Set up profile' }).isVisible())
  })
  check('1. No sideways scrolling (Today)', await noSideScroll())
  await shot(page, '01-today-empty')

  // 2. Empty form shows each field's error
  await attempt('2. Empty form shows errors', async () => {
    await page.getByRole('button', { name: 'Set up profile' }).click()
    await page.getByRole('button', { name: 'Save details' }).click()
    const expected = ['Enter an age', 'Enter a weight', 'Enter feet', 'Choose one.']
    const counts = await Promise.all(expected.map((t) => page.getByText(t).count()))
    check('2. Empty form shows errors', counts.every((c) => c > 0) && counts[3] === 2, `age/weight/feet/choose: ${counts.join('/')}`)
  })
  await shot(page, '02-settings-errors', true)

  // 3. Fill and save: toast, BMI, targets
  await attempt('3. Save details', async () => {
    await page.getByLabel('Age').fill('30')
    await page.getByLabel('Weight').fill('180')
    await page.getByLabel('Height (feet)').fill('5')
    await page.getByLabel('Height (inches)').fill('10')
    await page.getByLabel('Male', { exact: true }).check()
    await page.getByLabel('Activity level').selectOption('moderate')
    await page.getByLabel('Lose', { exact: true }).check()
    await page.getByRole('button', { name: 'Save details' }).click()
    const toastShown = await page.getByText('Saved. Your daily targets are ready.').waitFor({ timeout: 3000 }).then(() => true, () => false)
    check('3. "Saved" message appears', toastShown)
    await shot(page, '03a-saved-toast')
    const bmiText = await page.locator('section[aria-labelledby="bmi-title"]').innerText()
    check('3. BMI shows 25.8, Overweight', bmiText.includes('25.8') && bmiText.includes('Overweight'))
    check('3. Calorie target 2260', (await page.locator('#target-calories').inputValue()) === '2260')
    check('3. Protein 131, fiber 32', (await page.locator('#target-protein').inputValue()) === '131' && (await page.locator('#target-fiber').inputValue()) === '32')
    check('3. Weight history has today', await page.getByText('180 lb').isVisible())
  })
  check('3. No sideways scrolling (Settings)', await noSideScroll())
  await shot(page, '03b-settings-saved', true)

  // 4. Custom protein target
  await attempt('4. Custom protein target', async () => {
    await page.locator('#target-protein').fill('150')
    await page.locator('#target-protein').blur()
    await page.getByText('Your own target. Suggested: 131 g.').waitFor({ timeout: 3000 })
    check('4. Custom protein target shows "Use suggested"', await page.getByRole('button', { name: 'Use suggested' }).isVisible())
  })

  // 5. Hide sodium, reload, everything still there
  await attempt('5. Data survives a reload', async () => {
    await page.getByRole('switch', { name: /Sodium/ }).uncheck()
    await page.waitForTimeout(300)
    await page.reload({ waitUntil: 'networkidle' })
    const age = await page.getByLabel('Age').inputValue()
    const protein = await page.locator('#target-protein').inputValue()
    const sodiumOn = await page.getByRole('switch', { name: /Sodium/ }).isChecked()
    check('5. Data survives a reload', age === '30' && protein === '150' && !sodiumOn, `age=${age}, protein=${protein}, sodium on=${sodiumOn}`)
  })

  // 6. Passcode connects to the live Worker
  await attempt('6. Passcode connects', async () => {
    const passcode = readPasscode()
    if (!passcode) throw new Error('No APP_PASSCODE in worker/.dev.vars')
    await page.getByLabel('Passcode').fill(passcode)
    await page.getByRole('button', { name: 'Save and test' }).click()
    await page.getByText('Connected. Meal lookups are ready.').waitFor({ timeout: 15000 })
    check('6. Passcode connects to the live Worker', true)
  })
  await attempt('6. Wrong passcode is refused', async () => {
    await page.getByLabel('Passcode').fill('wrong-passcode')
    await page.getByRole('button', { name: 'Save and test' }).click()
    await page.getByText('Passcode missing or wrong').waitFor({ timeout: 15000 })
    check('6. Wrong passcode shows a friendly error', true)
    await shot(page, '06-wrong-passcode')
    // Put the right one back so later checks see a working setup.
    await page.getByLabel('Passcode').fill(readPasscode())
    await page.getByRole('button', { name: 'Save and test' }).click()
    await page.getByText('Connected. Meal lookups are ready.').waitFor({ timeout: 15000 })
  })

  // 7. Appearance
  await attempt('7. Appearance switch', async () => {
    await page.getByLabel('Light', { exact: true }).check()
    const light = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    await shot(page, '07-light-theme')
    await page.getByLabel('Dark', { exact: true }).check()
    const dark = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    check('7. Light and Dark switch', light === 'rgb(246, 248, 250)' && dark === 'rgb(15, 27, 36)', `light=${light}, dark=${dark}`)
  })

  // Extras: Today shows targets, 200% text, offline banner
  await attempt('Extra: Today shows the calorie target', async () => {
    await page.getByRole('button', { name: 'Today' }).click()
    const card = await page.locator('.calorie-card').innerText()
    check('Extra: Today shows the calorie target', /2,260\s*left/.test(card) && card.includes('Goal 2,260'), card.replace(/\s+/g, ' '))
    await page.waitForTimeout(400) // let the tab fade and the toast finish
    await shot(page, '08-today-targets')
  })
  await attempt('Extra: 200% text size', async () => {
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'))
    check('Extra: No sideways scrolling at 200% text (Today)', await noSideScroll())
    await page.getByRole('button', { name: 'Settings' }).click()
    check('Extra: No sideways scrolling at 200% text (Settings)', await noSideScroll())
    await shot(page, '09-settings-200pct-text')
    await page.evaluate(() => (document.documentElement.style.fontSize = ''))
  })
  await attempt('Extra: Offline banner', async () => {
    await context.setOffline(true)
    await page.getByText("You're offline. Showing saved data.").waitFor({ timeout: 3000 })
    check('Extra: Offline banner appears', true)
    await shot(page, '10-offline')
    await context.setOffline(false)
  })

  // ---------- Step 3: Today screen (story 2), with sample meals put straight into storage ----------
  await attempt('S2. Today with sample meals', async () => {
    await seedEntries(page, SAMPLE_MEALS)
    await page.reload({ waitUntil: 'networkidle' })
    await page.getByRole('button', { name: 'Today' }).click()
    await page.waitForTimeout(300)
    const calories = await page.locator('.calorie-card').innerText()
    check('S2. Calories: 622 left, eaten 1,638, goal 2,260', /622\s*left/.test(calories) && calories.includes('1,638') && calories.includes('2,260'), calories.replace(/\s+/g, ' '))
    check('S2. Food with no calorie data is noted', calories.includes('1 food has no calorie data'))
    const nutrients = await page.locator('.nutrient-list').first().innerText()
    check('S2. Hidden nutrient (sodium) is not on Today', !nutrients.includes('Sodium'))
    check('S2. Saturated fat over limit shows "Over by 8.8 g" in text', nutrients.includes('Over by 8.8 g'))
    check('S2. Over-limit bar uses the warning color', (await page.locator('.bar-fill.is-over').count()) >= 1)
    check('S2. Added sugars notes 2 foods without data', nutrients.includes('2 foods without data'))
    check('S2. Protein shows progress vs custom target 150', /Protein[\s\S]*\/ 150 g/.test(nutrients))
    await shot(page, '11-today-with-meals', true)

    const meals = await page.locator('.meal-card').allInnerTexts()
    check('S2. Breakfast lists Eggs at 196 kcal', meals[0].includes('Eggs') && meals[0].includes('196 kcal'))
    check('S2. Lunch total 870 kcal', meals[1].includes('870 kcal'))
    check('S2. Dinner total 572 kcal', meals[2].includes('572 kcal'))
    check('S2. Snack with no data shows "not available", not 0', meals[3].includes('Mystery bar') && meals[3].includes('not available') && !meals[3].includes('0 kcal'))

    await page.getByRole('button', { name: 'More nutrients' }).click()
    const more = await page.locator('#more-nutrients').innerText()
    check('S2. More nutrients shows vitamin D, calcium, iron, potassium with % DV', ['Vitamin D', 'Calcium', 'Iron', 'Potassium'].every((t) => more.includes(t)) && more.includes('% DV'))
    await shot(page, '12-today-more-nutrients', true)

    // Turn sodium back on: it reappears, over its limit, with text
    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByRole('switch', { name: /Sodium/ }).check()
    await page.getByRole('button', { name: 'Today' }).click()
    await page.waitForTimeout(300)
    const withSodium = await page.locator('.nutrient-list').first().innerText()
    check('S2. Sodium turned back on: "Over by 997 mg"', withSodium.includes('Sodium') && withSodium.includes('Over by 997 mg'))
    check('S2. No sideways scrolling with meals', await noSideScroll())

    // A nutrient none of the foods have data for shows "Not available", not 0
    await seedEntries(page, [SAMPLE_MEALS[3]], true)
    await page.reload({ waitUntil: 'networkidle' })
    await page.waitForTimeout(300)
    const onlyBar = await page.locator('.nutrient-list').first().innerText()
    check('S2. No data at all shows "Not available"', /Fiber\s*Not available/.test(onlyBar))
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'))
    check('S2. No sideways scrolling at 200% text (Today with data)', await noSideScroll())
    await page.evaluate(() => (document.documentElement.style.fontSize = ''))
  })

  // ---------- Step 4: log a meal (story 3) ----------
  await attempt('S3. Log a meal (fixed answers)', async () => {
    await seedEntries(page, [], true) // start the day empty
    await page.reload({ waitUntil: 'networkidle' })
    await page.getByRole('button', { name: 'Today' }).click()
    await mockWorker(page)

    await page.getByRole('button', { name: 'Log a meal' }).click()
    await page.waitForTimeout(300)
    const focused = await page.evaluate(() => document.activeElement?.id)
    check('S3. "+" opens "Describe your meal" with the text box ready', focused === 'meal-text' && (await page.getByLabel('Describe your meal').isVisible()))
    check('S3. Dictation tip is shown', await page.getByText('tap the mic on your keyboard').isVisible())
    await shot(page, '13-log-describe')

    await page.getByRole('radio', { name: 'Lunch' }).check()
    await page.getByLabel('Describe your meal').fill('two eggs, toast, a coffee and some mystery sauce')
    await page.getByRole('button', { name: 'Find foods' }).click()
    await page.getByText('Check what was understood').waitFor({ timeout: 10000 })
    const cards = page.locator('.food-card')
    check('S3. Each food on its own row', (await cards.count()) === 4, `rows=${await cards.count()}`)
    const eggs = cards.filter({ hasText: 'Eggs' })
    check('S3. Eggs matched to USDA with amount from USDA serving (2 x large = 92 g)', (await eggs.locator('input').inputValue()) === '2' && (await eggs.locator('select').inputValue()) === 'large' && (await eggs.innerText()).includes('92 g'))
    check('S3. Calories and protein from USDA (180 kcal, 13 g)', (await eggs.innerText()).includes('180 kcal') && (await eggs.innerText()).includes('13 g protein'))
    const coffee = cards.filter({ hasText: 'Coffee' })
    check('S3. Missing USDA value shows "not available", not 0', (await coffee.innerText()).includes('protein not available'))
    const sauce = cards.filter({ hasText: 'Mystery sauce' })
    check('S3. Failed lookup shows Retry on that row only', await sauce.getByRole('button', { name: 'Retry' }).isVisible())
    check('S3. Save blocked until it is fixed or removed', await page.getByRole('button', { name: /Save to Lunch/ }).isDisabled())
    await shot(page, '14-log-review')

    await sauce.getByRole('button', { name: 'Retry' }).click()
    await sauce.getByText('Sauce, generic').waitFor({ timeout: 5000 })
    check('S3. Retry finds a match', true)

    await cards.filter({ hasText: 'Toast' }).getByRole('button', { name: /Change match/ }).click()
    await page.getByRole('listbox').getByRole('option').nth(1).click()
    await page.waitForTimeout(300)
    check('S3. Pick a better match from a short list', (await cards.filter({ hasText: 'Toast' }).innerText()).includes('Bread, whole wheat, toasted'))
    await shot(page, '15-log-changed-match')

    await eggs.locator('input').fill('3')
    check('S3. Changing the amount updates grams (3 x 46 = 138 g)', (await eggs.innerText()).includes('138 g'))
    await page.getByRole('button', { name: 'Remove Coffee' }).click()
    check('S3. Remove a row', (await cards.count()) === 3)

    await page.getByRole('button', { name: /Save to Lunch/ }).click()
    await page.getByText('Added to Lunch').waitFor({ timeout: 3000 })
    const lunch = await page.locator('.meal-card').nth(1).innerText()
    check('S3. Saved to Lunch; Today updates right away', lunch.includes('Eggs') && lunch.includes('3 large · 138 g') && lunch.includes('Toast'))
    await page.waitForTimeout(400) // let the sheet finish sliding away
    await shot(page, '16-today-after-save')
    await page.getByRole('button', { name: 'Undo' }).click()
    await page.waitForTimeout(300)
    check('S3. Undo removes the saved meal', (await page.locator('.meal-card').nth(1).innerText()).includes('Nothing logged yet'))
  })

  await attempt('S3. Errors keep your text', async () => {
    await page.route(`${WORKER}/parse`, (route) =>
      route.fulfill({ status: 503, headers: CORS, contentType: 'application/json', body: JSON.stringify({ error: 'ai_unavailable', message: 'The AI is unavailable right now. Try again.' }) }),
    )
    await page.getByRole('button', { name: 'Log a meal' }).click()
    await page.getByLabel('Describe your meal').fill('a banana')
    await page.getByRole('button', { name: 'Find foods' }).click()
    await page.getByText('The AI is unavailable right now').waitFor({ timeout: 5000 })
    check('S3. AI unavailable: friendly message, Retry, text kept', (await page.getByRole('alert').getByRole('button', { name: 'Retry' }).isVisible()) && (await page.getByLabel('Describe your meal').inputValue()) === 'a banana')
    await shot(page, '17-log-error')
    await context.setOffline(true)
    await page.getByRole('alert').getByRole('button', { name: 'Retry' }).click()
    await page.getByText("You're offline. Connect to the internet").waitFor({ timeout: 5000 })
    check('S3. Offline: friendly message, text kept', (await page.getByLabel('Describe your meal').inputValue()) === 'a banana')
    await context.setOffline(false)
    await page.unrouteAll({ behavior: 'ignoreErrors' })
    await page.getByRole('button', { name: 'Close' }).first().click()
  })

  // Review fix (2026-12-13): a food with no USDA calorie value must never count as 0 on the Save button.
  await attempt('S3. Save button with missing calories', async () => {
    await mockWorker(page)
    const noCal = { name: 'mystery bar', quantity: 1, unit: 'bar', grams: 50, usdaQuery: 'bar', matches: [match(6, 'Bar, unknown', n(null, 20, null, null, null, null, null, null, null, null, null, null))] }
    await page.route(`${WORKER}/parse`, (route) =>
      route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ foods: [MOCK_FOODS[0], noCal] }) }),
    )
    await page.getByRole('button', { name: 'Log a meal' }).click()
    await page.getByRole('radio', { name: 'Snacks' }).check()
    await page.getByLabel('Describe your meal').fill('two eggs and a mystery bar')
    await page.getByRole('button', { name: 'Find foods' }).click()
    await page.getByText('Check what was understood').waitFor({ timeout: 10000 })
    const save = page.getByRole('button', { name: /Save to Snacks/ })
    check('S3. Save total leaves out the food without calories (eggs only: 180 kcal)', (await save.innerText()).includes('180 kcal'), await save.innerText())
    check('S3. A note says calories are not available for 1 food', await page.getByText('Calories not available for 1 food').isVisible())
    await shot(page, '17b-log-missing-calories')
    await page.getByRole('button', { name: 'Remove Eggs' }).click()
    check('S3. Only foods without calories: button says "calories not available", not 0 kcal', (await save.innerText()).includes('calories not available') && !(await save.innerText()).includes('0 kcal'), await save.innerText())
    // Closing keeps a half-finished meal on purpose; go back to the text step so the next test starts clean.
    await page.getByRole('button', { name: 'Edit text' }).click()
    await page.getByLabel('Describe your meal').fill('')
    await page.getByRole('button', { name: 'Close' }).first().click()
    await page.unrouteAll({ behavior: 'ignoreErrors' })
  })

  await attempt('S3. Real lookup (live Worker, AI and USDA)', async () => {
    await page.getByRole('button', { name: 'Log a meal' }).click()
    await page.getByRole('radio', { name: 'Breakfast' }).check()
    await page.getByLabel('Describe your meal').fill('two eggs, toast with butter and a coffee with milk')
    await page.getByRole('button', { name: 'Find foods' }).click()
    await page.getByText('Check what was understood').waitFor({ timeout: 45000 })
    await page.waitForTimeout(500)
    const rows = await page.locator('.food-card').allInnerTexts()
    const eggRow = rows.find((r) => /egg/i.test(r)) ?? ''
    const eggGrams = Number((eggRow.match(/(\d+(?:\.\d+)?) g ·/) ?? [])[1])
    check('S3. Real: at least 4 foods found', rows.length >= 4, `${rows.length} rows`)
    check('S3. Real: eggs use a USDA serving (80-120 g, not the AI guess)', eggGrams >= 80 && eggGrams <= 120, `eggs ${eggGrams} g`)
    await shot(page, '18-real-review', true)
    const removable = await page.locator('.food-card').filter({ hasText: "Couldn't look this one up" }).count()
    for (let i = 0; i < removable; i++) await page.locator('.food-card').filter({ hasText: "Couldn't look this one up" }).first().getByRole('button', { name: /^Remove/ }).first().click()
    await page.getByRole('button', { name: /Save to Breakfast/ }).click()
    await page.getByText('Added to Breakfast').waitFor({ timeout: 5000 })
    check('S3. Real: saved to Breakfast', (await page.locator('.meal-card').first().innerText()).toLowerCase().includes('egg'))
    await page.waitForTimeout(400)
    await shot(page, '19-real-today', true)
  })

  // ---------- Sprint 2: daily foods and easy portions ----------
  const openLog = async () => {
    await page.getByRole('button', { name: 'Log a meal' }).click()
    await page.waitForTimeout(400)
  }
  const cardOf = (name) => page.locator('.food-card').filter({ has: page.getByRole('heading', { name, exact: true }) })
  const addCommon = (name) => page.getByRole('button', { name: new RegExp(`^Add ${name}`) }).last().click()

  await attempt('Sprint 2. Common foods and − / +', async () => {
    await openLog()
    check('S2A. "Your foods" lists foods logged before', (await page.getByRole('heading', { name: 'Your foods' }).isVisible()) && (await page.locator('.quick-scroll .quick-btn').count()) >= 3)
    await page.waitForTimeout(200)
    await shot(page, '30-log-quick-foods')
    const names = ['Eggs', 'Oatmeal', 'Protein powder', 'Pasta', 'Macaroni', 'Chicken with rice', 'Fish with rice', 'Beef with rice', 'Homemade soup', 'Store-bought soup', 'Croissant', 'Milk']
    const common = await page.locator('.quick-foods:not(.quick-scroll)').innerText()
    check('S2A. Common foods has every daily food', names.every((x) => common.includes(x)), names.filter((x) => !common.includes(x)).join(', '))

    await page.getByRole('radio', { name: 'Dinner' }).check()
    await addCommon('Homemade soup')
    const soup = cardOf('Homemade soup')
    check('S2A. 1 bowl of soup = 1.5 cups (368 g, 180 kcal)', (await soup.locator('select').inputValue()) === 'bowl' && (await soup.innerText()).includes('368 g') && (await soup.innerText()).includes('180 kcal'), (await soup.locator('.food-facts').innerText()))
    const qty = soup.locator('input')
    await soup.getByRole('button', { name: 'More Homemade soup' }).click()
    check('S2A. + adds half a bowl', (await qty.inputValue()) === '1.5')
    for (let i = 0; i < 4; i++) if (await soup.getByRole('button', { name: 'Less Homemade soup' }).isEnabled()) await soup.getByRole('button', { name: 'Less Homemade soup' }).click()
    check('S2A. − stops at half a bowl, never 0', (await qty.inputValue()) === '0.5' && (await soup.getByRole('button', { name: 'Less Homemade soup' }).isDisabled()))

    await addCommon('Oatmeal')
    const oats = cardOf('Oatmeal')
    const units = await oats.locator('option').allInnerTexts()
    check('S2A. Oatmeal units are plain (no "dry, yields")', units.includes('cup') && units.includes('bowl') && !units.some((u) => /yield|dry|typical/.test(u)), units.join(' | '))
    await oats.locator('select').selectOption('g')
    await oats.locator('input').fill('500')
    check('S2A. 500 g of cooked oatmeal with milk = 580 kcal', (await oats.innerText()).includes('580 kcal'), await oats.locator('.food-facts').innerText())
    await oats.getByRole('button', { name: 'More Oatmeal' }).click()
    check('S2A. + adds 25 g', (await oats.locator('input').inputValue()) === '525')

    await addCommon('Croissant')
    const croissant = cardOf('Croissant')
    await croissant.getByRole('button', { name: 'More Croissant' }).click()
    check('S2A. Croissants count by the piece (2 large = 146 g)', (await croissant.innerText()).includes('146 g') && (await croissant.locator('option:checked').innerText()) === 'large croissants')
    await shot(page, '31-steppers')

    await page.getByRole('button', { name: /Save to Dinner/ }).click()
    await page.getByText('Added to Dinner').waitFor({ timeout: 3000 })
    const dinner = await page.locator('.meal-card').nth(2).innerText()
    check('S2A. Grams are not shown twice', dinner.includes('525 g') && !dinner.includes('525 g · 525 g'))
    check('S2A. Today shows friendly amounts (½ bowl, 2 large croissants)', dinner.includes('½ bowl') && dinner.includes('2 large croissants'), dinner.replace(/\s+/g, ' '))
    await page.waitForTimeout(400)
  })

  await attempt('Sprint 2. Protein powder with milk', async () => {
    await openLog()
    await addCommon('Protein powder')
    const powder = cardOf('Protein powder')
    const label = (await powder.innerText()).replace(/\s+/g, ' ')
    check('S2A. My powder: 1 scoop = 150 kcal and 20 g protein, like the tub', label.includes('Garden of Life') && label.includes('150 kcal') && label.includes('20 g protein'), label)
    await powder.getByRole('button', { name: 'More Protein powder' }).click()
    await powder.getByRole('button', { name: 'More Protein powder' }).click()
    check('S2A. 3 scoops = 116 g, 450 kcal', (await powder.innerText()).includes('116 g') && (await powder.innerText()).includes('450 kcal') && (await powder.locator('option:checked').first().innerText()) === 'scoops')
    const mix = powder.getByLabel('Mixed with')
    check('S2A. Mixed with water adds nothing', (await mix.locator('option:checked').innerText()) === 'Water' && (await page.locator('.food-card').count()) === 1)
    await mix.selectOption({ label: 'Milk (2%)' })
    check('S2A. Choosing milk adds 1 cup of milk', (await cardOf('Milk (2%)').innerText()).includes('244 g'))
    await cardOf('Milk (2%)').getByRole('button', { name: /^More/ }).click()
    await mix.selectOption({ label: 'Oat milk' })
    check('S2A. Switching milk keeps the amount (1.5 cups)', (await page.locator('.food-card').count()) === 2 && (await cardOf('Oat milk').locator('input').inputValue()) === '1.5')
    await shot(page, '32-protein-mix')
    await mix.selectOption({ label: 'Water' })
    check('S2A. Back to water removes the milk', (await page.locator('.food-card').count()) === 1)
    await page.getByRole('button', { name: 'Remove Protein powder' }).click()
    await page.getByRole('button', { name: 'Edit text' }).click()
    await page.getByRole('button', { name: 'Close' }).first().click()
  })

  await attempt('Sprint 2. Changing the match keeps your amount', async () => {
    const pick = async (name, text) => {
      await cardOf(name).getByRole('button', { name: /Change match/ }).click()
      await page.getByRole('listbox').getByRole('option').filter({ hasText: text }).first().getByRole('button').click()
      await page.waitForTimeout(400)
    }
    await openLog()
    await addCommon('Protein shake')
    await pick('Protein shake (bottled)', 'Nutritional powder mix, protein')
    check('S2B. Bottled shake changed to powder = 1 scoop (31 g), not 256 g', (await cardOf('Protein shake (bottled)').innerText()).includes('31 g'), await cardOf('Protein shake (bottled)').locator('.food-facts').innerText())
    await cardOf('Protein shake (bottled)').getByLabel('Mixed with').selectOption({ label: 'Whole milk' })
    await pick('Protein shake (bottled)', 'ready-to-drink')
    check('S2B. Back to bottled = 1 cup, and the mixed-in milk is gone', (await cardOf('Protein shake (bottled)').innerText()).includes('256 g') && (await page.locator('.food-card').count()) === 1)

    await addCommon('Pasta')
    await cardOf('Pasta').locator('select').selectOption('g')
    await cardOf('Pasta').locator('input').fill('180')
    await pick('Pasta', 'cream sauce')
    check('S2B. 180 g of pasta stays 180 g', (await cardOf('Pasta').locator('input').inputValue()) === '180')
    await addCommon('Croissant')
    await cardOf('Croissant').locator('input').fill('3')
    await pick('Croissant', 'chocolate')
    check('S2B. 3 croissants stay 3 (171 g)', (await cardOf('Croissant').locator('input').inputValue()) === '3' && (await cardOf('Croissant').innerText()).includes('171 g'), await cardOf('Croissant').locator('.food-facts').innerText())

    await page.getByRole('button', { name: 'Edit text' }).click()
    check('S2C. Tapped foods are not lost: "Back to your 3 foods"', await page.getByRole('button', { name: 'Back to your 3 foods' }).isVisible())
    await shot(page, '35-back-to-foods')
    await page.getByRole('button', { name: 'Back to your 3 foods' }).click()
    for (const name of ['Pasta', 'Croissant', 'Protein shake (bottled)']) await page.getByRole('button', { name: `Remove ${name}`, exact: true }).click()
    await page.getByRole('button', { name: 'Edit text' }).click()
    await page.getByRole('button', { name: 'Close' }).first().click()
    await page.waitForTimeout(400)
  })

  await attempt('Sprint 2. Old entries never override the new rules', async () => {
    await seedEntries(page, [
      { meal: 'lunch', name: 'Oats', amount: '1 cup', grams: 80, per100g: n(379, 13, 10, 68, 6.5, 1, 6, 0, 0, 52, 4, 362), fdcId: 2708489 },
      { meal: 'lunch', name: 'Banana', amount: '1 medium', grams: 118, per100g: n(89, 1, 2.6, 23, 0.3, 0.1, 1, 0, 0, 5, 0.3, 358), fdcId: 888 },
    ])
    const food = (name, quantity, unit, grams, fdcId) => ({ name, quantity, unit, grams, usdaQuery: name, matches: [match(fdcId, name === 'banana' ? 'Banana, raw' : 'Something', n(89, 1, 2.6, 23, 0.3, 0.1, 1, 0, 0, 5, 0.3, 358))] })
    await page.route(`${WORKER}/portions*`, (route) =>
      route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ portions: { 888: [{ label: '1 medium (7" to 7-7/8" long)', grams: 118 }, { label: '1 cup, sliced', grams: 150 }], 2705386: [{ label: '1 cup', grams: 244 }], 91: [], 92: [] } }) }),
    )
    await page.route(`${WORKER}/parse`, (route) =>
      route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ foods: [food('oats', 1, 'cup', 200, 91), food('banana', 2, 'cup', 500, 888), food('protein powder', 1, 'scoop', 30, 92), food('water', 1, 'cup', 240, 92), food('milk', 1, 'cup', 244, 91)] }) }),
    )
    await openLog()
    await page.waitForTimeout(300)
    await page.getByLabel('Describe your meal').fill('oats, bananas, protein with water, and milk for my coffee')
    await page.getByRole('button', { name: 'Find foods' }).click()
    await page.getByText('Check what was understood').waitFor({ timeout: 10000 })
    check('S2B. An old dry-oats entry does not override cooked oatmeal (240 g)', (await cardOf('Oats').innerText()).includes('240 g') && (await cardOf('Oats').innerText()).includes('made with milk'))
    check('S2C. An old "1 medium" banana still offers cups (2 cups = 300 g)', (await cardOf('Banana').innerText()).includes('300 g'), await cardOf('Banana').locator('.food-facts').innerText())
    check('S2B. Milk for the coffee is not tied to the protein powder', (await cardOf('Protein powder').getByLabel('Mixed with').locator('option:checked').innerText()) === 'Water' && (await cardOf('Milk').count()) === 1)
    await page.unrouteAll({ behavior: 'ignoreErrors' })
    await page.reload({ waitUntil: 'networkidle' })
  })

  await attempt('Sprint 2. Your words find your foods', async () => {
    const parsed = (name, quantity, unit, grams) => ({ name, quantity, unit, grams, usdaQuery: name, matches: [match(90, 'Something unrelated', n(1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1))] })
    await page.route(`${WORKER}/parse`, (route) =>
      route.fulfill({
        status: 200,
        headers: CORS,
        contentType: 'application/json',
        body: JSON.stringify({ foods: [parsed('soup', 1, 'bowl', 300), parsed('oats', 500, 'g', 500), parsed('oatmeal', 2, 'cup', 300), parsed('pasta', 1, 'serving', 120), parsed('croissants', 2, 'piece', 100), parsed('protein shake', 2, 'scoop', 60), parsed('oat milk', 1, 'cup', 240)] }),
      }),
    )
    await openLog()
    await page.getByLabel('Describe your meal').fill('my usual foods')
    await page.getByRole('button', { name: 'Find foods' }).click()
    await page.getByText('Check what was understood').waitFor({ timeout: 10000 })
    const facts = async (name) => (await cardOf(name).innerText()).replace(/\s+/g, ' ')
    check('S2B. "1 bowl of soup" is a bowl, not borscht', !/unrelated|NFS/.test(await facts('Soup')) && (await cardOf('Soup').locator('select').inputValue()) === 'bowl')
    check('S2B. "500 g of oats" means cooked (580 kcal, not 1,910)', (await facts('Oats')).includes('580 kcal'))
    check('S2B. "2 cups of oatmeal" = 480 g (was 970 g)', (await facts('Oatmeal')).includes('480 g'))
    check('S2B. "1 serving of pasta" = 250 g', (await facts('Pasta')).includes('250 g'))
    check('S2B. "2 croissants" = 2 medium (114 g)', (await facts('Croissants')).includes('114 g'))
    const shake = cardOf('Protein shake')
    check('S2B. "2 scoops of protein shake with oat milk" links the milk', (await shake.innerText()).includes('77 g') && (await shake.getByLabel('Mixed with').locator('option:checked').innerText()) === 'Oat milk')
    await cardOf('Oats').getByRole('button', { name: /Change match/ }).click()
    await page.getByRole('listbox').getByRole('option').filter({ hasText: 'Oats, raw' }).getByRole('button').click()
    await page.waitForTimeout(300)
    check('S2B. Switching oats to dry keeps 500 g', (await cardOf('Oats').locator('input').inputValue()) === '500' && (await facts('Oats')).includes('Oats, raw'))
    await page.getByRole('button', { name: 'Edit text' }).click()
    await page.getByLabel('Describe your meal').fill('')
    await page.getByRole('button', { name: 'Close' }).first().click()
    await page.unrouteAll({ behavior: 'ignoreErrors' })
  })

  await attempt('Sprint 2. Your foods, bowl size and offline', async () => {
    await page.waitForTimeout(400)
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await page.getByRole('button', { name: 'Bigger bowl' }).click()
    await page.getByRole('button', { name: 'Bigger bowl' }).click()
    check('S2A. My bowl: 2 cups', (await page.locator('.bowl-size').innerText()) === '2 cups')
    await page.locator('.bowl-size').scrollIntoViewIfNeeded()
    await shot(page, '33-my-bowl')
    await page.getByRole('button', { name: 'Today', exact: true }).click()
    await page.evaluate(() => navigator.serviceWorker?.getRegistrations())
    await context.setOffline(true)
    await openLog()
    await page.locator('.quick-scroll').getByRole('button', { name: 'Add Homemade soup, ½ bowl' }).click()
    const soup = cardOf('Homemade soup')
    check('S2C. One tap repeats your last amount, offline, with the new bowl size (245 g)', (await soup.locator('input').inputValue()) === '0.5' && (await soup.innerText()).includes('245 g'), await soup.locator('.food-facts').innerText())
    await page.getByRole('radio', { name: 'Snacks' }).check()
    await page.getByRole('button', { name: /Save to Snacks/ }).click()
    await page.getByText('Added to Snacks').waitFor({ timeout: 3000 })
    check('S2C. Saved while offline', (await page.locator('.meal-card').nth(3).innerText()).includes('Homemade soup'))
    await context.setOffline(false)
    await page.waitForTimeout(400)

    // A food logged before Sprint 2 (only "2 large" and grams were stored) can be repeated too.
    await seedEntries(page, [{ meal: 'lunch', name: 'Old toast', amount: '2 medium or regular slice', grams: 56, per100g: n(293, 10, 2, 54, 4, 1, 495, null, 0, 232, 3.7, 129), fdcId: 777 }])
    await openLog()
    await page.waitForTimeout(300)
    await page.locator('.quick-scroll').getByRole('button', { name: /^Add Old toast/ }).click()
    check('S2C. Foods logged before this update still work (2 slices = 56 g)', (await cardOf('Old toast').innerText()).includes('56 g') && (await cardOf('Old toast').locator('input').inputValue()) === '2', await cardOf('Old toast').locator('.food-facts').innerText())
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'))
    const overflow = await page.locator('.food-card').first().evaluate((el) => el.scrollWidth - el.clientWidth)
    check('S2A. Amount controls fit at 200% text', overflow <= 1, `${overflow}px over`)
    await shot(page, '34-steppers-200')
    await page.evaluate(() => (document.documentElement.style.fontSize = ''))
    await page.getByRole('button', { name: 'Remove Old toast' }).click()
    await page.getByRole('button', { name: 'Edit text' }).click()
    await page.getByRole('button', { name: 'Close' }).first().click()
    await page.waitForTimeout(400)
    await page.reload({ waitUntil: 'networkidle' })
  })

  // ---------- Delete a logged food (added to Sprint 1 on 2026-12-10) ----------
  await attempt('Delete a logged food', async () => {
    const breakfast = page.locator('.meal-card').first()
    const before = await breakfast.locator('.food-row-btn').count()
    const firstFood = breakfast.locator('.food-row-btn').first()
    const name = (await firstFood.locator('.row-text > span').first().innerText()).trim()
    await firstFood.click()
    const del = page.getByRole('button', { name: 'Delete from Breakfast' })
    await del.waitFor({ timeout: 3000 })
    check('Delete: tapping a food shows its details', await page.getByText('USDA match').isVisible())
    await page.waitForTimeout(300)
    await shot(page, '20-food-details')
    await del.click()
    await page.getByText(`Deleted ${name}`).waitFor({ timeout: 3000 })
    check('Delete: food removed from Today, with an Undo message', (await breakfast.locator('.food-row-btn').count()) === before - 1)
    await page.getByRole('button', { name: 'Undo' }).click()
    await page.waitForTimeout(300)
    check('Delete: Undo puts it back', (await breakfast.locator('.food-row-btn').count()) === before)
    await page.reload({ waitUntil: 'networkidle' })
    check('Delete: restored food is still there after a reload', (await page.locator('.meal-card').first().locator('.food-row-btn').count()) === before)
  })

  // ---------- Story 8: backup ----------
  const kv = (action, key, value) =>
    page.evaluate(
      async ({ action, key, value }) => {
        const db = await new Promise((resolve, reject) => {
          const req = indexedDB.open('food-log')
          req.onsuccess = () => resolve(req.result)
          req.onerror = () => reject(req.error)
        })
        const tx = db.transaction('kv', action === 'get' ? 'readonly' : 'readwrite')
        const req = action === 'get' ? tx.objectStore('kv').get(key) : tx.objectStore('kv').put(value, key)
        const result = await new Promise((resolve, reject) => {
          tx.oncomplete = () => resolve(req.result)
          tx.onerror = () => reject(tx.error)
        })
        db.close()
        return result
      },
      { action, key, value },
    )
  const countEntries = () =>
    page.evaluate(async () => {
      const db = await new Promise((resolve) => {
        const req = indexedDB.open('food-log')
        req.onsuccess = () => resolve(req.result)
      })
      const n = await new Promise((resolve) => {
        const req = db.transaction('entries').objectStore('entries').count()
        req.onsuccess = () => resolve(req.result)
      })
      db.close()
      return n
    })
  const goTo = async (tab) => {
    await page.getByRole('button', { name: tab, exact: true }).click()
    await page.waitForTimeout(250)
  }

  await attempt('8. Backup reminder after 7 days', async () => {
    await kv('put', 'firstUsedAt', new Date(Date.now() - 10 * 86_400_000).toISOString())
    await page.reload({ waitUntil: 'networkidle' })
    await goTo('Today')
    const reminder = page.getByText("You haven't backed up yet.")
    check('8. Reminder shows on Today when there has been no backup for 7+ days', await reminder.isVisible())
    await shot(page, '21-backup-reminder')
    await page.getByRole('button', { name: 'Later' }).click()
    check('8. "Later" hides the reminder', !(await reminder.isVisible()))
    await page.reload({ waitUntil: 'networkidle' })
    check('8. Reminder stays hidden for a day after "Later"', !(await page.getByText("You haven't backed up yet.").isVisible()))
    await kv('put', 'backupSnoozedUntil', null) // bring it back for the next check
    await page.reload({ waitUntil: 'networkidle' })
  })

  let backupPath = null
  await attempt('8. Back up now (downloads)', async () => {
    const stored = await countEntries()
    await goTo('Settings')
    await page.getByText('Last backup:').scrollIntoViewIfNeeded()
    check('8. Settings shows "Last backup: Never" before the first backup', await page.getByText('Never', { exact: true }).isVisible())
    await page.evaluate(() => {
      navigator.canShare = () => false // laptop Chrome: test the download path
    })
    const downloads = []
    page.on('download', (d) => downloads.push(d))
    await page.getByRole('button', { name: 'Back up now' }).click()
    await page.getByText('Backup downloaded').waitFor({ timeout: 5000 })
    await page.waitForTimeout(500)
    const names = downloads.map((d) => d.suggestedFilename()).sort()
    const d = new Date()
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` // local date
    check('8. Two files: backup .json and spreadsheet .csv', names.join(',') === `food-log-backup-${day}.json,food-log-export-${day}.csv`, names.join(', '))
    const json = downloads.find((d) => d.suggestedFilename().endsWith('.json'))
    const csv = downloads.find((d) => d.suggestedFilename().endsWith('.csv'))
    backupPath = join(OUT, 'backup-test.json')
    await json.saveAs(backupPath)
    await csv.saveAs(join(OUT, 'backup-test.csv'))
    const text = readFileSync(backupPath, 'utf8')
    const backup = JSON.parse(text)
    check('8. Backup holds every logged food', backup.data.entries.length === stored && stored > 0, `${backup.data.entries.length} of ${stored}`)
    check('8. Backup holds profile, goals and weigh-ins', !!backup.data.profile && backup.data.weights.length > 0)
    check('8. Bowl size is in the backup', backup.data.bowlCups === 2)
    check('8. Passcode is never in the backup', !text.includes(readPasscode()) && !('passcode' in backup.data))
    const lines = readFileSync(join(OUT, 'backup-test.csv'), 'utf8').replace(/^﻿/, '').trim().split(/\r\n/)
    check('8. Spreadsheet: header plus one row per food', lines[0].startsWith('date,meal,food,amount,grams') && lines.length === stored + 1, `${lines.length - 1} rows`)
    const noData = lines.find((l) => l.includes('Mystery bar'))
    check('8. Spreadsheet leaves missing USDA values blank, not 0', !noData || /,,/.test(noData), noData ?? '')
    check('8. "Last backup" updates to Today', (await page.locator('.backup-last').innerText()).includes('Today'))
    await shot(page, '22-settings-backup', true)
  })

  await attempt('8. Back up now (iPhone Share sheet)', async () => {
    await page.evaluate(() => {
      window.__shared = null
      navigator.canShare = () => true
      navigator.share = async (data) => {
        window.__shared = data.files.map((f) => f.name)
      }
    })
    await page.getByRole('button', { name: 'Back up now' }).click()
    await page.getByText('Backup ready. Keep it somewhere safe.').waitFor({ timeout: 5000 })
    const shared = await page.evaluate(() => window.__shared)
    check('8. On iPhone both files go to the Share sheet', Array.isArray(shared) && shared.length === 2, String(shared))
  })

  await attempt('8. Restore from backup', async () => {
    const inBackup = JSON.parse(readFileSync(backupPath, 'utf8')).data.entries.length
    await seedEntries(page, [SAMPLE_MEALS[0]].map((m) => ({ ...m, name: 'Added after backup' })))
    const before = await countEntries()
    await page.reload({ waitUntil: 'networkidle' })
    await goTo('Settings')
    await page.locator('input[type=file]').setInputFiles(backupPath)
    const replace = page.getByRole('button', { name: 'Replace data on this phone' })
    await replace.waitFor({ timeout: 3000 })
    await page.waitForTimeout(300)
    check('8. Restore asks first and shows what is in the file', await page.getByText(`${inBackup} foods`, { exact: false }).isVisible())
    await shot(page, '23-restore-confirm')
    await replace.click()
    await page.getByText('Backup restored').waitFor({ timeout: 5000 })
    check('8. Restore replaces the data with the backup', (await countEntries()) === inBackup, `${await countEntries()} vs ${inBackup}`)
    check('8. Passcode is kept after a restore', (await kv('get', 'passcode')) === readPasscode())
    await page.getByRole('button', { name: 'Undo' }).click()
    await page.waitForTimeout(500)
    check('8. Undo brings back the data from before the restore', (await countEntries()) === before, `${await countEntries()} vs ${before}`)
  })

  await attempt('8. Wrong file is refused', async () => {
    const entriesBefore = await countEntries()
    await page.locator('input[type=file]').setInputFiles({ name: 'notes.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}') })
    const msg = page.getByText("This isn't a Food Log backup file.", { exact: false })
    await msg.waitFor({ timeout: 3000 })
    check('8. A wrong file shows a friendly message and changes nothing', (await countEntries()) === entriesBefore)
    await msg.scrollIntoViewIfNeeded()
    await shot(page, '24-restore-wrong-file')
    await goTo('Today')
    check('8. Reminder is gone after a backup', !(await page.getByRole('button', { name: 'Later' }).isVisible()))
    check('8. No sideways scrolling (Settings with backup)', await noSideScroll())
  })

  // Review fix (2026-12-13): a damaged backup (here, a weigh-in with no date) is refused before anything is cleared.
  await attempt('8. Damaged backup is refused', async () => {
    await goTo('Settings')
    const entriesBefore = await countEntries()
    const broken = JSON.parse(readFileSync(backupPath, 'utf8'))
    broken.data.weights = [{ lb: 170 }]
    await page.locator('input[type=file]').setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(broken)) })
    await page.waitForTimeout(800)
    const refused = (await page.getByText("This isn't a Food Log backup file.", { exact: false }).isVisible()) && !(await page.getByRole('button', { name: 'Replace data on this phone' }).isVisible())
    check('8. A damaged backup is refused (no "Replace" offered) and changes nothing', refused && (await countEntries()) === entriesBefore, `${await countEntries()} vs ${entriesBefore}`)
  })

  // Review fix (2026-12-13): the BUILT app (dist/, where the service worker runs) must open
  // offline on its very first offline launch. Served locally with Vite's preview server.
  await attempt('9. Built app opens offline on first launch', async () => {
    const root = join(import.meta.dirname, '..')
    if (!existsSync(join(root, 'dist', 'index.html'))) throw new Error('dist/ is missing: run npm.cmd run build first')
    const { preview } = await import('vite')
    const server = await preview({ root, logLevel: 'silent', preview: { port: 4174, strictPort: true } })
    const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
    try {
      const p = await ctx.newPage()
      await p.goto('http://localhost:4174/', { waitUntil: 'networkidle' })
      await p.evaluate(() => navigator.serviceWorker.ready)
      const saved = await p.evaluate(async () => {
        const keys = await caches.keys()
        const cache = await caches.open('food-log-v2')
        const urls = (await cache.keys()).map((r) => r.url)
        return { keys, js: urls.some((u) => /\/assets\/.+\.js$/.test(u)), css: urls.some((u) => /\/assets\/.+\.css$/.test(u)) }
      })
      check('9. On install, the app JS and CSS are saved for offline', saved.js && saved.css, JSON.stringify(saved))
      await ctx.setOffline(true)
      const offline = await ctx.newPage()
      await offline.goto('http://localhost:4174/')
      await offline.locator('#root > *').first().waitFor({ timeout: 5000 })
      const text = await offline.locator('#root').innerText()
      check('9. Offline first launch shows the app, not a blank screen', text.trim().length > 20, `${text.trim().length} characters`)
      await shot(offline, '25-offline-first-launch')
    } finally {
      await ctx.close()
      await server.close()
    }
  })

  check('No errors in the browser console', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))
} finally {
  await browser.close()
}

const failed = results.filter((r) => !r.ok).length
console.log(`\n${results.length - failed} passed, ${failed} failed. Screenshots: tests/output/`)
process.exit(failed ? 1 : 0)
