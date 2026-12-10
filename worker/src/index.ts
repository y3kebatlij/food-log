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
  portions: { label: string; grams: number }[];
}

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

  const parsed = (await askAiForFoods(text, env)).slice(0, MAX_FOODS);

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
- unit: e.g. "large", "slice", "cup", "tbsp", "g", "serving"
- grams: your best estimate of the total grams eaten for that line (number)
- usda_query: a short generic search phrase for the USDA FoodData Central database,
  e.g. "egg whole fried", "bread white toasted", "butter salted", "coffee brewed", "milk 2%"
Split combined items into separate foods ("toast with butter" = toast + butter,
"coffee with milk" = coffee + milk). If no amount is given, assume one typical serving.
Never include calories or nutrient values. Ignore anything that is not food or drink.`;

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
      unit: String(f?.unit ?? "serving").trim(),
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
  return (data.foods ?? []).map(toMatch);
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

  const portions = (food.foodMeasures ?? [])
    .filter((m: any) => typeof m?.gramWeight === "number" && m.gramWeight > 0 && m.disseminationText)
    .slice(0, 6)
    .map((m: any) => ({ label: String(m.disseminationText), grams: m.gramWeight }));

  return {
    fdcId: food.fdcId,
    description: String(food.description ?? ""),
    dataType: String(food.dataType ?? ""),
    per100g,
    portions,
  };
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
