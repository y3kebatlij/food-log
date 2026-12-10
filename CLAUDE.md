# Food Log: project notes for Claude

- Brief (approved 2026-12-08): docs/PROJECT_BRIEF.md. Sprint 1 = stories 1, 2, 3, 8, 9.
- Personal app, one user (me), iPhone home-screen PWA. Clean dark mobile-first house style.
- Food logs, profile and goals live only on the phone (IndexedDB). Never commit food data,
  backups or exports. The repo will be public: no keys or personal data in code.
- `worker/` is the Cloudflare Worker `food-log-api`. Secrets USDA_API_KEY and APP_PASSCODE
  are Worker secrets (and worker/.dev.vars locally). Every request needs the `X-Passcode` header.
- Rule: the AI only identifies foods and amounts; every nutrient number comes from USDA.
  Missing USDA values are `null` and shown as "not available", never 0.
- The AI model name is the `AI_MODEL` var in worker/wrangler.jsonc.
- Ask before adding any dependency. Approved so far: wrangler@4 (dev dependency in worker/, 2026-12-09).
- Keep README.md, ARCHITECTURE.md and this file in step with the code.
