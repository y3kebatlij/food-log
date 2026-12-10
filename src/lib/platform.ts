// Small browser helpers. Settings that only affect the screen (tips, last tab) live in
// localStorage; food data lives in IndexedDB (see db.ts).

export function isStandalone(): boolean {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

export function isIos(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

// localStorage can be unavailable (private mode, storage full): never let that break the app.
export function readSetting(key: string): string | null {
  try {
    return localStorage.getItem(`food-log:${key}`)
  } catch {
    return null
  }
}

export function writeSetting(key: string, value: string): void {
  try {
    localStorage.setItem(`food-log:${key}`, value)
  } catch {
    /* ignore */
  }
}

export function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('Offline support unavailable', err))
  })
}
