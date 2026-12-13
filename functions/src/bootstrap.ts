import { setGlobalOptions } from "firebase-functions/v2";

// Musi wykonać się przed pierwszym `onCall` / `onRequest`.
// `index.ts` importuje ten moduł jako pierwszy.
setGlobalOptions({ region: "europe-west1" });
