// food-log-api: the small Cloudflare Worker behind the Food Log app.
//
// Why it exists: the USDA key and the AI must not live in the website (anything in a
// website is public). The app sends the meal text here; this Worker asks Workers AI
// to list the foods and amounts, then looks each one up in USDA FoodData Central.
// The AI never supplies nutrient numbers: every number comes from USDA.
//
// Every request must carry the private passcode in the "X-Passcode" header, so
// strangers cannot use up the free daily AI allowance.
//
// Endpoints
//   GET  /health            -> { ok, model }                      (checks the passcode)
//   POST /parse  {text}     -> { foods: [ParsedFood + USDA matches] }
//   GET  /search?q=banana   -> { matches: [UsdaMatch] }            (pick a better match)
//   GET  /portions?ids=1,2  -> { portions: { [fdcId]: [{ label, grams }] } }  (USDA serving sizes)
//
// Portions are a separate call on purpose: USDA's full food records are large, and parsing
// them inside /parse would risk the Free plan's 10 ms CPU limit per request.

interface Env {
  AI: { run(model: string, input: unknown): Promise<unknown> };
  USDA_API_KEY: string; // secret
  APP_PASSCODE: string; // secret
  AI_MODEL: string; // var in wrangler.jsonc
  ALLOWED_ORIGINS: string; // var in wrangler.jsonc, comma-separated
}

// USDA nutrient ids -> the app's nutrient keys (story 2). Values are per 100 g.
const NUTRIENTS: Record<number, string> = {
  1008: "calories", // Energy, kcal
  1003: "protein", // g
  1005: "carbs", // g
  1004: "fat", // g
  1258: "saturatedFat", // g
  1079: "fiber", // g
  1235: "addedSugars", // g (often missing in USDA: shown as "not available")
  1093: "sodium", // mg
  1114: "vitaminD", // µg
  1087: "calcium", // mg
  1089: "iron", // mg
  1092: "potassium", // mg
};
// Some Foundation foods report energy only as Atwater values instead of 1008.
const ENERGY_FALLBACKS = [2047, 2048];

const GENERIC_DATA_TYPES = ["Foundation", "SR Legacy", "Survey (FNDDS)"];
const MAX_TEXT_LENGTH = 500;
const MAX_FOODS = 12; // keeps us well under the Free plan's 50 outbound requests
const MATCHES_PER_FOOD = 5;

type Nutrients = Record<string, number | null>; // null = "not available"

interface UsdaMatch {
  fdcId: number;
  description: string;
  dataType: string;
  per100g: Nutrients;
}

interface Portion {
  label: string; // "1 large", "1 cup", "1 slice", "1 serving (typical)"
  grams: number; // grams for that one portion
}

const MAX_PORTION_IDS = 12;

interface ParsedFood {
  name: string;
  quantity: number;
  unit: string;
  grams: number;
  usdaQuery: string;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const cors = corsHeaders(request, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    try {
      if (!(await passcodeOk(request, env))) {
        return json({ error: "bad_passcode", message: "Passcode missing or wrong. Check Settings." }, 401, cors);
      }

      const url = new URL(request.url);
      if (url.pathname === "/health" && request.method === "GET") {
        return json({ ok: true, model: env.AI_MODEL }, 200, cors);
      }
      if (url.pathname === "/parse" && request.method === "POST") {
        return await handleParse(request, env, cors);
      }
      if (url.pathname === "/search" && request.method === "GET") {
        const q = (url.searchParams.get("q") ?? "").trim().slice(0, 100);
        if (!q) return json({ error: "empty_query", message: "Type a food to search for." }, 400, cors);
        const n = clamp(Number(url.searchParams.get("n")) || 8, 1, 20);
        return json({ matches: await searchUsda(q, n, env) }, 200, cors);
      }
      if (url.pathname === "/portions" && request.method === "GET") {
        const ids = (url.searchParams.get("ids") ?? "")
          .split(",")
          .map((s) => Number(s.trim()))
          .filter((n) => Number.isInteger(n) && n > 0)
          .slice(0, MAX_PORTION_IDS);
        if (ids.length === 0) return json({ error: "no_ids", message: "No foods to look up." }, 400, cors);
        return json({ portions: await fetchPortions(ids, env) }, 200, cors);
      }
      return json({ error: "not_found", message: "Unknown address." }, 404, cors);
    } catch (err) {
      return errorResponse(err, cors);
    }
  },
};

