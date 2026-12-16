# Project brief: Food Log (working name)

Status: Approved on 2026-12-08
Type: Personal app
Last updated: 2026-12-15

## 1. Discovery

**Problem:** I'm tracking my food closely now that I've started working out. The free tier of my current app locks the features that make logging quick (voice, meal photo scan, barcode scan, custom goals), and I can't pay for them.

**Why now:** I just started working out and want to log every day, starting as soon as possible.

**Users / audience:** Me only, on my iPhone.

**Definition of done (v1):** On my iPhone home screen I can say or type a meal ("two eggs, toast with butter, coffee with milk"), check what the app understood, save it in under 30 seconds, and see today's totals against my goals with progress bars. My data stays on my phone, and I can export a backup. It costs $0.

## 2. What we know

| Fact | Source |
|---|---|
| Me only, iPhone home-screen web app, free tools only | ABOUT_ME.md, chat |
| Input priority: 1) voice, 2) meal photo, 3) barcode, 4) saved meals, 5) search by name | Chat, 2026-12-08 |
| Track the 5-10 nutrients that FDA/NIH say matter most | Chat |
| Daily goals with progress bars; setup asks for weight, height and similar details, and shows BMI | Chat |
| Fasting, workouts and multi-day logging wait until later | Chat |
| Data stays on the iPhone only (start there) | Chat |
| UI must be as easy as the top US iPhone food apps | Chat |
| FDA says to get more of fiber, vitamin D, calcium, iron and potassium, and less of saturated fat, sodium and added sugars | FDA "Key Nutrients and Your Health" (2023) |
| FDA Daily Values used so far: sodium < 2,300 mg, added sugars 50 g, calcium 1,300 mg, iron 18 mg | FDA Daily Value reference guide |
| Cloudflare account already exists (arsenal-proxy Worker) | ABOUT_ME.md |

## 3. Assumptions and open questions

