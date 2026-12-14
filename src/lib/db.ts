// IndexedDB: the phone's built-in database. All food data lives here, on the phone only.
//
// Stores
//   kv       key -> value   profile, target overrides, hidden nutrients, passcode, backup date
//   weights  by date        { date: 'YYYY-MM-DD', lb }  one weigh-in per day (story 1)
//   entries  by id          logged foods, indexed by date (story 3)

const DB_NAME = 'food-log'
const DB_VERSION = 1

export type StoreName = 'kv' | 'weights' | 'entries'

let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('This browser has no on-device storage.'))
      return
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv')
      if (!db.objectStoreNames.contains('weights')) db.createObjectStore('weights', { keyPath: 'date' })
      if (!db.objectStoreNames.contains('entries')) {
        db.createObjectStore('entries', { keyPath: 'id' }).createIndex('date', 'date')
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Could not open storage.'))
  })
  dbPromise.catch(() => {
    dbPromise = null // let the next call retry
  })
  return dbPromise
}

function promisify<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function withStore<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  const tx = db.transaction(store, mode)
  const result = await promisify(fn(tx.objectStore(store)))
  if (mode === 'readwrite') {
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error ?? new Error('Save was cancelled.'))
    })
  }
  return result
}

export const kvGet = <T>(key: string) => withStore<T | undefined>('kv', 'readonly', (s) => s.get(key))
export const kvSet = (key: string, value: unknown) => withStore('kv', 'readwrite', (s) => s.put(value, key))

export const getAll = <T>(store: Exclude<StoreName, 'kv'>) => withStore<T[]>(store, 'readonly', (s) => s.getAll())
export const put = (store: Exclude<StoreName, 'kv'>, value: unknown) => withStore(store, 'readwrite', (s) => s.put(value))
export const remove = (store: Exclude<StoreName, 'kv'>, key: IDBValidKey) => withStore(store, 'readwrite', (s) => s.delete(key))

export async function getByDate<T>(store: 'entries', date: string): Promise<T[]> {
  return withStore<T[]>(store, 'readonly', (s) => s.index('date').getAll(date))
}

// Story 8: replace everything in one transaction, so a restore either fully happens or not at all.
// `keepKv` keys (e.g. the passcode) survive the restore.
export async function replaceAll(kv: Record<string, unknown>, weights: unknown[], entries: unknown[], keepKv: string[]): Promise<void> {
  // Read what to keep first: awaiting inside the write transaction could let it auto-close.
  const kept = await Promise.all(keepKv.map(async (k) => [k, await kvGet(k)] as const))
  const db = await openDb()
  const tx = db.transaction(['kv', 'weights', 'entries'], 'readwrite')
  const kvStore = tx.objectStore('kv')
  kvStore.clear()
  tx.objectStore('weights').clear()
  tx.objectStore('entries').clear()
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error ?? new Error('Restore was cancelled.'))
  })
  try {
    for (const [k, v] of kept) if (v !== undefined) kvStore.put(v, k)
    for (const [k, v] of Object.entries(kv)) if (v !== undefined && v !== null) kvStore.put(v, k)
    for (const w of weights) tx.objectStore('weights').put(w)
    for (const e of entries) tx.objectStore('entries').put(e)
  } catch (err) {
    // A bad record (e.g. no key) throws here, after the clears were queued. Abort so the
    // clears are rolled back too and the old data stays exactly as it was.
    try {
      tx.abort()
    } catch {
      // Already aborted by the browser: nothing to undo.
    }
    await done.catch(() => undefined)
    throw err
  }
  await done
}

// Ask the browser not to clear our data under storage pressure (best effort).
export function requestPersistentStorage(): void {
  navigator.storage?.persist?.().catch(() => undefined)
}

// Local date as 'YYYY-MM-DD' (not UTC, so a late dinner stays on the right day).
export function todayKey(date = new Date()): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}
