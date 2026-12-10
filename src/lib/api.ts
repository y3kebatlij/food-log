// Talks to the food-log-api Worker (worker/src/index.ts). The address is not secret;
// the passcode (saved on the phone, entered in Settings) is what lets the app in.

import type { Per100g } from './entries'
import type { Portion } from './portions'

export const WORKER_URL = 'https://food-log-api.eyuelkt.workers.dev'

export class ApiError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

export async function callWorker<T>(path: string, passcode: string, init: RequestInit = {}): Promise<T> {
  if (!passcode) throw new ApiError('no_passcode', 'Add your passcode in Settings first.')
  if (!navigator.onLine) throw new ApiError('offline', "You're offline. Connect to the internet and try again.")

  let res: Response
  try {
    res = await fetch(`${WORKER_URL}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', 'X-Passcode': passcode, ...init.headers },
    })
  } catch {
    throw new ApiError('network', "Couldn't reach Food Log's server. Check your connection and try again.")
  }

  const body = (await res.json().catch(() => null)) as { error?: string; message?: string } | null
  if (!res.ok) throw new ApiError(body?.error ?? 'error', body?.message ?? 'Something went wrong. Try again.')
  return body as T
}

export const checkConnection = (passcode: string) => callWorker<{ ok: boolean; model: string }>('/health', passcode)

// ---------- Story 3: meal lookups ----------

export interface UsdaMatch {
  fdcId: number
  description: string
  dataType: string
  per100g: Per100g
}

export interface ParsedFood {
  name: string
  quantity: number
  unit: string
  grams: number // the AI's estimate (fallback only)
  usdaQuery: string
  matches: UsdaMatch[]
  lookupFailed?: boolean
}

export const parseMeal = (text: string, passcode: string) =>
  callWorker<{ foods: ParsedFood[] }>('/parse', passcode, { method: 'POST', body: JSON.stringify({ text }) })

export const searchFoods = (query: string, passcode: string, n = 5) =>
  callWorker<{ matches: UsdaMatch[] }>(`/search?q=${encodeURIComponent(query)}&n=${n}`, passcode)

export const fetchPortions = (ids: number[], passcode: string) =>
  callWorker<{ portions: Record<string, Portion[]> }>(`/portions?ids=${ids.join(',')}`, passcode)