// ---------- /parse ----------

async function handleParse(request: Request, env: Env, cors: HeadersInit): Promise<Response> {
  const body = (await request.json().catch(() => null)) as { text?: unknown } | null;
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text) return json({ error: "empty_text", message: "Describe your meal first." }, 400, cors);
  if (text.length > MAX_TEXT_LENGTH) {
    return json({ error: "too_long", message: `Keep it under ${MAX_TEXT_LENGTH} characters.` }, 400, cors);
  }

  const parsed = tidyFoods(text, await askAiForFoods(text, env).catch((err) => {
    // The small model sometimes garbles its reply; a second try nearly always works.
    if (err instanceof AppError && err.code === "ai_bad_output") return askAiForFoods(text, env);
    throw err;
  })).slice(0, MAX_FOODS);

  // Look up all foods in parallel. One failed lookup should not sink the whole meal.
  const foods = await Promise.all(
    parsed.map(async (food) => {
      try {
        return { ...food, matches: await searchUsda(food.usdaQuery, MATCHES_PER_FOOD, env) };
      } catch {
        return { ...food, matches: [] as UsdaMatch[], lookupFailed: true };
      }
    }),
  );
  return json({ foods }, 200, cors);
}

const SYSTEM_PROMPT = `You turn a meal description into a list of foods for a food diary.
Return JSON only, shaped as {"foods":[...]}. For each food give:
- name: short name as the user said it, e.g. "eggs"
- quantity: number, e.g. 2
- unit: the natural unit for that food, e.g. "large" (eggs), "slice" (bread), "medium" (fruit),
  "cup", "bowl" (soup), "scoop" (protein powder), "tbsp", "tsp", "oz", "g". Keep the unit the
  user said. Use "serving" only when nothing else fits.
- grams: your best estimate of the total grams eaten for that line (number)
- usda_query: a short generic search phrase for the USDA FoodData Central database,
  e.g. "egg whole fried", "bread white toasted", "butter salted", "coffee brewed", "milk 2%".
  For whole fresh fruit or vegetables add "raw" (e.g. "banana raw", "apple raw").
  For oats, rice and pasta add "cooked" unless the user says dry (e.g. "oatmeal cooked").
A cooked dish is ONE food, never split into ingredients: "chicken noodle soup", "chicken with rice",
"fish with rice", "beef with rice", "macaroni and cheese", "pasta with tomato sauce". Its usda_query is
the dish ("soup chicken noodle", "chicken and rice"). Keep words like "homemade" or "Costco" in the name.
Only split things added on top or on the side ("toast with butter" = toast + butter,
"coffee with milk" = coffee + milk, "protein shake with milk" = protein powder + milk). If no amount is given, assume one typical serving.
Never include calories or nutrient values. Ignore anything that is not food or drink.`;

// The small AI model is inconsistent with a few everyday phrases, so fixed rules finish the job.
// Checked by tests/worker-check.mjs.
const MILK_KIND = String.raw`(?:(whole|skim|2%|almond|oat|soy)\s+)?milk\b(?!\s+(?:chocolate|tea|coffee|shake|latte)|\s*latte)`;
const CUP_OF = String.raw`(?:(?:a|one|1|some)\s+(?:(?:cup|glass|splash)\s+of\s+)?)?`;
const PLANT_MILKS = ["almond", "oat", "soy"];

