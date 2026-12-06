import { cert, getApp, getApps, initializeApp, type App } from "firebase-admin/app";
import { getDatabase, getDatabaseWithUrl, type Database } from "firebase-admin/database";

// ─── Inicjalizacja głównej instancji Firebase (ale-dart-dev) ─────────────────
// Używamy Application Default Credentials (środowisko Cloud Functions / emulator)
// lub fallback do service-account.json dla lokalnego developmentu.

const OPERATIONAL_DB_URL =
  "https://ale-dart-dev-default-rtdb.europe-west1.firebasedatabase.app";

let defaultDb: Database;
let archiveDb: Database | null = null;

/** Domyślna aplikacja, także na ciepłej instancji — bez drugiego initializeApp. */
function existingDefaultApp(): App | undefined {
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

  // W środowisku Cloud Functions ADC działa automatycznie.
  // Lokalnie – można ustawić GOOGLE_APPLICATION_CREDENTIALS lub podać ścieżkę jawnie.
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const serviceAccount = require("../service-account.json");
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
 */
export function db(): Database {
  if (!defaultDb) {
    const app = initMainApp();
    defaultDb = getDatabase(app);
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
  archiveDb = getDatabaseWithUrl(archiveDbUrl, app);
  return archiveDb;
}

/**
 * Zwraca instancję admin Firestore (jeśli potrzebna w przyszłości).
 */
export function adminInstance(): App {
  return initMainApp();
}