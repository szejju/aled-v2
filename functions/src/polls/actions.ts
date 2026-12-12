// ============================================================================
// polls/actions.ts
// Głosowanie w ankietach – zabezpieczone OWASP (głos per playerId).
// ============================================================================

import { HttpsError, onCall } from "firebase-functions/v2/https";
import { db as openDatabase } from "../database/connection.js";

// ---- submitPollVote ------------------------------------------------------

export const submitPollVote = onCall(async (request) => {
  // 1. Autoryzacja
  const uid = request.auth?.uid;
  if (!uid)
    throw new HttpsError(
      "unauthenticated",
      "Musisz być zalogowany, aby głosować."
    );

  // 2. Walidacja wejścia
  const { pollId, optionKey } = request.data;
  if (!pollId || !optionKey)
    throw new HttpsError(
      "invalid-argument",
      "Brakujące dane ankiety."
    );

  const db = openDatabase();

  try {
    // 3. Znajdź playerId na podstawie uid
    const userSnap = await db
      .ref("players")
      .orderByChild("uid")
      .equalTo(uid)
      .once("value");

    if (!userSnap.exists())
      throw new HttpsError(
        "permission-denied",
        "Nie znaleziono profilu gracza."
      );

    const playerId = Object.keys(userSnap.val())[0];

    // 4. Zapis głosu pod identyfikatorem gracza (OWASP – nikt nie nadpisze cudzego)
    await db.ref(`polls/${pollId}/votes/${playerId}`).set(optionKey);

    return { success: true, message: "Twój głos został zapisany!" };
  } catch (error: any) {
    throw new HttpsError(
      error.code || "internal",
      error.message
    );
  }
});