// The amount you say always wins: the AI once turned "6 oz chicken" into 1 oz.
function keepSaidAmounts(text: string, foods: ParsedFood[]): ParsedFood[] {
  const result = [...foods];
  const said = /(\d+(?:\.\d+)?)\s*(oz|ounces?|g|gms?|grams?|cups?|bowls?|scoops?|slices?|tbsp|tsp|servings?|pieces?)\s+(?:of\s+)?([^,.;\d]+)/gi;
  for (const m of text.matchAll(said)) {
    const quantity = Number(m[1]);
    const words = m[3].toLowerCase().split(/\b(?:and|with|in|plus)\b/)[0].split(/[^a-z]+/).filter((w) => w.length > 2);
    const i = result.findIndex((f) => words.some((w) => f.name.toLowerCase().includes(w.replace(/s$/, ""))));
    if (i < 0 || !(quantity > 0)) continue;
    const unit = m[2].toLowerCase().replace(/^(?:g|gms?|grams?)$/, "g").replace(/^ounces?$/, "oz").replace(/(cup|bowl|scoop|slice|serving|piece)s$/, "$1");
    const f = result[i];
    const grams = unit === "g" ? quantity : unit === "oz" ? quantity * 28.35 : (f.grams / f.quantity) * quantity;
    if (f.quantity !== quantity || f.unit.toLowerCase().replace(/s$/, "") !== unit) result[i] = { ...f, quantity, unit, grams };
  }
  return result;
}

function tidyFoods(text: string, foods: ParsedFood[]): ParsedFood[] {
  let result = keepSaidAmounts(text, foods);
  const isMilk = (f: ParsedFood) => /\bmilk\b/i.test(f.name) && !/chocolate|shake|latte|oatmeal|\boats\b/i.test(f.name);

  // "fish with rice" is one dish. If you weighed the meat ("6 oz chicken with rice"), keep both.
  for (const m of text.matchAll(/\b(chicken|fish|beef)\s+(?:and|with|&)\s+rice\b/gi)) {
    const meat = m[1].toLowerCase();
    const main = result.find((f) => f.name.toLowerCase().includes(meat) && !/rice/i.test(f.name));
    const rice = result.find((f) => /^(\w+ )?rice$/i.test(f.name));
    if (!main) continue;
    if (/^(g|gms?|grams?|kg|oz|ounces?|lbs?|pounds?)$/i.test(main.unit)) {
      if (!result.some((f) => /\brice\b/i.test(f.name))) {
        result.splice(result.indexOf(main) + 1, 0, { name: "rice", quantity: 1, unit: "serving", grams: 158, usdaQuery: "rice white cooked" });
      }
      continue;
    }
    const unit = /^(plates?|bowls?|cups?)$/i.test(main.unit) ? main.unit : "serving";
    const dish = { ...main, unit, name: `${meat} with rice`, grams: main.grams + (rice?.grams ?? 150), usdaQuery: `${meat} and rice` };
    result = result.filter((f) => f !== rice).map((f) => (f === main ? dish : f));
  }

  // "oatmeal with milk" / "oats with water": USDA has these as one food, so don't count the milk twice.
  const oats = new RegExp(String.raw`\b(?:oats|oatmeal|porridge)\s+(?:(?:made|cooked)\s+)?(?:with|in)\s+(?:(water)\b|${MILK_KIND})`, "i").exec(text);
  // "oatmeal with 1 cup of milk": you gave the milk an amount, so keep it and count the oats with water.
  const oatsAndMilk = /\b(?:oats|oatmeal|porridge)\s+(?:with|in|and)\s+(?:[\d.\/]+|an?|one|two|half)\s+[\w\s]*?\bmilk\b/i.test(text);
  const oatFood = result.find((f) => /\b(oats?|oatmeal|porridge)\b/i.test(f.name) && !/^oat milk$/i.test(f.name) && !/\bbars?\b|cookie|bread/i.test(f.name));
  if (oatFood && (oats || oatsAndMilk)) {
    const liquid = oats && !oats[1] ? (PLANT_MILKS.includes((oats[2] ?? "").toLowerCase()) ? `${oats[2].toLowerCase()} milk` : "milk") : "water";
    const usda = liquid === "water" || liquid === "milk" ? liquid : "non-dairy milk";
    const at = result.indexOf(oatFood);
    result[at] = { ...oatFood, name: `oatmeal with ${liquid}`, usdaQuery: `oatmeal regular or quick made with ${usda} no added fat` };
    if (oats) {
      const same = (f: ParsedFood) => f !== result[at] && (oats[1] ? /^water$/i.test(f.name.trim()) : isMilk(f));
      // Mentioned once: it's the oats' milk, so drop every copy. Mentioned again ("and a coffee
      // with milk"): drop only the one next to the oats.
      const once = (text.match(oats[1] ? /\bwater\b/gi : /\bmilk\b/gi) ?? []).length === 1;
      result = result.filter((f, i) => !same(f) || (!once && i !== at + 1));
    }
  }

  // "2 scoops of protein with oat milk": make sure the milk is there too, right after the powder.
  const shake = new RegExp(
    String.raw`(?:\bprotein\s+(?:shake|powder|drink)|\bscoops?\s+(?:of\s+)?(?:whey\s+)?protein(?:\s+(?:shake|powder))?|\bwhey)\s+(?:mixed\s+)?(?:with|and|in)\s+${CUP_OF}${MILK_KIND}`,
    "i",
  ).exec(text);
  const powderAt = result.findIndex((f) => /protein|whey/i.test(f.name) && !/\bbars?\b/i.test(f.name));
  if (shake && powderAt >= 0 && !(result[powderAt + 1] && isMilk(result[powderAt + 1]))) {
    const kind = (shake[1] ?? "2%").toLowerCase();
    const plant = PLANT_MILKS.includes(kind);
    result.splice(powderAt + 1, 0, {
      name: shake[1] ? `${kind} milk` : "milk",
      quantity: 1,
      unit: "cup",
      grams: 244,
      usdaQuery: plant ? `${kind} milk unsweetened` : `milk ${kind}`,
    });
  }
  return result;
}

