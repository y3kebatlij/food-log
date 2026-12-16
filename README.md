# Food Log

A personal food diary for my iPhone (home-screen web app). I describe a meal, AI works out
the foods and amounts, USDA FoodData Central supplies every nutrient number, and my data
stays on my phone. Brief: [docs/PROJECT_BRIEF.md](docs/PROJECT_BRIEF.md).

**Live app: https://y3kebatlij.github.io/food-log/**

Status (2026-12-15): Worker live at https://food-log-api.eyuelkt.workers.dev. Sprint 1 built,
reviewed and published: app shell and install (story 9), Settings with profile and goals (story 1), the
Today screen (story 2), meal logging (story 3), deleting a logged food and backup / restore
(story 8), plus the review fixes. Sprint 1 is done.
Sprint 2 (daily foods and easy portions) is built. Next: Sprint 3 (photo).

Backup: Settings → "Back up now" makes `food-log-backup-YYYY-MM-DD.json` (restore from this)
and `food-log-export-YYYY-MM-DD.csv` (spreadsheet). On the iPhone they go to the Share sheet:
choose "Save to Files" (iCloud Drive). Never commit these files; `.gitignore` blocks them.

## Folders

| Folder | What it is | Where it runs |
|---|---|---|
| `worker/` | `food-log-api`, a Cloudflare Worker that holds the USDA key, calls Workers AI and checks the passcode | Cloudflare (free plan) |
| `src/`, `public/` | The app: React + TypeScript + Vite, installable on the iPhone home screen | GitHub Pages, `y3kebatlij` account |

## Run the app on the laptop
In the VS Code terminal, in the `food-log` folder:
```powershell
npm.cmd run dev
```
Open http://localhost:5173. Use this address (not the 4173 preview) to test meal lookups:
browsers can only call the Worker from the GitHub Pages site and localhost:5173 (other tools
are stopped by the passcode).
`npm.cmd run build` checks types and builds the site into `dist/`.

## Test the app automatically
With `npm.cmd run dev` running, in a second terminal:
```powershell
npm.cmd run build
npm.cmd run test:ui
```
It opens a hidden copy of your installed Chrome at iPhone 16 size, runs the acceptance checks
on an empty profile (your own data is never touched), and saves screenshots to `tests/output/`
(gitignored). Uses `playwright-core` with the Chrome already on the laptop: no browser download.
Most checks use the dev server, where offline support is switched off. The offline check
serves the **built** app from `dist/` on port 4174, so run `npm.cmd run build` first.
Home-screen install itself can only be checked on the iPhone.

To check how the Worker understands everyday phrases ("fish with rice", "oats with water"), run
`npx.cmd wrangler dev --port 8787` in `worker/`, then in a second terminal in `food-log`:
```powershell
npm.cmd run test:worker
```
It uses the real AI and USDA, so it spends a little of the free daily allowance.

## Rebuild the common foods list
`src/lib/commonFoods.json` holds USDA numbers for the built-in foods. To add or change one, edit
the `FOODS` list in `tools/build-common-foods.mjs` (exact USDA names) and run it. It can take a
few minutes because USDA is slow:
```powershell
node tools/build-common-foods.mjs
```
Brand products go in its `BRANDED` list (USDA id); add `--branded-only` to refresh just those.
Then give it a button in `src/lib/quickFoods.ts`.

## Publish a change
Every push to `main` runs `.github/workflows/deploy.yml`, which builds the app and publishes it
to GitHub Pages in about a minute. Progress: https://github.com/y3kebatlij/food-log/actions
This publishes the app only. Worker changes are deployed separately (`npx.cmd wrangler deploy`
in `worker/`).

## One-time setup (Windows, PowerShell)

### 1. Get a free USDA FoodData Central key
1. In a browser, open https://fdc.nal.usda.gov/api-key-signup/
2. Fill in your name and email and submit. The key (40 characters) arrives by email.
3. Keep it private. USDA deactivates any key it finds online (in a GitHub repo, for example).

### 2. Install the Worker's tools
In VS Code, open a terminal (**Terminal > New Terminal**) and run:
```powershell
cd worker
npm.cmd install --save-dev wrangler@4
npx.cmd wrangler login
```
`wrangler login` opens a browser to approve access to your Cloudflare account.

### 3. Make a passcode
This prints a random 24-character passcode. Save it in your password manager:
```powershell
$b = New-Object byte[] 12; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); -join ($b | ForEach-Object { $_.ToString('x2') })
```

### 4. Local secrets file (for testing on the laptop)
In VS Code, copy `worker/.dev.vars.example` to `worker/.dev.vars` and fill in both values.
`.dev.vars` is gitignored and never leaves the laptop.

### 5. Test locally
```powershell
npx.cmd wrangler dev
```
Then in a **second** terminal (in the `worker` folder):
```powershell
powershell -ExecutionPolicy Bypass -File test-request.ps1
```
You should see each food with a USDA match, calories and protein.

### 6. Put the secrets on Cloudflare and deploy
Each `secret put` command asks you to paste the value. Type or paste it at the prompt:
```powershell
npx.cmd wrangler deploy
npx.cmd wrangler secret put USDA_API_KEY
npx.cmd wrangler secret put APP_PASSCODE
```
**Don't pipe a value in** (`"abc" | npx.cmd wrangler secret put ...`): Windows PowerShell 5.1
adds a hidden line ending, and the stored secret no longer matches. To load both from a file
instead, use `npx.cmd wrangler secret bulk secrets.json` with a temporary JSON file
(`{"USDA_API_KEY":"...","APP_PASSCODE":"..."}`) kept outside the repo, then delete it.

Then test the live Worker:
```powershell
powershell -ExecutionPolicy Bypass -File test-request.ps1 -Url https://food-log-api.eyuelkt.workers.dev
```
If `deploy` fails once with "A request to the Cloudflare API ... failed", run it again:
it's usually a temporary error on Cloudflare's side.

## If the AI model stops working
Change `AI_MODEL` in `worker/wrangler.jsonc` (for example to `@cf/zai-org/glm-4.7-flash`)
and run `npx.cmd wrangler deploy` again.

## Costs
$0. Workers Free plan: 100,000 requests/day; Workers AI 10,000 Neurons/day, resets at
midnight UTC (7 PM Eastern). On the Free plan, going over just fails until the reset:
nothing is billed. USDA: free, 1,000 requests/hour. (Checked 2026-12-09.)
