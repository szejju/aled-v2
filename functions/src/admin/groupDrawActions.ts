/**
 * Zapis układu losowania i przydziału grup na kolejny sezon.
 * Zapis idzie stąd, po weryfikacji admina, a nie wprost z przeglądarki.
 */
import * as functions from "firebase-functions";
import { getAuth } from "firebase-admin/auth";
import { adminInstance, db } from "../database/connection.js";
import { isDivisionZero } from "../league/divisionZero.js";
import {
  isErasedPlayer,
  normalizeDrawDraft,
  normalizeSeasonDraw,
  previousSlots,
  readPlayerDiv,
  sameDivision,
  scheduleHasLeagueMatches,
  stripPlayersFromOtherLevels,
} from "../league/groupDrawStore.js";

const verifyAdmin = async (uid: string): Promise<boolean> => {
  const userRecord = await getAuth(adminInstance()).getUser(uid);
  const email = (userRecord.email || "").toLowerCase();
  const snap = await db().ref("settings/adminEmails").once("value");
  const raw = snap.val();
  const entries = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object"
      ? Object.values(raw as Record<string, unknown>)
      : [];
  const adminEmails = entries
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => entry.toLowerCase());
  return adminEmails.includes(email);
};

async function requireAdmin(request: functions.https.CallableRequest): Promise<void> {
  const uid = request.auth?.uid;
  if (!uid) throw new functions.https.HttpsError("unauthenticated", "Brak autoryzacji.");
  if (!(await verifyAdmin(uid))) {
    throw new functions.https.HttpsError("permission-denied", "Brak uprawnień admina.");
  }
}

/** Odczyt układu koszyków. Reguły RTDB wymagają claimu `admin`, którego to konto nie dostaje. */
export const loadGroupDrawDrafts = functions.https.onCall(async (request) => {
  await requireAdmin(request);
  const snap = await db().ref("settings/groupDrawDrafts").once("value");
  return { drafts: snap.val() ?? null };
});

export const saveGroupDrawDraft = functions.https.onCall(async (request) => {
  await requireAdmin(request);
  const parsed = normalizeDrawDraft(request.data);
  if (!parsed.ok) throw new functions.https.HttpsError("invalid-argument", parsed.message);

  const { level, draft } = parsed;
  const draftRef = db().ref(`settings/groupDrawDrafts/${level}`);
  const tx = await draftRef.transaction((current: unknown) => {
    const previous = current && typeof current === "object" ? (current as { updatedAt?: unknown }).updatedAt : undefined;
    const previousAt = typeof previous === "number" ? previous : Number.NaN;
    if (Number.isFinite(previousAt) && previousAt > draft.updatedAt) return undefined;
    return draft;
  });

  if (!tx.committed) {
    return { success: true, message: "Zostawiam nowszy układ." };
  }
  return { success: true, message: "Zapisano układ losowania." };
});

export const saveNextSeasonGroupDraw = functions.https.onCall(async (request) => {
  await requireAdmin(request);
  const parsed = normalizeSeasonDraw(request.data);
  if (!parsed.ok) throw new functions.https.HttpsError("invalid-argument", parsed.message);

  const { level, groupCount, groups } = parsed.draw;
  const database = db();
  const [playersSnap, scheduleSnap, drawSnap] = await Promise.all([
    database.ref("players").once("value"),
    database.ref("schedule").once("value"),
    database.ref("settings/nextSeasonDraw").once("value"),
  ]);

  const roster = playersSnap.val() && typeof playersSnap.val() === "object"
    ? playersSnap.val() as Record<string, unknown>
    : {};
  const ids = groups.flatMap((group) => group.playerIds);
  for (const id of ids) {
    const player = roster[id];
    if (!player || typeof player !== "object") {
      throw new functions.https.HttpsError("failed-precondition", "W składzie jest zawodnik, którego nie ma w bazie.");
    }
    if (isDivisionZero(readPlayerDiv(player))) {
      throw new functions.https.HttpsError("failed-precondition", "Graczy z Dywizji 0 nie obejmuje losowanie grup.");
    }
    if (isErasedPlayer(player)) {
      throw new functions.https.HttpsError("failed-precondition", "Wymazanego zawodnika nie da się przypisać na kolejny sezon.");
    }
  }

  const live = scheduleHasLeagueMatches(scheduleSnap.val());
  const drawRoot = drawSnap.val();
  const before = previousSlots(
    drawRoot && typeof drawRoot === "object" ? (drawRoot as Record<string, unknown>)[level] : null,
  );
  const nextIds = new Set(ids);
  const updates: Record<string, unknown> = {
    ...stripPlayersFromOtherLevels(drawRoot, nextIds, level),
    [`settings/groupDrawDrafts/${level}`]: null,
    [`settings/nextSeasonDraw/${level}`]: {
      groupCount,
      savedAt: Date.now(),
      groups: Object.fromEntries(groups.map((group) => [
        group.letter,
        { slotId: group.slotId, playerIds: group.playerIds },
      ])),
    },
  };

  if (!live) {
    for (const group of groups) {
      for (const id of group.playerIds) updates[`players/${id}/div`] = group.slotId;
    }
    for (const [id, slot] of before) {
      if (nextIds.has(id)) continue;
      if (sameDivision(readPlayerDiv(roster[id]), slot)) updates[`players/${id}/div`] = "";
    }
  }

  await database.ref().update(updates);
  const count = ids.length;
  return {
    success: true,
    appliedNow: !live,
    message: live
      ? `Zapisano przydział ${count} zawodników na kolejny sezon. Bieżące dywizje zostają, dopóki sezon ma mecze. Grupy wejdą przy archiwizacji, przed datą startu.`
      : `Przypisano ${count} zawodników do wylosowanych grup. Sezon nie ma meczów ligowych, więc dywizja jest już ustawiona i zostanie przy archiwizacji.`,
  };
});