const FOODS_SCHEMA = {
  type: "object",
  properties: {
    foods: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          quantity: { type: "number" },
          unit: { type: "string" },
          grams: { type: "number" },
          usda_query: { type: "string" },
        },
        required: ["name", "quantity", "unit", "grams", "usda_query"],
      },
    },
  },
  required: ["foods"],
};

async function askAiForFoods(text: string, env: Env): Promise<ParsedFood[]> {
  const base = {
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: text },
    ],
    max_tokens: 800,
    temperature: 0.1,
  };

  let output: unknown;
  try {
    // JSON mode: asks the model to follow the schema exactly.
    output = await env.AI.run(env.AI_MODEL, {
      ...base,
      response_format: { type: "json_schema", json_schema: FOODS_SCHEMA },
    });
  } catch (err) {
    if (isQuotaError(err)) throw err;
    // Some models don't support JSON mode, or can't meet it: ask again in plain text.
    output = await env.AI.run(env.AI_MODEL, base);
  }

  const data = extractJson(output) as { foods?: unknown } | null;
  if (!data || !Array.isArray(data.foods)) throw new AppError("ai_bad_output", "The AI reply could not be read. Try again.");

  return data.foods
    .map((f: any): ParsedFood => ({
      name: String(f?.name ?? "").trim(),
      quantity: positiveNumber(f?.quantity, 1),
      unit: String(f?.unit ?? "").trim() || "serving",
      grams: positiveNumber(f?.grams, 100),
      usdaQuery: String(f?.usda_query ?? f?.name ?? "").trim(),
    }))
    .filter((f) => f.name && f.usdaQuery);
}

