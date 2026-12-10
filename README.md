# Food Log

A personal food diary for my iPhone (home-screen web app). I describe a meal, AI works out
the foods and amounts, USDA FoodData Central supplies every nutrient number, and my data
stays on my phone. Brief: [docs/PROJECT_BRIEF.md](docs/PROJECT_BRIEF.md).

Status: **Plan step 1 done (2026-12-09).** Worker live at https://food-log-api.eyuelkt.workers.dev
and tested end to end. Next: the Sprint 1 app (stories 1, 2, 3, 8, 9).

## Folders

| Folder | What it is | Where it runs |
|---|---|---|
| `worker/` | `food-log-api`, a Cloudflare Worker that holds the USDA key, calls Workers AI and checks the passcode | Cloudflare (free plan) |
| *(app, coming next)* | React + TypeScript + Vite PWA | GitHub Pages |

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
