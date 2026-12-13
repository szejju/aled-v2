// ============================================================================
// admin/auth.ts
// Wspólna brama administratora.
// Zalogowany użytkownik musi mieć claim `admin === true`
// albo e-mail na liście `settings/adminEmails` w bazie operacyjnej.
// Firebase Admin i RTDB ładują się dopiero przy wywołaniu, nie przy imporcie.
// ============================================================================

import { HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import { adminAuth, db } from "../database/connection.js";

export type AdminToken = { admin?: unknown; email?: unknown };

/** Baza operacyjna. Połączenie powstaje przy pierwszym wywołaniu. */
export const getDb = () => db();

function normalizeEmail(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function emailsFromSettings(raw: unknown): string[] {
  const entries = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object"
      ? Object.values(raw as Record<string, unknown>)
      : [];
  return entries.map(normalizeEmail).filter((email) => email.length > 0);
}

/** Claim `admin` albo e-mail z tokena / Auth na liście `settings/adminEmails`. */
export async function callerIsAdmin(uid: string, token?: AdminToken): Promise<boolean> {
  if (token?.admin === true) return true;

  let email = normalizeEmail(token?.email);
  if (!email) {
    const userRecord = await adminAuth().getUser(uid);
    email = normalizeEmail(userRecord.email);
  }
  if (!email) return false;

  const snap = await db().ref("settings/adminEmails").once("value");
  return emailsFromSettings(snap.val()).includes(email);
}

export async function verifyAdmin(uid: string, token?: AdminToken): Promise<boolean> {
  if (!uid) return false;
  return callerIsAdmin(uid, token);
}

/**
 * Brama funkcji administracyjnej.
 * Brak `request.auth` → `unauthenticated`.
 * Brak claimu i brak maila na liście → `permission-denied`.
 * Zwraca uid wywołującego.
 */
export async function assertAdmin(
  request: CallableRequest,
  denied = "Brak uprawnień admina.",
): Promise<string> {
  const uid = request.auth?.uid;
  if (!uid) {
    throw new HttpsError("unauthenticated", "Brak autoryzacji.");
  }
  const token = request.auth?.token as AdminToken | undefined;
  if (await callerIsAdmin(uid, token)) return uid;
  throw new HttpsError("permission-denied", denied);
}
