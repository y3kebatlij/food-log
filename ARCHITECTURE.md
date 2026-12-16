# Architecture

```
iPhone (home-screen PWA, data in IndexedDB)
   │  meal text + X-Passcode header
   ▼
Cloudflare Worker  food-log-api  (worker/src/index.ts)
   ├─► Workers AI (AI_MODEL): text → [{name, quantity, unit, grams, usda_query}]
   └─► USDA FoodData Central /foods/search (Foundation, SR Legacy, Survey (FNDDS))
           → top 5 matches per food, nutrients per 100 g
   ▼
App shows each food with its best match; I can pick another match, change the amount, remove, save.
One-tap foods (Your foods, Common foods) skip the Worker and the AI completely, so they work offline.
Nutrients for a food = per100g × grams / 100 (worked out in the app).
```

## App (src/)

| Folder / file | What it does |
|---|---|
| `main.tsx`, `App.tsx` | Start-up (theme, offline support), tabs (Today / Settings), loading and error screens |
| `lib/db.ts` | IndexedDB on the phone: `kv` (profile, target overrides, hidden nutrients, passcode, bowl size, last backup, first-used date, reminder snooze), `weights` (one per day), `entries` (logged foods, by date). `replaceAll` swaps everything in one transaction for a restore, and aborts it (rolling back the clears) if any record fails |
| `lib/backup.ts`, `backup/` | Story 8. Backup JSON `{ app: 'food-log', version: 1, exportedAt, data: { profile, overrides, hidden, bowlCups, weights, entries } }` (never the passcode) plus a CSV (one row per food, 12 nutrients, blank when USDA has none). Share sheet with both files, downloads where sharing isn't available. Restore checks the file (every entry and weigh-in, before anything is cleared), shows a summary sheet, keeps the passcode, offers Undo. `BackupReminder` on Today after 7 days without a backup (counted from first use); "Later" snoozes one day |
| `lib/store.tsx` | Loads all data once (plus today's entries), shares it with every screen; changes show at once, save in the background, and roll back if saving fails. Reloads entries when the app returns to the front on a new day |
| `lib/goals.ts` | BMI, Mifflin-St Jeor calories, protein / fiber suggestions, FDA Daily Value targets (sources in the file) |
| `lib/entries.ts` | Logged-food shape (meal, name, amount, grams, USDA per-100 g nutrients), meal list, daily totals. Since Sprint 2 an entry also keeps its quantity, unit and USDA portions, so it can be repeated offline. A total keeps a count of foods with no USDA value, so "Not available" and "N foods without data" never turn into 0 |
| `log/` | Log a meal (story 3): `useMealDraft` (lookup → confirm → save; text kept on errors; per-row Retry), `LogMealSheet` (the + sheet), `FoodRow` (− / + amounts, "Mixed with" for protein powder), `MatchPicker`, `QuickFoods`. Match order for a typed name: what I last logged under it, then the common food, then USDA search (foods last logged before Sprint 2 come after the common food) |
| `lib/portions.ts` | `friendlyPortions` turns USDA's servings into plain units (hides "dry, yields", "linear inch", brand sizes) and adds "bowl" = bowl size × the food's cup weight. `pickAmount` picks the serving for "2 large eggs" (2 × 46 g), or the AI's gram estimate when none fits. Also the − / + steps and amount text ("1½ cups") |
| `lib/quickFoods.ts`, `lib/commonFoods.json` | One-tap foods. Common foods: USDA numbers and portions built in (rebuild with `node tools/build-common-foods.mjs`). Your foods: worked out from `entries`, most used first, last amount. Also maps plain names ("oats", "soup") to a common food, and the milks for protein powder |
| `components/Sheet.tsx` | Bottom sheet; kept in the page while closed so the meal box can be focused in the same tap (iPhone keyboard + mic) |
| `today/` | Today screen pieces: calorie card, nutrient bars ("Over by …" text for limits), More nutrients (% DV), meal sections; tap a food for `FoodDetailSheet` (details + Delete with Undo) |
| `lib/nutrients.ts` | The 11 tracked nutrients: label, unit, "get more" / "get less" / neutral, main or "More nutrients" |
| `lib/api.ts` | Calls the Worker with the passcode; turns failures into friendly messages |
| `lib/theme.ts`, `lib/platform.ts` | Appearance (Dark default) and small browser helpers (localStorage for screen-only settings) |
| `screens/`, `settings/`, `components/` | Screens, the Settings cards, and shared pieces (header, tab bar, fields, toast, icons) |
| `public/sw.js` | Offline: on install saves the shell plus every `./assets/` file the built index.html links to (so the first offline launch works); pages network-first with saved fallback; app files cache-first (matched with `ignoreVary`); Worker calls never cached. Bump `CACHE` when the caching logic changes |

Targets: calories, protein and fiber are suggested and can be overridden (saved as overrides,
"Use suggested" removes one). The rest follow FDA Daily Values, scaled by calories / 2,000 for
carbs, fat, saturated fat and added sugars.

## Worker endpoints (all need `X-Passcode`)

| Endpoint | Input | Output |
|---|---|---|
| `GET /health` | – | `{ ok, model }` |
| `POST /parse` | `{ text }` (≤ 500 chars) | `{ foods: [{ name, quantity, unit, grams, usdaQuery, matches[] }] }` |
| `GET /search?q=…&n=8` | food name | `{ matches[] }` |
| `GET /portions?ids=1,2` | up to 12 USDA ids | `{ portions: { [fdcId]: [{ label, grams }] } }` (grams for one portion) |

A match is `{ fdcId, description, dataType, per100g }`. Matches are re-ranked after USDA's
search: special forms (dehydrated, powder, canned, frozen, baby food…) move down unless asked
for, and names that start with the food move up. `tidyFoods` then fixes what the small AI model
gets wrong: "fish with rice" stays one dish, "oatmeal with milk" doesn't count the milk twice,
and milk in a protein shake isn't dropped (`tests/worker-check.mjs`). Portions are a separate call because USDA's full records are large and parsing them inside
`/parse` would risk the Free plan's 10 ms CPU limit. `per100g` holds calories,
protein, carbs, fat, saturatedFat, fiber, addedSugars, sodium (mg), vitaminD (µg),
calcium (mg), iron (mg), potassium (mg). Any of them may be `null` = not available.

Errors come back as `{ error, message }` with a friendly `message` the app can show,
e.g. `bad_passcode` (401), `ai_quota` (503), `usda_busy` (503).

## Why it's built this way
- **Worker in between:** the USDA key and the AI can't sit in a public website.
- **Passcode:** stops strangers from using up the free daily AI allowance.
- **CORS:** only the GitHub Pages site and localhost:5173 are allowed (ALLOWED_ORIGINS).
  It isn't real security; the passcode is.
- **JSON mode with fallback:** the Worker asks the AI for a strict JSON shape and, if the
  model can't do that, asks again in plain text and pulls the JSON out of the reply.
