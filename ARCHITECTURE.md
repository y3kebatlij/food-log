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
App shows each food with its best match; I can pick another match, change grams, remove, save.
Nutrients for a food = per100g × grams / 100 (worked out in the app).
```

## Worker endpoints (all need `X-Passcode`)

| Endpoint | Input | Output |
|---|---|---|
| `GET /health` | – | `{ ok, model }` |
| `POST /parse` | `{ text }` (≤ 500 chars) | `{ foods: [{ name, quantity, unit, grams, usdaQuery, matches[] }] }` |
| `GET /search?q=…&n=8` | food name | `{ matches[] }` |

A match is `{ fdcId, description, dataType, per100g, portions[] }`. `per100g` holds calories,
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
