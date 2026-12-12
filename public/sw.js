/* Zastępuje rejestrację v1 (`navigator.serviceWorker.register('/sw.js')`, cache `edart-liga-v1`).
 * Po aktywacji czyści stary cache i wyrejestrowuje wyłącznie tę rejestrację.
 * Nowy worker aplikacji jest pod `/sw-v2.js` i tej rejestracji nie dotyka. */
self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(
        keys
          .filter((key) => key === 'edart-liga-v1' || key.startsWith('edart-liga'))
          .map((key) => caches.delete(key)),
      )
      await self.clients.claim()
      await self.registration.unregister()
    })(),
  )
})
