// Food Log service worker (story 9): lets the app open with no internet.
//
// - Pages: try the network first (so updates arrive), fall back to the saved copy offline.
// - App files (JS/CSS/icons): use the saved copy if there is one, else fetch and save it.
// - On install, the page AND every ./assets/ file it links to are saved, so the very first
//   offline launch works (not only launches after a later online visit).
// - Calls to the food-log-api Worker and USDA are never cached: they pass straight through.
// Your food data lives in IndexedDB, not here, so it is always available offline.

// Bump this name when the caching logic changes: old caches are deleted on activate.
const CACHE = 'food-log-v2'
const SHELL = ['./', './index.html', './manifest.webmanifest', './favicon.svg', './apple-touch-icon.png', './icon-192.png']

// Save the shell, then read the saved index.html and save the built JS/CSS it links to.
// Vite gives those files hashed names, so they can't be listed here by hand.
async function precache() {
  const cache = await caches.open(CACHE)
  await cache.addAll(SHELL)
  const page = await cache.match('./index.html')
  const html = page ? await page.text() : ''
  const assets = new Set()
  for (const m of html.matchAll(/(?:src|href)="(?:\.\/)?(assets\/[^"]+)"/g)) assets.add(`./${m[1]}`)
  await cache.addAll([...assets])
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone()
          caches.open(CACHE).then((cache) => cache.put('./index.html', copy))
          return response
        })
        .catch(() => caches.match('./index.html').then((cached) => cached || Response.error())),
    )
    return
  }

  event.respondWith(
    // ignoreVary: files saved on install were fetched without the headers the page sends
    // (e.g. Origin for crossorigin scripts), so a "Vary" response header would stop them matching.
    // Safe here: app files have hashed names, so one URL always means one exact file.
    caches.match(request, { ignoreVary: true }).then(
      (cached) =>
        cached ||
        fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone()
            caches.open(CACHE).then((cache) => cache.put(request, copy))
          }
          return response
        }),
    ),
  )
})
