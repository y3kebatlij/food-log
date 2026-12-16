// The app's data, loaded once from IndexedDB and shared with every screen.
// Changes update the screen first, then save; if saving fails the change is rolled back.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { getAll, getByDate, kvGet, kvSet, put, remove, requestPersistentStorage, todayKey } from './db'
import { dailyTargets, type Profile, type TargetOverrides } from './goals'
import type { NutrientKey, Targets } from './nutrients'
import type { Entry } from './entries'
import { DEFAULT_BOWL_CUPS } from './portions'
import { restoreBackup, type Backup } from './backup'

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
  firstUsedAt: string // ISO date-time; the backup reminder counts from here until the first backup
  backupSnoozedUntil: string | null // ISO date-time; "Later" on the reminder
  bowlCups: number // how many cups the user's bowl holds
  weights: WeightEntry[] // oldest first
  today: string // YYYY-MM-DD the entries below belong to
  entries: Entry[] // today's logged foods, oldest first
}

interface Store {
  data: AppData
  currentWeight: number | null
  targets: Targets | null
  saveProfile: (profile: Profile, weightLb: number) => Promise<void>
  setOverride: (key: keyof TargetOverrides, value: number | undefined) => Promise<void>
  setHidden: (hidden: NutrientKey[]) => Promise<void>
  setPasscode: (passcode: string) => Promise<void>
  setBowlCups: (cups: number) => Promise<void>
  addEntries: (entries: Entry[]) => Promise<void>
  removeEntries: (ids: string[]) => Promise<void>
  markBackedUp: () => Promise<void>
  snoozeBackup: () => Promise<void>
  restore: (backup: Backup) => Promise<void>
}

const byLoggedAt = (a: Entry, b: Entry) => a.loggedAt.localeCompare(b.loggedAt)

async function loadEntries(day: string): Promise<Entry[]> {
  return (await getByDate<Entry>('entries', day)).sort(byLoggedAt)
}

const StoreContext = createContext<Store | null>(null)

async function loadAll(): Promise<AppData> {
  const today = todayKey()
  const [profile, overrides, hidden, passcode, lastBackupAt, firstUsed, snoozed, bowlCups, weights, entries] = await Promise.all([
    kvGet<Profile>('profile'),
    kvGet<TargetOverrides>('overrides'),
    kvGet<NutrientKey[]>('hidden'),
    kvGet<string>('passcode'),
    kvGet<string>('lastBackupAt'),
    kvGet<string>('firstUsedAt'),
    kvGet<string>('backupSnoozedUntil'),
    kvGet<number>('bowlCups'),
    getAll<WeightEntry>('weights'),
    loadEntries(today),
  ])
  let firstUsedAt = firstUsed
  if (!firstUsedAt) {
    firstUsedAt = new Date().toISOString()
    await kvSet('firstUsedAt', firstUsedAt)
  }
  return {
    profile: profile ?? null,
    overrides: overrides ?? {},
    hidden: hidden ?? [],
    passcode: passcode ?? '',
    lastBackupAt: lastBackupAt ?? null,
    firstUsedAt,
    backupSnoozedUntil: snoozed ?? null,
    bowlCups: bowlCups && bowlCups > 0 ? bowlCups : DEFAULT_BOWL_CUPS,
    weights: weights.sort((a, b) => a.date.localeCompare(b.date)),
    today,
    entries,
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

  // A new day starts a fresh Today: when the app comes back to the front after midnight,
  // load the new day's entries (the app often stays open in the background on the iPhone).
  const loadedDay = useRef<string | null>(null)
  loadedDay.current = data?.today ?? null
  useEffect(() => {
    const refreshDay = () => {
      if (document.visibilityState !== 'visible') return
      const day = todayKey()
      if (!loadedDay.current || loadedDay.current === day) return
      loadedDay.current = day
      loadEntries(day)
        .then((entries) => setData((cur) => (cur ? { ...cur, today: day, entries } : cur)))
        .catch(console.error)
    }
    document.addEventListener('visibilitychange', refreshDay)
    window.addEventListener('focus', refreshDay)
    return () => {
      document.removeEventListener('visibilitychange', refreshDay)
      window.removeEventListener('focus', refreshDay)
    }
  }, [])

  // Optimistic update: show the change now, save it, undo it if the save fails.
  // `change` can be a function of the latest data, so quick successive changes (save, then Undo)
  // never work from an out-of-date copy.
  const update = useCallback(async (change: Partial<AppData> | ((d: AppData) => Partial<AppData>), save: () => Promise<unknown>) => {
    let before: AppData | null = null
    setData((d) => {
      before = d
      if (!d) return d
      return { ...d, ...(typeof change === 'function' ? change(d) : change) }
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
      setBowlCups: async (bowlCups) => update({ bowlCups }, () => kvSet('bowlCups', bowlCups)),
      addEntries: async (added) => {
        await update(
          (d) => ({ entries: [...d.entries, ...added.filter((e) => e.date === d.today)].sort(byLoggedAt) }),
          async () => {
            for (const e of added) await put('entries', e)
          },
        )
      },
      removeEntries: async (ids) => {
        await update(
          (d) => ({ entries: d.entries.filter((e) => !ids.includes(e.id)) }),
          async () => {
            for (const id of ids) await remove('entries', id)
          },
        )
      },
      markBackedUp: async () => {
        const at = new Date().toISOString()
        await update({ lastBackupAt: at, backupSnoozedUntil: null }, async () => {
          await kvSet('lastBackupAt', at)
          await kvSet('backupSnoozedUntil', null)
        })
      },
      snoozeBackup: async () => {
        const until = new Date(Date.now() + 86_400_000).toISOString()
        await update({ backupSnoozedUntil: until }, () => kvSet('backupSnoozedUntil', until))
      },
      // Replace everything on the phone with the backup (the passcode stays), then reload.
      restore: async (backup) => {
        await restoreBackup(backup)
        setData(await loadAll())
      },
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
