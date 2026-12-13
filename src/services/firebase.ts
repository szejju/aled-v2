// ============================================================================
// services/firebase.ts
// Inicjalizacja Firebase SDK po stronie klienta (Web).
//
// Konfiguracja pochodzi wyłącznie ze zmiennych Vite (.env.local / .env.production).
// W buildzie produkcyjnym brak wymaganych zmiennych kończy start czytelnym błędem.
// ============================================================================

import { initializeApp, type FirebaseApp } from 'firebase/app'
import {
  getAuth,
  connectAuthEmulator,
  type Auth,
} from 'firebase/auth'
import { getFunctions, connectFunctionsEmulator, type Functions } from 'firebase/functions'
import { getDatabase, type Database } from 'firebase/database'

const FIREBASE_KEYS = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_DATABASE_URL',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_STORAGE_BUCKET',
  'VITE_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_FIREBASE_APP_ID',
] as const

function readEnv(name: string): string {
  const value = import.meta.env[name]
  return typeof value === 'string' ? value.trim() : ''
}

function firebaseConfigFromEnv() {
  const required = import.meta.env.PROD
    ? [...FIREBASE_KEYS, 'VITE_ARCHIVE_DB_URL']
    : [...FIREBASE_KEYS]
  const missing = required.filter((key) => !readEnv(key))
  if (missing.length > 0) {
    const file = import.meta.env.PROD ? '.env.production' : '.env.local'
    throw new Error(
      `Brak konfiguracji Firebase (${missing.join(', ')}). Uzupełnij ${file}. Aplikacja nie łączy się z bazą testową jako zamiennik.`,
    )
  }

  return {
    apiKey: readEnv('VITE_FIREBASE_API_KEY'),
    authDomain: readEnv('VITE_FIREBASE_AUTH_DOMAIN'),
    databaseURL: readEnv('VITE_FIREBASE_DATABASE_URL'),
    projectId: readEnv('VITE_FIREBASE_PROJECT_ID'),
    storageBucket: readEnv('VITE_FIREBASE_STORAGE_BUCKET'),
    messagingSenderId: readEnv('VITE_FIREBASE_MESSAGING_SENDER_ID'),
    appId: readEnv('VITE_FIREBASE_APP_ID'),
  }
}

let app: FirebaseApp | null = null
let authClient: Auth | null = null
let functionsClient: Functions | null = null
let databaseClient: Database | null = null

/**
 * Zwraca (leniwie) instancję Firebase App.
 */
export function getApp(): FirebaseApp {
  if (!app) {
    app = initializeApp(firebaseConfigFromEnv())
  }
  return app
}

/**
 * Zwraca (leniwie) instancję Firebase Auth.
 */
export function getAuthClient(): Auth {
  if (!authClient) {
    authClient = getAuth(getApp())

    if (import.meta.env.DEV && import.meta.env.VITE_USE_FUNCTIONS_EMULATOR === 'true') {
      connectAuthEmulator(authClient, 'http://localhost:9099', { disableWarnings: true })
    }
  }
  return authClient
}

/**
 * Zwraca (leniwie) klienta Cloud Functions.
 * Region musi zgadzać się z regionem wdrożenia funkcji (europe-west1).
 */
export function getFunctionsClient(): Functions {
  if (!functionsClient) {
    functionsClient = getFunctions(getApp(), 'europe-west1')

    // Lokalny emulator Cloud Functions (np. `firebase emulators:start`).
    if (import.meta.env.DEV && import.meta.env.VITE_USE_FUNCTIONS_EMULATOR === 'true') {
      connectFunctionsEmulator(functionsClient, 'localhost', 5001)
    }
  }
  return functionsClient
}

/**
 * Zwraca (leniwie) klienta Realtime Database.
 */
export function getDatabaseClient(): Database {
  if (!databaseClient) {
    databaseClient = getDatabase(getApp())
  }
  return databaseClient
}
