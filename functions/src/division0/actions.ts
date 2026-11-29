// Dywizja 0: zapis, umawianie, tabela, terminarz i promocja do slotu ligowego.
// Zapis tylko z Cloud Functions. Mecze nie wchodzą do DPI, Gabloty ani Gali.

import { HttpsError, onCall } from "firebase-functions/v2/https";
import * as admin from "firebase-admin";
import { db } from "../database/connection.js";
import { verifyAdmin } from "../admin/auth.js";
import {
  DIVISION_ZERO_LABEL,
  DIVISION_ZERO_PAIRS,
  DIVISION_ZERO_SCHEDULE,
  divisionZeroPairKey,
  isDivisionZero,
} from "../league/divisionZero.js";
import { plausibleLocalTimestamp } from "../league/roundWindow.js";
import { playerDirectory } from "../players/publicName.js";
import { isSingleWalkover, listedScore } from "../league/walkover.js";
import { buildDivisionZeroTable } from "./table.js";

const OPEN_STATUSES = new Set([
  "proposed",
  "accepted",
  "pending_result",
  "pending_approval",
  "scheduled",
  "upcoming",
  "unscheduled",
  "pending_exception",
]);

const PROTOCOL_PENDING = new Set(["pending_result", "pending_approval"]);

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function safeId(value: unknown): string {
  const id = text(value);
  if (!id || id.length > 128 || /[.#$[\]/]/.test(id)) return "";
  return id;
}

function personName(data: Record<string, unknown>, id: string): string {
  const last = text(data.lastName);
  const first = text(data.firstName);
  return `${last} ${first}`.trim() || id;
}

function statusOf(match: Record<string, unknown>): string {
  return text(match.status).toLowerCase();
}

function holdIsErased(player: Record<string, unknown>): boolean {
  const hold = asRecord(player.rosterHold);
  return hold?.erased === true;
}

function canJoin(div: unknown): boolean {
  if (isDivisionZero(div)) return true;
  if (typeof div !== "string" || div.trim() === "") return true;
  return div.toUpperCase().includes("POCZEKALNIA");
}

function positiveInt(value: unknown, fallback: number): number {
  const parsed = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function firstPlayer(snapshot: admin.database.DataSnapshot): { id: string; data: Record<string, unknown> } | null {
  if (!snapshot.exists()) return null;
  const record = snapshot.val();
  if (!record || typeof record !== "object" || Array.isArray(record)) return null;
  const id = Object.keys(record)[0];
  if (!id) return null;
  const row = (record as Record<string, unknown>)[id];
  const data = row && typeof row === "object" && !Array.isArray(row)
    ? row as Record<string, unknown>
    : {};
  return { id, data };
}

async function ownPlayer(uid: string, email: string | null): Promise<{ id: string; data: Record<string, unknown> }> {
  const players = db().ref("players");
  const byUid = firstPlayer(await players.orderByChild("uid").equalTo(uid).once("value"));
  if (byUid) return byUid;
  const authEmail = email?.trim() ?? "";
  if (authEmail) {
    const byEmail = firstPlayer(await players.orderByChild("email").equalTo(authEmail).once("value"));
    if (byEmail) {
      const storedUid = byEmail.data.uid;
      if (typeof storedUid !== "string" || !storedUid.trim()) {
        await players.child(byEmail.id).update({ uid });
        byEmail.data.uid = uid;
      }
      return byEmail;
    }
  }
  throw new HttpsError("not-found", "Nie znaleziono profilu gracza przypisanego do tego konta.");
}

function authEmail(request: { auth?: { token?: { email?: unknown } } | null }): string | null {
  const email = request.auth?.token?.email;
  return typeof email === "string" && email.trim() ? email.trim() : null;
}

function verifiedShot(value: unknown): boolean {
  return text(value) === "verified";
}

async function currentSeason(database: admin.database.Database): Promise<number> {
  const snap = await database.ref("settings/currentSeason").once("value");
  return positiveInt(snap.val(), 1);
}

export const joinDivisionZero = onCall({ cors: true }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Brak autoryzacji.");

  const player = await ownPlayer(uid, authEmail(request));
  if (holdIsErased(player.data)) {
    throw new HttpsError("failed-precondition", "Ten profil został wymazany.");
  }
  if (player.data.isDisqualified === true) {
    throw new HttpsError("failed-precondition", "Profil w rezerwie nie wchodzi do Dywizji 0.");
  }
  if (!canJoin(player.data.div)) {
    throw new HttpsError("failed-precondition", "Dywizja 0 jest dla zawodników bez miejsca w Głównej Lidze.");
  }
  if (isDivisionZero(player.data.div)) {
    return { success: true, message: "Jesteś już w Dywizji 0." };
  }
  const missing: string[] = [];
  if (!verifiedShot(player.data.verifyAvg)) missing.push("średnią");
  if (!verifiedShot(player.data.verifyCam)) missing.push("kamerę");
  if (missing.length > 0) {
    throw new HttpsError(
      "failed-precondition",
      `Najpierw zweryfikuj ${missing.join(" i ")}.`,
    );
  }

  await db().ref(`players/${player.id}/div`).set(DIVISION_ZERO_LABEL);
  return { success: true, message: "Jesteś w Dywizji 0. Możesz umawiać mecze." };
});

export const createDivisionZeroMatch = onCall({ cors: true }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Brak autoryzacji.");

  const data = (request.data ?? {}) as {
    opponentId?: unknown;
    date?: unknown;
    time?: unknown;
    timestamp?: unknown;
  };
  const opponentId = safeId(data.opponentId);
  const date = text(data.date);
  const time = text(data.time);
  const timestamp = typeof data.timestamp === "number" ? data.timestamp : Number.NaN;
  if (!opponentId || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) {
    throw new HttpsError("invalid-argument", "Podaj rywala, datę i godzinę.");
  }
  if (!plausibleLocalTimestamp(date, time, timestamp)) {
    throw new HttpsError("invalid-argument", "Godzina musi być lokalnym czasem gracza.");
  }
  if (timestamp <= Date.now()) {
    throw new HttpsError("failed-precondition", "Termin nie może być w przeszłości.");
  }

  const database = db();
  const player = await ownPlayer(uid, authEmail(request));
  if (player.id === opponentId) {
    throw new HttpsError("invalid-argument", "Wybierz innego zawodnika.");
  }
  if (!isDivisionZero(player.data.div) || player.data.isDisqualified === true) {
    throw new HttpsError("failed-precondition", "Mecz umawia zawodnik Dywizji 0.");
  }

  const opponentSnap = await database.ref(`players/${opponentId}`).once("value");
  const opponent = asRecord(opponentSnap.val());
  if (!opponent || !isDivisionZero(opponent.div) || opponent.isDisqualified === true) {
    throw new HttpsError("failed-precondition", "Rywal musi być w Dywizji 0.");
  }

  const scheduleSnap = await database.ref(DIVISION_ZERO_SCHEDULE).once("value");
  const schedule = asRecord(scheduleSnap.val()) ?? {};
  for (const value of Object.values(schedule)) {
    const match = asRecord(value);
    if (!match) continue;
    const sides = [text(match.p1Id), text(match.p2Id)];
    if (!sides.includes(player.id) || !sides.includes(opponentId)) continue;
    const status = statusOf(match);
    if (PROTOCOL_PENDING.has(status) || OPEN_STATUSES.has(status)) {
      throw new HttpsError("failed-precondition", "Masz już otwarte spotkanie z tym zawodnikiem.");
    }
  }

  const season = await currentSeason(database);
  const counted = await database.ref("division0/meta/nextMatch").transaction((current) => {
    const n = typeof current === "number" && Number.isInteger(current) && current > 0 ? current + 1 : 1;
    return n;
  });
  const serial = positiveInt(counted.snapshot.val(), 1);
  const matchId = `S${season}-D0-M${serial}`;
  const pairRef = database.ref(`${DIVISION_ZERO_PAIRS}/${divisionZeroPairKey(player.id, opponentId)}`);
  const stale = asRecord((await pairRef.once("value")).val());
  if (stale && text(stale.matchId)) {
    const locked = asRecord((await database.ref(`${DIVISION_ZERO_SCHEDULE}/${text(stale.matchId)}`).once("value")).val());
    const lockedStatus = locked ? statusOf(locked) : "";
    if (!locked || (!OPEN_STATUSES.has(lockedStatus) && !PROTOCOL_PENDING.has(lockedStatus))) {
      await pairRef.set(null);
    }
  }

  const locked = await pairRef.transaction((current) => {
    if (current) return;
    return { matchId, at: Date.now() };
  });
  if (!locked.committed) {
    throw new HttpsError("failed-precondition", "Masz już otwarte spotkanie z tym zawodnikiem.");
  }

  try {
    await database.ref(`${DIVISION_ZERO_SCHEDULE}/${matchId}`).set({
      id: matchId,
      p1Id: player.id,
      p2Id: opponentId,
      p1Name: personName(player.data, player.id),
      p2Name: personName(opponent, opponentId),
      div: DIVISION_ZERO_LABEL,
      season,
      status: "proposed",
      proposedDate: date,
      proposedTime: time,
      proposedTimestamp: timestamp,
      proposerId: player.id,
      proposedBy: player.id,
      score1: "",
      score2: "",
      createdAt: admin.database.ServerValue.TIMESTAMP,
    });
  } catch (error) {
    await pairRef.set(null);
    console.error("[createDivisionZeroMatch]", error);
    throw new HttpsError("internal", "Nie udało się zapisać spotkania.");
  }

  return { success: true, message: "Propozycja wysłana do rywala.", matchId };
});

export const getDivisionZeroTable = onCall({ cors: true }, async () => {
  const database = db();
  const [playersSnap, scheduleSnap] = await Promise.all([
    database.ref("players").once("value"),
    database.ref(DIVISION_ZERO_SCHEDULE).once("value"),
  ]);
  return {
    success: true,
    division: DIVISION_ZERO_LABEL,
    config: { promo: 0, playoffs: 0, releg: 0 },
    players: buildDivisionZeroTable(playersSnap.val(), scheduleSnap.val()),
    penalties: [],
  };
});

export const getDivisionZeroSchedule = onCall({ cors: true }, async () => {
  const database = db();
  const [scheduleSnap, playersSnap] = await Promise.all([
    database.ref(DIVISION_ZERO_SCHEDULE).once("value"),
    database.ref("players").once("value"),
  ]);
  const names = playerDirectory(playersSnap.val());
  const schedule = asRecord(scheduleSnap.val()) ?? {};
  const matches = Object.entries(schedule).flatMap(([id, value]) => {
    const match = asRecord(value);
    if (!match || statusOf(match) === "cancelled") return [];
    const scores = listedScore(match, "league");
    const singleWalkover = isSingleWalkover(match);
    const hasScore = scores !== null && (
      (typeof match.score1 === "number" && typeof match.score2 === "number") || singleWalkover
    );
    let badgeState = "upcoming";
    if (hasScore) badgeState = "finished";
    else if (match.status === "accepted") badgeState = "scheduled";
    else if (match.status === "pending_exception") badgeState = "exception";
    else if (match.status === "proposed") badgeState = "in_negotiation";
    const proposedTimestamp = typeof match.proposedTimestamp === "number" ? match.proposedTimestamp : 0;
    const p1 = names.lookup(match.p1Id);
    const p2 = names.lookup(match.p2Id);
    return [{
      ...match,
      id,
      div: DIVISION_ZERO_LABEL,
      round: "",
      score1: hasScore && scores ? scores.score1 : match.score1,
      score2: hasScore && scores ? scores.score2 : match.score2,
      isWalkover: singleWalkover || match.isWalkover === true,
      p1FirstName: p1.firstName,
      p1LastName: p1.lastName,
      p2FirstName: p2.firstName,
      p2LastName: p2.lastName,
      displayDate: text(match.proposedDate) || text(match.date) || null,
      displayTime: text(match.proposedTime) || text(match.time) || null,
      badgeState,
      hasScore,
      proposedTimestamp,
    }];
  });
  matches.sort((a, b) => (a.proposedTimestamp || 0) - (b.proposedTimestamp || 0) || String(a.id).localeCompare(String(b.id)));

  return {
    success: true,
    division: DIVISION_ZERO_LABEL,
    schedule: matches.length > 0 ? [{ round: "spotkania", roundTitle: "Spotkania", matches }] : [],
  };
});

export const promoteFromDivisionZero = onCall({ cors: true }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Brak autoryzacji.");
  if (!(await verifyAdmin(uid))) throw new HttpsError("permission-denied", "Brak uprawnień.");

  const data = (request.data ?? {}) as { oldPlayerId?: unknown; newPlayerId?: unknown };
  const oldPlayerId = safeId(data.oldPlayerId);
  const newPlayerId = safeId(data.newPlayerId);
  if (!oldPlayerId || !newPlayerId || oldPlayerId === newPlayerId) {
    throw new HttpsError("invalid-argument", "Wskaż wycofanego zawodnika i zmiennika.");
  }

  const database = db();
  const [oldSnap, newSnap, scheduleSnap, zeroSnap] = await Promise.all([
    database.ref(`players/${oldPlayerId}`).once("value"),
    database.ref(`players/${newPlayerId}`).once("value"),
    database.ref("schedule").once("value"),
    database.ref(DIVISION_ZERO_SCHEDULE).once("value"),
  ]);
  const oldPlayer = asRecord(oldSnap.val());
  const newPlayer = asRecord(newSnap.val());
  if (!oldPlayer) throw new HttpsError("not-found", "Zastępowany gracz nie istnieje.");
  if (!newPlayer) throw new HttpsError("not-found", "Zmiennik nie istnieje.");
  if (!isDivisionZero(newPlayer.div)) {
    throw new HttpsError("failed-precondition", "Zmiennik musi być w Dywizji 0.");
  }
  if (newPlayer.isDisqualified === true || holdIsErased(newPlayer)) {
    throw new HttpsError("failed-precondition", "Ten profil nie wraca do składu.");
  }
  const previousDiv = text(oldPlayer.div);
  if (!previousDiv || isDivisionZero(previousDiv) || previousDiv.toUpperCase().includes("POCZEKALNIA")) {
    throw new HttpsError("failed-precondition", "Slot musi być w Głównej Lidze.");
  }

  const fullName = personName(newPlayer, newPlayerId);
  const updates: Record<string, unknown> = {};
  const zero = asRecord(zeroSnap.val()) ?? {};
  for (const [matchId, value] of Object.entries(zero)) {
    const match = asRecord(value);
    if (!match) continue;
    if (text(match.p1Id) !== newPlayerId && text(match.p2Id) !== newPlayerId) continue;
    const status = statusOf(match);
    if (PROTOCOL_PENDING.has(status)) {
      throw new HttpsError(
        "failed-precondition",
        "Ten zawodnik ma protokół Dywizji 0 czekający na sędziego. Najpierw go zatwierdź albo odeślij.",
      );
    }
    if (OPEN_STATUSES.has(status)) {
      updates[`${DIVISION_ZERO_SCHEDULE}/${matchId}/status`] = "cancelled";
      const left = text(match.p1Id);
      const right = text(match.p2Id);
      if (left && right) updates[`${DIVISION_ZERO_PAIRS}/${divisionZeroPairKey(left, right)}`] = null;
    }
  }

  updates[`players/${oldPlayerId}/isDisqualified`] = true;
  updates[`players/${oldPlayerId}/div`] = null;
  updates[`players/${oldPlayerId}/rosterHold`] = {
    reason: "replaced",
    at: admin.database.ServerValue.TIMESTAMP,
    previousDiv,
    replacedById: newPlayerId,
    replacedByName: fullName,
  };
  updates[`players/${newPlayerId}/div`] = previousDiv;

  const schedule = asRecord(scheduleSnap.val()) ?? {};
  let replacedCount = 0;
  for (const [matchId, value] of Object.entries(schedule)) {
    const match = asRecord(value);
    if (!match) continue;
    if (text(match.p1Id) === oldPlayerId) {
      updates[`schedule/${matchId}/p1Id`] = newPlayerId;
      updates[`schedule/${matchId}/p1Name`] = fullName;
      replacedCount += 1;
    } else if (text(match.p2Id) === oldPlayerId) {
      updates[`schedule/${matchId}/p2Id`] = newPlayerId;
      updates[`schedule/${matchId}/p2Name`] = fullName;
      replacedCount += 1;
    }
  }

  await database.ref().update(updates);
  return {
    success: true,
    message: `Zmiennik wszedł do ${previousDiv}. Przejął ${replacedCount} meczów ligowych. Historia Dywizji 0 została na miejscu.`,
  };
});
