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
// The deliberate wrong-passcode test makes the browser log one 401; that one is expected.
page.on('console', (m) => m.type() === 'error' && !/status of 401/.test(m.text()) && consoleErrors.push(m.text()))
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
    const toastShown = await page.getByText('Saved. Your daily targets are ready.').isVisible()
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
    check('Extra: Today shows the calorie target', await page.getByText('2,260').isVisible())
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

  check('No errors in the browser console', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))
} finally {
  await browser.close()
}

const failed = results.filter((r) => !r.ok).length
console.log(`\n${results.length - failed} passed, ${failed} failed. Screenshots: tests/output/`)
process.exit(failed ? 1 : 0)