// Workers AI models reply in a few shapes: {response: object|string}, or the
// OpenAI-style {choices:[{message:{content}}]}. Handle all of them.
function extractJson(output: unknown): unknown {
  const o = output as any;
  let value = o?.response ?? o?.choices?.[0]?.message?.content ?? o;
  if (typeof value !== "string") return value;
  value = value.replace(/```(?:json)?/gi, "").trim();
  try {
    return JSON.parse(value);
  } catch {
    const start = value.indexOf("{");
    const end = value.lastIndexOf("}");
    if (start === -1 || end <= start) return null;
    try {
      return JSON.parse(value.slice(start, end + 1));
    } catch {
      return null;
    }
  }
}

// ---------- USDA FoodData Central ----------

async function searchUsda(query: string, pageSize: number, env: Env): Promise<UsdaMatch[]> {
  const url = `https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${encodeURIComponent(env.USDA_API_KEY)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query, dataType: GENERIC_DATA_TYPES, pageSize }),
  });
  if (res.status === 429) throw new AppError("usda_busy", "The USDA food database is busy. Try again in a few minutes.", 503);
  if (res.status === 403) throw new AppError("usda_key", "The USDA key was refused. Check the Worker's USDA_API_KEY secret.", 502);
  if (!res.ok) throw new AppError("usda_error", "The USDA food database didn't answer. Try again.", 502);

  const data = (await res.json()) as { foods?: any[] };
  return rerank((data.foods ?? []).map(toMatch), query);
}

// USDA's own ranking sometimes puts an unusual form first ("a banana" -> "Bananas, dehydrated,
// or banana powder"). Push special forms down unless the query asked for them; prefer results
// that contain more of the query's words. Stable: ties keep USDA's order.
const SPECIAL_FORMS = [
  "dehydrated", "powder", "dried", "canned", "frozen", "baby", "babyfood", "infant", "toddler",
  "concentrate", "flour", "imitation", "substitute", "formula", "freeze-dried", "giblets", "condensed",
  "rice noodle", "glutinous", "as ingredient", "nugget", "breaded", "tenders",
];