| # | Question | Priority | Answer / default | Status |
|---|---|---|---|---|
| 1 | AI privacy: no Google free tier (it uses prompts to improve Google's products). Use a private alternative. | Blocking | **Cloudflare Workers AI**: no training on your data, zero data retention, free daily allowance, on your existing Cloudflare account | Answered |
| 2 | Approve the stack and accounts in section 7 | Blocking | Yes. Cloudflare account already exists | Answered |
| 3 | Where nutrient numbers come from | Important | **USDA FoodData Central from v1.** The AI only works out which foods and how much; every number comes from USDA | Answered |
| 4 | Nutrient list | Important | Approved as listed in story 2. Setup (story 1) shows the list and lets me hide any I don't care about | Answered (assumed reading) |
| 5 | Breakfast / Lunch / Dinner / Snacks | Important | Yes | Answered |
| 6 | Suggested protein target, editable | Important | Yes | Answered |
| 7 | App name | Minor | "Food Log" until you choose | Default |
| 8 | Units | Minor | lb, ft/in, US | Default |
| 9 | Look | Minor | Your clean dark, mobile-first house style | Default |
| 10 | Code repo public (GitHub Pages free needs public). No keys or data are ever in the code | Minor | Public | Default |

## 4. Research summary (checked 2026-12-08)

**What we're benchmarking (top US iPhone food apps):**
- MyFitnessPal leads US App Store ratings but charges for barcode scanning. Lose It! is rated the strongest free tier. MyNetDiary includes barcode scanning and AI meal scan. Cronometer is the reviewers' pick for the best free app.
- Common patterns to copy: a "Today" screen with calories remaining, macro progress bars, meal sections, one big "+" button, recent/favorite foods for one-tap re-logging, and a confirm/edit step after AI or scan results.

**Food data (free):**
- USDA FoodData Central API: free key, 1,000 requests/hour per IP. Keys found exposed online get deactivated, so the key has to sit behind the Worker. *Confirmed, USDA docs.*
- Open Food Facts (barcodes): no key. Limits are 15 product lookups and 10 searches per minute per IP. Needs a custom User-Agent and attribution under the ODbL licence. *Confirmed, OFF docs.*

**AI for voice and photo (chosen: Cloudflare Workers AI):**
- Privacy: Cloudflare says it keeps no Workers AI content after the request and doesn't use it to train models or improve services without explicit consent. Cloudflare doesn't train the models itself. *Confirmed, Cloudflare Workers AI privacy docs.*
- Free allowance: 10,000 "Neurons" per day on the Workers Free plan, reset at 00:00 UTC. Over the limit, requests fail until the reset; nothing is billed. *Confirmed, pricing page updated 2026-11-18.*
- Models: a text model (e.g. Llama 3.1 8B Fast) turns "two eggs and toast" into a food list, and Llama 3.2 11B Vision handles photos.
- My estimate (not vendor-stated): a voice log is about 15 Neurons and a photo log about 25-40, so 20 logs a day uses well under 10% of the free allowance.
- Trade-off: these open models are a little less accurate than Google's at recognizing foods in photos. The confirm-and-edit screen covers that.
- Rejected: Gemini free tier, because Google uses free-tier prompts to improve its products. Gemini paid tier is private but costs money.

**Voice on iPhone:**
- WebKit's own bug tracker says the browser's speech recognition doesn't work in home-screen web apps, and one other site says it does. Because the sources conflict, v1 uses the **microphone key on the iPhone keyboard** (built-in dictation) in a "Describe your meal" box. It's free, works in any text box, and needs no extra code.

**Keeping data on the phone:**
- Safari's 7-day storage deletion doesn't apply to home-screen web apps, which keep their own data (WebKit). *Confirmed, older official sources.* Deleting the app icon does delete the data, so the app includes backup export.

**Hosting:**
- GitHub Pages: free for public repos on GitHub Free. *Confirmed.*
- Cloudflare Workers Free: 100,000 requests/day and 10 ms CPU per request. Over the limit it returns error 1027 rather than billing you. *Confirmed.*

**Couldn't verify:** Google's official free-tier request numbers (not published). Whether the Cloudflare Free plan needs a card (you already have an account).

## 5. User stories and acceptance criteria

### Story 1: Set up my profile and goals
As a new user, I want to enter my details once so the app sets sensible daily goals.
- [x] Given first launch, when I enter age, sex, height, weight, activity level and goal (lose / maintain / gain), then the app shows my BMI and a suggested daily calorie target (Mifflin-St Jeor estimate).
- [x] Given suggested targets for calories, protein and fiber, when I change any of them, then my numbers are saved and used everywhere.
- [x] Given the nutrient list (story 2), when I hide one, then it disappears from Today. I can turn it back on in Settings.
- [x] Given I update my weight later, when I save it, then the suggestions update and my weight history is kept.

### Story 2: See today at a glance
As a user, I want one screen that shows how my day is going.
- [x] Given I open the app, then I see calories eaten vs goal with remaining, and progress bars for protein, fiber, carbs, fat, saturated fat, sodium and added sugars.
- [x] Given I tap "More nutrients", then I see vitamin D, calcium, iron and potassium vs the FDA Daily Value.
- [x] Given a "get less of" nutrient (sodium, saturated fat, added sugars) goes over its limit, then the bar turns a warning color **and** shows text ("over by 300 mg"), not color alone.
- [x] Given the day is split into Breakfast / Lunch / Dinner / Snacks, then each section shows its foods and calories.

### Story 3: Log a meal by voice (priority 1)
As a user, I want to say what I ate so logging takes seconds.
- [x] Given I tap the big "+", then a "Describe your meal" box opens with the keyboard ready, and I can use the iPhone mic key to dictate.
- [x] Given I submit "two eggs, toast with butter and a coffee with milk", when the AI responds, then I see each food on its own row with amount, matched to a USDA food, with calories and protein from USDA.
- [x] Given a row matched the wrong USDA food, when I tap it, then I can pick a better match from a short list.
- [x] Given USDA has no value for a nutrient (common for added sugars or vitamin D), then it shows "not available" rather than 0.
- [x] Given the results, when I change an amount or remove a row and tap Save, then it's added to the meal I picked and Today updates right away.
- [x] Given no internet or the AI is unavailable, then I see a friendly message and a Retry button, and my text is kept.

### Sprint 2: My daily foods and easy portions (approved 2026-12-15)
As a user, I want my everyday foods and amounts ready to tap, so logging is quick and correct.

**A. Easy amounts**
- [x] Each food has large − / + buttons, and I can still type a number.
- [x] Steps suit the unit: eggs, scoops and pieces by 1; cups, bowls and servings by ½; grams by 25.
- [x] Units are in plain words; odd USDA labels ("linear inch", "dry, yields") are hidden.
- [x] Foods USDA measures in cups also offer "bowl", using my own bowl size from Settings (1½ cups to start).
- [x] Protein powder counts in scoops, with "Mixed with" water or a choice of milks.

**B. Better matches**
- [x] Dishes stay one food (chicken noodle soup; chicken, fish or beef with rice).
- [x] "Oats" means cooked oatmeal with milk; I can switch to water, other milk, or dry.
- [x] My examples are automated checks: eggs, protein shake, soup, oats, pasta, macaroni, croissant.

**C. My daily foods** (part of story 6)
- [x] "+" lists foods I've logged before, most used first, and a built-in list of common foods.
- [x] One tap adds a food with my last amount; then − / + adjusts it.
- [x] It remembers the USDA match I picked, and adding works offline.

### Story 4: Log a meal from a photo (priority 2)
As a user, I want to snap my plate and get the foods filled in.
- [ ] Given I tap "Photo", when I take or choose a picture, then the app shrinks it and sends it for analysis.
- [ ] Given results, then I get the same edit-and-confirm screen as voice.

### Story 5: Scan a barcode (priority 3)
As a user, I want to scan packaged food.
- [ ] Given I scan a barcode found in Open Food Facts, then I see the product with nutrition per serving and pick how many servings.
- [ ] Given the barcode isn't found, then I'm offered "Take a photo of the nutrition label" (read by AI) or manual entry.

### Story 6: Saved meals and recents (priority 4)
As a user, I want to re-log what I eat often in one tap.
- [ ] Given I've logged a food before, then it shows under Recents in the "+" screen.
- [ ] Given a logged meal, when I tap "Save as meal" and name it, then I can add the whole meal later with one tap.

### Story 7: Search food by name (priority 5)
As a user, I want to look up a food by name.
- [ ] Given I type "banana", then I get USDA matches with nutrition, and pick an amount.

### Story 8: Keep my data safe
As a user, I want my data on my phone with a backup.
- [x] Given Settings, when I tap Export, then I get a backup file (JSON) and a spreadsheet file (CSV) I can save to Files or iCloud Drive.
- [x] Given a backup file, when I tap Import, then my data is restored.
- [x] Given 7 days without a backup, then the app shows a gentle reminder.

### Story 9: Installs like an app
- [x] Given I add it to my home screen, then it opens full screen with its own icon and name, and shows logged data even offline.

## 6. Scope

**In scope (v1, Sprint 1):** stories 1, 2, 3, 8, 9.
**Sprint 2:** daily foods and easy portions (first part of story 6).
**Next sprints:** story 4 (photo), story 5 (barcode), the rest of story 6 (saved meals) and story 7.
**Out of scope (not now):** intermittent fasting, workouts, multi-day logging, syncing to the laptop, Apple Health, notifications, multiple users.

## 7. Approach

- **Stack:** React + TypeScript + Vite, built as an installable web app (PWA), per BUILD_STANDARDS. It's an interactive app that needs no server of its own.
- **Where it lives:** GitHub Pages (free, public repo, code only). A small Cloudflare Worker calls Workers AI and holds the USDA key, because anything in the website itself is public.
- **Worker protection:** the Worker only answers requests carrying a private passcode you enter once in the app's Settings, so strangers can't use up your free AI quota.
- **Data and secrets:** all food logs, profile and goals are stored on the iPhone (IndexedDB) and never go to GitHub. Only the meal text or photo passes through your own Worker to Cloudflare's AI (not kept, not used for training), and food names go to USDA for lookup. Keys live in Cloudflare's secret settings, with `worker/.dev.vars` gitignored locally.
- **Possible new dependencies (each needs your OK at build time):** a PWA plugin for Vite (install and offline support); later, a barcode-scanning library (Safari doesn't scan barcodes natively).
- **Cost:** $0 (checked 2026-12-08). Stay on the Workers **Free** plan: there, going over the AI allowance just fails until the reset, while the paid plan would bill beyond it. USDA key is free.
- **Risks:**
  - The AI misreads a food or amount, or USDA matches the wrong item → confirm-and-edit screen with alternative matches.
  - Photo recognition is weaker with open models → the photo result is a starting point you can edit; voice stays the main path.
  - Cloudflare changes the free allowance → the app shows a clear error, and search by name still works.
  - Deleting the home-screen icon deletes your data → export and backup reminder.
  - Not medical advice: targets are general estimates. A doctor or dietitian can set personal ones.

## 8. Plan (sized for 10-15 h/week)

| Step | Output | How we verify |
|---|---|---|
| 1 | Accounts: free USDA API key; Cloudflare Worker with Workers AI binding, USDA key and passcode | Test request turns a sentence into USDA-matched foods |
| 2 | Sprint 1: stories 1, 2, 3, 8, 9 (**done 2026-12-15**) | You log a real day on your iPhone; acceptance criteria ticked |
| 3 | Sprint 2: daily foods and easy portions (**done 2026-12-16**) | Your usual meals logged with taps only, amounts look right |
| 4 | Sprint 3: photo (story 4) | Three real meals photographed and logged |
| 5 | Sprint 4: barcode (story 5) | Five pantry items scanned |
| 6 | Sprint 5: saved meals, search (6, 7) | Re-log a whole breakfast in one tap |

Target: Sprint 1 usable within about a week of approval.

## 9. Decisions log

| Date | Decision | Why | Alternatives rejected |
|---|---|---|---|
| 2026-12-08 | Brief approved | All blocking questions answered | — |
| 2026-12-08 | iPhone-only storage | Fastest, most private | Cloud sync (later, if needed) |
| 2026-12-08 | Keyboard dictation for voice | Free, reliable in home-screen apps | Browser speech API (conflicting support reports) |
| 2026-12-08 | Cloudflare Workers AI for voice and photo | Free, no training on data, zero retention, existing account | Gemini free tier (data used to improve Google products); paid AI APIs (over budget) |
| 2026-12-08 | USDA numbers from v1; AI only identifies foods and amounts | Accuracy, and the AI never invents nutrient values | AI-estimated nutrients |
| 2026-12-08 | Breakfast / Lunch / Dinner / Snacks; suggested editable protein target | Your answers | — |
| 2026-12-09 | Worker lives in `worker/` with its own package.json, named `food-log-api` | App goes to GitHub Pages and Worker to Cloudflare; keeping them separate keeps each simple | One combined Worker serving the app (car-care-log style) |
| 2026-12-09 | AI model is a one-line setting (`AI_MODEL`); try `@cf/meta/llama-3.1-8b-instruct-fast` first, fall back to `@cf/zai-org/glm-4.7-flash` | Cloudflare deprecated the other Llama 3.1 8B variants in 2026, and the `-fast` doc page now returns 404 (checked 2026-12-09) | Locking in one model |
| 2026-12-09 | Keep `@cf/meta/llama-3.1-8b-instruct-fast` | Local test passed: the test meal split into 5 foods, each matched to USDA | Switching model now |
| 2026-12-09 | No PWA plugin, icon library or storage helper: hand-written manifest, service worker, icons and IndexedDB wrapper | Fewer dependencies; same approach as car-care-log. Only React, Vite and TypeScript added | vite-plugin-pwa (could still add later) |
| 2026-12-09 | Appearance setting (Dark / Light / Match phone), Dark by default | House style is dark-first; Windows light mode was showing the light theme | Always follow the device |
| 2026-12-09 | Suggested protein 1.6 g/kg; fiber 14 g per 1,000 kcal; calorie floor 1,200 (women) / 1,500 (men); goal adjustment −500 / 0 / +300 kcal | Mid-range for active adults (AND/DC/ACSM 2016); Dietary Guidelines fiber rule; common safety floor | — |
| 2026-12-09 | Amounts come from USDA servings (`/portions`); AI grams only as fallback | AI guessed 140-180 g for two eggs; USDA "1 large" = 46 g gives 92 g (tested live) | Trusting AI grams |
| 2026-12-09 | Re-rank USDA matches; AI asked for natural units and "raw" for fresh produce | Live test matched "a banana" to banana powder | USDA order as-is |
| 2026-12-09 | AI estimates grams; USDA gives nutrients per 100 g; the app multiplies | Keeps every number from USDA, and grams are easy to edit | AI-estimated nutrients |
| 2026-12-09 | Automated UI checks with `playwright-core` (dev only), driving the Chrome already on the laptop | Claude checks each story and its screenshots before handover; no browser download | Manual checklists; full Playwright (downloads its own browsers); Chrome extension (permission prompts) |
| 2026-12-10 | Backup = Share sheet with a .json (restore) and a .csv (spreadsheet); restore replaces everything, keeps the passcode, with Undo; reminder after 7 days, "Later" = 1 day | One tap to Files / iCloud Drive on iPhone; the passcode is a secret and backups may sit in iCloud | Automatic cloud backup (needs an account/server); merging on restore (risk of duplicates) |
| 2026-12-10 | Added "delete a logged food" to Sprint 1 (tap a food on Today → details → Delete, with Undo) | Needed for daily use; only Undo-right-after-save existed | Later sprint |
| 2026-12-13 | Sprint 1 review fixes: offline first launch saves all app files on install; Save button never counts missing calories as 0; "not available" wording everywhere; damaged backups refused before anything is cleared, and restore rolls back on any error | Reviewer agent findings (2026-12-13) | Publishing first, fixing later |
| 2026-12-13 | Host on GitHub Pages under the `y3kebatlij` account | The Worker already allows `https://y3kebatlij.github.io`; same account as SportZone and GunnersNews247 | `eyuel1424` (would need a Worker CORS change) |
| 2026-12-13 | Commits use the GitHub noreply email; the 6 existing commits were rewritten to it before the first push | The repo will be public and commit emails are visible to anyone | Keep the personal email in history |
| 2026-12-15 | Published: public repo `y3kebatlij/food-log`, deployed by GitHub Actions on every push to `main` | Free for public repos (GitHub docs checked 2026-12-15); no manual upload steps | Pushing a built `gh-pages` branch by hand |
| 2026-12-15 | Sprint 1 done: acceptance criteria (stories 1, 2, 3, 8, 9) accepted | Automated checks passed, and you confirmed the iPhone check and logging a real day | — |
| 2026-12-15 | Sprint 2 is daily foods and easy portions; photo moves to Sprint 3 | Your retro: everyday foods and portions were the biggest friction | Photo first |
| 2026-12-15 | Common foods are built into the app with USDA numbers (`src/lib/commonFoods.json`, generated by a script) | One tap, works offline, no AI guessing; every number still comes from USDA | Relying on the AI for everyday foods |
| 2026-12-15 | A bowl = your own cups (1½ to start) × USDA's cup weight for that food | USDA has no "bowl" | A fixed gram weight for every food |
| 2026-12-15 | Default protein powder is Garden of Life Raw Organic Meal, chocolate, from USDA's Branded database (FDC 2507077); 1 scoop = 38.5 g | It's the one I use, and USDA's numbers match the label (150 kcal, 20 g protein, 6 g fiber) | USDA's generic powder (still under "Change") |
| 2026-12-15 | Costco foods use USDA's generic entries | USDA has no Kirkland croissant (checked 2026-12-15); label values would need an exception to the USDA-only rule | Typing in label values (can revisit) |
| 2026-12-16 | Sprint 2 done: acceptance criteria accepted | Automated checks passed, the live site was tested, and you confirmed the iPhone check | — |

## Sources

- FDA, Key Nutrients and Your Health: https://fda.gov/media/135621/download
- FDA, Daily Value reference: https://www.fda.gov/food/nutrition-facts-label/daily-value-nutrition-and-supplement-facts-labels
- USDA FoodData Central API guide: https://fdc.nal.usda.gov/api-guide.html
- Open Food Facts API docs: https://openfoodfacts.github.io/openfoodfacts-server/api
- Cloudflare Workers AI pricing: https://developers.cloudflare.com/workers-ai/platform/pricing/
- Cloudflare Workers AI privacy: https://developers.cloudflare.com/workers-ai/privacy/ , https://developers.cloudflare.com/workers-ai/platform/privacy/
- Gemini API pricing (rejected option): https://ai.google.dev/pricing
- WebKit speech bug: https://bugs.webkit.org/show_bug.cgi?id=225298
- WebKit storage (home-screen exemption): https://bugs.webkit.org/show_bug.cgi?id=237350
- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- GitHub Pages plans: https://docs.github.com/en/pages/getting-started-with-github-pages/about-github-pages
- App benchmarks: https://www.bgr.com/2246095/best-food-apps-to-track-your-calories/ , https://www.appstoretracker.com/best/calorie-counter-apps , https://apps.apple.com/us/app/287529757 , https://dc.fortune.com/article/best-calorie-counter-apps
