import type { App, ServiceAccount } from "firebase-admin/app";
import type { Auth } from "firebase-admin/auth";
import type { Database } from "firebase-admin/database";

// ─── Inicjalizacja głównej instancji Firebase (ale-dart-dev) ─────────────────
// Moduły firebase-admin ładują się dopiero przy pierwszym wywołaniu helpera.
// Import `lib/index.js` (odkrywanie funkcji przy `firebase deploy`) nie może
// wołać initializeApp, getDatabase ani otwierać połączenia z archiwum.

const OPERATIONAL_DB_URL =
  "https://ale-dart-dev-default-rtdb.europe-west1.firebasedatabase.app";

/**
 * Ten sam sentinel co `ServerValue.TIMESTAMP` (`{ ".sv": "timestamp" }`).
 * Stała nie wymaga załadowania pakietu firebase-admin przy imporcie modułu.
 */
export const SERVER_TIMESTAMP: { ".sv": "timestamp" } = Object.freeze({
  ".sv": "timestamp",
});

type AdminAppModule = typeof import("firebase-admin/app");
type AdminAuthModule = typeof import("firebase-admin/auth");
type AdminDatabaseModule = typeof import("firebase-admin/database");

let defaultDb: Database | undefined;
let archiveDb: Database | undefined;

function loadAppModule(): AdminAppModule {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require("firebase-admin/app") as AdminAppModule;
}

function loadAuthModule(): AdminAuthModule {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require("firebase-admin/auth") as AdminAuthModule;
}

function loadDatabaseModule(): AdminDatabaseModule {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require("firebase-admin/database") as AdminDatabaseModule;
}

/** Domyślna aplikacja, także na ciepłej instancji — bez drugiego initializeApp. */
function existingDefaultApp(): App | undefined {
  const { getApps, getApp } = loadAppModule();
  if (getApps().length === 0) return undefined;
  try {
    return getApp();
  } catch {
    return getApps()[0];
  }
}

function initMainApp(): App {
  const existing = existingDefaultApp();
  if (existing) return existing;

  const { cert, initializeApp } = loadAppModule();

  // W środowisku Cloud Functions ADC działa automatycznie.
  // Lokalnie – można ustawić GOOGLE_APPLICATION_CREDENTIALS lub podać ścieżkę jawnie.
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const serviceAccount = require("../service-account.json") as ServiceAccount & { private_key?: string };
    if (serviceAccount && serviceAccount.private_key) {
      return initializeApp({
        credential: cert(serviceAccount),
        databaseURL: OPERATIONAL_DB_URL,
      });
    }
  } catch {
    // service-account.json nie istnieje lub jest pusty – używamy ADC
  }

  try {
    return initializeApp({
      databaseURL: OPERATIONAL_DB_URL,
    });
  } catch (err) {
    const already = existingDefaultApp();
    const message = err instanceof Error ? err.message : "";
    if (already && /already exists/i.test(message)) return already;
    throw err;
  }
}

/**
 * Zwraca instancję głównej bazy danych Realtime DB dla ale-dart-dev.
 * Połączenie powstaje przy pierwszym wywołaniu, nie przy imporcie modułu.
 */
export function db(): Database {
  if (!defaultDb) {
    const app = initMainApp();
    defaultDb = loadDatabaseModule().getDatabase(app);
  }
  return defaultDb;
}

function normalizeDbUrl(url: string): string {
  return url.trim().replace(/\/+$/, "").toLowerCase();
}

/**
 * Osobna instancja Realtime Database na archiwum sezonów.
 *
 * Adres NIE jest zaszyty w repozytorium. Cloud Functions muszą dostać
 * `process.env.ARCHIVE_DB_URL` (osobny URL, inny niż baza operacyjna).
 * Brak zmiennej albo URL bazy głównej kończy się błędem — nigdy cichym
 * zapisem do instancji operacyjnej.
 *
 * `getDatabaseWithUrl` (firebase-admin 13) otwiera drugą bazę na domyślnej
 * aplikacji. Osobna aplikacja nie jest tworzona, więc ciepła instancja
 * nie trafia na „default app already exists” ani na zduplikowaną nazwę.
 * Wywołanie jest leniwe: deploy nie łączy się z archiwum podczas ładowania kodu.
 */
export function archiveDatabase(): Database {
  if (archiveDb) return archiveDb;

  const archiveDbUrl = process.env.ARCHIVE_DB_URL?.trim().replace(/\/+$/, "");
  if (!archiveDbUrl) {
    throw new Error(
      "Brak ARCHIVE_DB_URL. Archiwum wymaga osobnej instancji Realtime Database (process.env.ARCHIVE_DB_URL)."
    );
  }

  const normalized = normalizeDbUrl(archiveDbUrl);
  if (normalized === normalizeDbUrl(OPERATIONAL_DB_URL)) {
    throw new Error(
      "ARCHIVE_DB_URL wskazuje na operacyjną bazę główną. Ustaw adres osobnej instancji."
    );
  }

  const app = initMainApp();
  archiveDb = loadDatabaseModule().getDatabaseWithUrl(archiveDbUrl, app);
  return archiveDb;
}

/**
 * Zwraca instancję admina (jeśli potrzebna w przyszłości).
 * Aplikacja powstaje dopiero przy wywołaniu.
 */
export function adminInstance(): App {
  return initMainApp();
}

/** Auth Admin SDK. Moduł `firebase-admin/auth` ładuje się przy pierwszym użyciu. */
export function adminAuth(): Auth {
  return loadAuthModule().getAuth(adminInstance());
}
