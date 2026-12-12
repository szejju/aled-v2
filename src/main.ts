import { createApp } from 'vue'
import App from './App.vue'
import router from './router'
import './style.css'

/**
 * v1 rejestrował `/sw.js` (cache `edart-liga-v1`).
 * Zdejmujemy tylko tę rejestrację i jej cache. `/sw-v2.js` zostaje.
 * Plik `public/sw.js` robi to samo po stronie workera, gdy stara karta
 * zdąży pobrać aktualizację zanim wystartuje ten moduł.
 */
function retireLegacyServiceWorker() {
  const cacheSweep =
    'caches' in window
      ? caches.keys().then((keys) =>
          Promise.all(
            keys
              .filter((key) => key === 'edart-liga-v1' || key.startsWith('edart-liga'))
              .map((key) => caches.delete(key)),
          ),
        )
      : Promise.resolve()

  const registrationSweep =
    'serviceWorker' in navigator
      ? navigator.serviceWorker.getRegistrations().then((registrations) =>
          Promise.all(
            registrations.map((registration) => {
              const script =
                registration.active?.scriptURL ||
                registration.waiting?.scriptURL ||
                registration.installing?.scriptURL ||
                ''
              if (!script.endsWith('/sw.js')) return undefined
              return registration.unregister()
            }),
          ),
        )
      : Promise.resolve()

  void Promise.all([cacheSweep, registrationSweep]).catch(() => {})
}

retireLegacyServiceWorker()

createApp(App)
  .use(router)
  .mount('#app')