function rerank(matches: UsdaMatch[], query: string): UsdaMatch[] {
  const q = query.toLowerCase();
  const words = q.split(/[^a-z0-9%]+/).filter((w) => w.length > 2);
  const score = (m: UsdaMatch) => {
    const d = m.description.toLowerCase();
    const special = SPECIAL_FORMS.filter((w) => d.includes(w) && !q.includes(w)).length;
    const hits = words.filter((w) => d.includes(w.replace(/s$/, ""))).length;
    // USDA names start with the food itself: "Chicken breast, ..." beats "Bratwurst, chicken, ...".
    const head = d.split(",")[0];
    const inHead = words.some((w) => head.includes(w.replace(/s$/, ""))) ? 1 : 0;
    return hits * 2 + inHead * 3 - special * 10;
  };
  return matches
    .map((m, i) => ({ m, i, s: score(m) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.m);
}

function toMatch(food: any): UsdaMatch {
  const byId = new Map<number, number>();
  for (const n of food.foodNutrients ?? []) {
    if (typeof n?.nutrientId === "number" && typeof n?.value === "number") byId.set(n.nutrientId, n.value);
  }

  const per100g: Nutrients = {};
  for (const [id, key] of Object.entries(NUTRIENTS)) per100g[key] = byId.get(Number(id)) ?? null;
  if (per100g.calories === null) {
    const fallback = ENERGY_FALLBACKS.map((id) => byId.get(id)).find((v) => v !== undefined);
    per100g.calories = fallback ?? null;
  }

  return {
    fdcId: food.fdcId,
    description: String(food.description ?? ""),
    dataType: String(food.dataType ?? ""),
    per100g,
  };
}

// USDA serving sizes for up to 12 foods in one USDA request.
// SR Legacy / Foundation describe a portion as amount + modifier ("1" + "large");
// Survey (FNDDS) as portionDescription ("1 egg", "Quantity not specified").
async function fetchPortions(ids: number[], env: Env): Promise<Record<number, Portion[]>> {
  const url = `https://api.nal.usda.gov/fdc/v1/foods?api_key=${encodeURIComponent(env.USDA_API_KEY)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    // nutrients: [208] keeps SR Legacy records small; we only need the portions here.
    body: JSON.stringify({ fdcIds: ids, format: "full", nutrients: [208] }),
  });
  if (res.status === 429) throw new AppError("usda_busy", "The USDA food database is busy. Try again in a few minutes.", 503);
  if (!res.ok) throw new AppError("usda_error", "The USDA food database didn't answer. Try again.", 502);

  const foods = (await res.json()) as any[];
  const result: Record<number, Portion[]> = {};
  for (const food of foods ?? []) {
    const portions: Portion[] = [];
    for (const p of food?.foodPortions ?? []) {
      const portion = toPortion(p);
      if (portion && !portions.some((x) => x.label === portion.label)) portions.push(portion);
    }
    result[food.fdcId] = portions.slice(0, 12);
  }
  return result;
}

function toPortion(p: any): Portion | null {
  const grams = Number(p?.gramWeight);
  if (!Number.isFinite(grams) || grams <= 0) return null;
  const amount = Number(p?.amount) > 0 ? Number(p.amount) : 1;

  let label: string;
  const desc = typeof p?.portionDescription === "string" ? p.portionDescription.trim() : "";
  if (desc) {
    if (/^guideline amount/i.test(desc)) return null; // USDA survey helper rows, not real servings
    label = /^quantity not specified$/i.test(desc) ? "1 serving (typical)" : desc;
  } else {
    const unit = p?.measureUnit?.name && p.measureUnit.name !== "undetermined" ? String(p.measureUnit.name) : "";
    const modifier = typeof p?.modifier === "string" && !/^\d+$/.test(p.modifier) ? p.modifier.trim() : "";
    const words = [unit, modifier].filter(Boolean).join(" ");
    if (!words) return null;
    label = `1 ${words}`;
  }
  // Normalise to one portion ("2 large" weighing 100 g -> "1 large" weighing 50 g).
  return { label, grams: Math.round((grams / amount) * 10) / 10 };
}

// ---------- Passcode, CORS, errors ----------

async function passcodeOk(request: Request, env: Env): Promise<boolean> {
  const given = request.headers.get("X-Passcode") ?? "";
  if (!given || !env.APP_PASSCODE) return false;
  // Compare hashes in constant time so the passcode can't be guessed letter by letter.
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(given)),
    crypto.subtle.digest("SHA-256", enc.encode(env.APP_PASSCODE)),
  ]);
  return (crypto.subtle as any).timingSafeEqual(a, b);
}

function corsHeaders(request: Request, env: Env): HeadersInit {
  const origin = request.headers.get("Origin") ?? "";
  const allowed = (env.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim());
  return {
    "Access-Control-Allow-Origin": allowed.includes(origin) ? origin : allowed[0] ?? "",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Passcode",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

class AppError extends Error {
  constructor(public code: string, message: string, public status = 502) {
    super(message);
  }
}

function isQuotaError(err: unknown): boolean {
  return /neuron|allocation|quota|daily/i.test(String((err as Error)?.message ?? err));
}

function errorResponse(err: unknown, cors: HeadersInit): Response {
  if (err instanceof AppError) return json({ error: err.code, message: err.message }, err.status, cors);
  if (isQuotaError(err)) {
    return json({ error: "ai_quota", message: "Today's free AI allowance is used up. It resets at 7 PM Eastern (midnight UTC)." }, 503, cors);
  }
  console.error(err);
  return json({ error: "ai_unavailable", message: "The AI is unavailable right now. Try again." }, 503, cors);
}

function json(data: unknown, status: number, headers: HeadersInit): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...headers, "Content-Type": "application/json; charset=utf-8" },
  });
}

function positiveNumber(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}
