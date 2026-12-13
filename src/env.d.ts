/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Osobna instancja RTDB z archiwum sezonów. W buildzie produkcyjnym jest wymagana. */
  readonly VITE_ARCHIVE_DB_URL?: string
  readonly VITE_FIREBASE_API_KEY?: string
  readonly VITE_FIREBASE_AUTH_DOMAIN?: string
  readonly VITE_FIREBASE_DATABASE_URL?: string
  readonly VITE_FIREBASE_PROJECT_ID?: string
  readonly VITE_FIREBASE_STORAGE_BUCKET?: string
  readonly VITE_FIREBASE_MESSAGING_SENDER_ID?: string
  readonly VITE_FIREBASE_APP_ID?: string
  readonly VITE_USE_FUNCTIONS_EMULATOR?: string
}

// Vue Component declaration for TypeScript
declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<{}, {}, any>
  export default component
}
