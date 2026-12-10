// The app's data, loaded once from IndexedDB and shared with every screen.
// Changes update the screen first, then save; if saving fails the change is rolled back.

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { getAll, kvGet, kvSet, put, requestPersistentStorage, todayKey } from './db'
import { dailyTargets, type Profile, type TargetOverrides } from './goals'
import type { NutrientKey, Targets } from './nutrients'

export interface WeightEntry {
  date: string // YYYY-MM-DD
  lb: number
}

export interface AppData {
  profile: Profile | null
  overrides: TargetOverrides
  hidden: NutrientKey[]
  passcode: string
  lastBackupAt: string | null // ISO date-time
  weights: WeightEntry[] // oldest first
}

interface Store {
  data: AppData
  currentWeight: number | null
  targets: Targets | null
  saveProfile: (profile: Profile, weightLb: number) => Promise<void>
  setOverride: (key: keyof TargetOverrides, value: number | undefined) => Promise<void>
  setHidden: (hidden: NutrientKey[]) => Promise<void>
  setPasscode: (passcode: string) => Promise<void>
}

const StoreContext = createContext<Store | null>(null)

async function loadAll(): Promise<AppData> {
  const [profile, overrides, hidden, passcode, lastBackupAt, weights] = await Promise.all([
    kvGet<Profile>('profile'),
    kvGet<TargetOverrides>('overrides'),
    kvGet<NutrientKey[]>('hidden'),
    kvGet<string>('passcode'),
    kvGet<string>('lastBackupAt'),
    getAll<WeightEntry>('weights'),
  ])
  return {
    profile: profile ?? null,
    overrides: overrides ?? {},
    hidden: hidden ?? [],
    passcode: passcode ?? '',
    lastBackupAt: lastBackupAt ?? null,
    weights: weights.sort((a, b) => a.date.localeCompare(b.date)),
  }
}

// Loads the data, then renders the app; shows `loading` meanwhile, or `failed` with a Retry.
export function DataProvider({ loading, failed, children }: { loading: ReactNode; failed: (retry: () => void) => ReactNode; children: ReactNode }) {
  const [data, setData] = useState<AppData | null>(null)
  const [error, setError] = useState(false)

  const load = useCallback(() => {
    setError(false)
    loadAll()
      .then(setData)
      .catch((err) => {
        console.error(err)
        setError(true)
      })
  }, [])

  useEffect(() => {
    load()
    requestPersistentStorage()
  }, [load])

  // Optimistic update: show the change now, save it, undo it if the save fails.
  const update = useCallback(async (change: Partial<AppData>, save: () => Promise<unknown>) => {
    let before: AppData | null = null
    setData((d) => {
      before = d
      return d ? { ...d, ...change } : d
    })
    try {
      await save()
    } catch (err) {
      if (before) setData(before)
      throw err
    }
  }, [])

  const store = useMemo<Store | null>(() => {
    if (!data) return null
    const currentWeight = data.weights.length ? data.weights[data.weights.length - 1].lb : null
    const targets = data.profile && currentWeight ? dailyTargets(data.profile, currentWeight, data.overrides) : null
    return {
      data,
      currentWeight,
      targets,
      saveProfile: async (profile, weightLb) => {
        const entry: WeightEntry = { date: todayKey(), lb: weightLb }
        const weights = [...data.weights.filter((w) => w.date !== entry.date), entry].sort((a, b) => a.date.localeCompare(b.date))
        const weightChanged = currentWeight !== weightLb
        await update({ profile, weights: weightChanged ? weights : data.weights }, async () => {
          await kvSet('profile', profile)
          if (weightChanged) await put('weights', entry)
        })
      },
      setOverride: async (key, value) => {
        const overrides = { ...data.overrides }
        if (value === undefined) delete overrides[key]
        else overrides[key] = value
        await update({ overrides }, () => kvSet('overrides', overrides))
      },
      setHidden: async (hidden) => update({ hidden }, () => kvSet('hidden', hidden)),
      setPasscode: async (passcode) => update({ passcode }, () => kvSet('passcode', passcode)),
    }
  }, [data, update])

  if (error) return <>{failed(load)}</>
  if (!store) return <>{loading}</>
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>
}

export function useStore(): Store {
  const store = useContext(StoreContext)
  if (!store) throw new Error('useStore must be used inside DataProvider')
  return store
}
