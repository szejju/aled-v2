// ============================================================================
// admin/cupActions.ts
// Status Pucharu Ligi. Losowanie grup i drabinka żyją w adminFunctions.ts.
// ============================================================================

import { HttpsError, onCall } from "firebase-functions/v2/https";
import { db } from "../database/connection.js";
import { verifyAdmin } from "./auth.js";

export const setCupStatusAdmin = onCall(async (request) => {
  const uid = request.auth?.uid;
  if (!uid || !(await verifyAdmin(uid)))
    throw new HttpsError("permission-denied", "Brak uprawnień.");

  const { status } = request.data;
  if (!status)
    throw new HttpsError("invalid-argument", "Brak statusu.");

  await db().ref("cup/settings/status").set(status);
  return { success: true, message: `Status zmieniony na: ${status}` };
});
