# Food Log: project notes for Claude

- Brief (approved 2026-12-08): docs/PROJECT_BRIEF.md. Sprint 1 = stories 1, 2, 3, 8, 9, plus delete a
  logged food (2026-12-10). Sprint 1 done 2026-12-15; Sprint 2 = daily foods and easy portions, done 2026-12-16
  (in the brief); photo is Sprint 3.
- Live: https://y3kebatlij.github.io/food-log/ (public repo y3kebatlij/food-log). Every push to main
  publishes it via .github/workflows/deploy.yml, so ask before pushing. The Worker's ALLOWED_ORIGINS has
  https://y3kebatlij.github.io. Commit email in this repo is the GitHub noreply address; never
  commit with the personal email.
- Personal app, one user (me), iPhone home-screen PWA. Clean dark mobile-first house style.
- Food logs, profile and goals live only on the phone (IndexedDB). Never commit food data,
  backups or exports. The repo is public: no keys or personal data in code.
- `worker/` is the Cloudflare Worker `food-log-api`. Secrets USDA_API_KEY and APP_PASSCODE
  are Worker secrets (and worker/.dev.vars locally). Every request needs the `X-Passcode` header.
- Rule: the AI only identifies foods and amounts; every nutrient number comes from USDA.
  Missing USDA values are `null` and shown as "not available", never 0.
- Everyday foods and portions: `src/lib/quickFoods.ts`, `src/lib/portions.ts`. commonFoods.json is
  generated from USDA (tools/build-common-foods.mjs): never edit its numbers by hand.
- The AI model name is the `AI_MODEL` var in worker/wrangler.jsonc.
- Ask before adding any dependency. Approved so far: wrangler@4 (worker/, dev), react, react-dom,
  vite, @vitejs/plugin-react, typescript, @types/react, @types/react-dom, playwright-core (dev,
  uses installed Chrome) (2026-12-09).
  Declined for now: vite-plugin-pwa, icon libraries, IndexedDB helpers (hand-written instead).
- UI checks: run `npm.cmd run build`, then `npm.cmd run test:ui` (the offline check serves dist/) (tests/ui-check.mjs, headless Chrome at iPhone 16 size)
  and look at the screenshots in tests/output/ yourself before handing over. Extend the script
  for each new story. Don't use the Chrome extension tools (permission prompts).
- After changing the Worker's prompt or `tidyFoods`: run wrangler dev on port 8787, then
  `npm.cmd run test:worker` (real AI, small free-quota cost).
- Test meal lookups at http://localhost:5173 (`npm.cmd run dev`); the Worker's CORS list only
  allows that and the GitHub Pages origin.
- Keep README.md, ARCHITECTURE.md and this file in step with the code.
