/**
 * Układ losowania i przydział na kolejny sezon.
 * Czyste funkcje: callable i archiwizacja korzystają z tego samego kształtu.
 */
import { isDivisionZero } from "./divisionZero.js";
import { isBarrageMatch } from "./table.js";

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const MAX_GROUPS = 26;
const MAX_PLAYERS = 400;
const MAX_POTS = 40;

export interface StoredDrawGroup {
  slotId: string;
  playerIds: string[];
}

export interface NormalizedSeasonDraw {
  level: string;
  groupCount: number;
  groups: Array<StoredDrawGroup & { letter: string }>;
}

export interface NormalizedDrawDraft {
  mode: "pots" | "open";
  groupCount: number;
  pots: string[][];
  pool: string[];
  updatedAt: number;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export function stringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .filter((item): item is string => typeof item === "string" && item.trim() !== "")
      .map((item) => item.trim());
  }
  const record = asRecord(value);
  if (!record) return [];
  return Object.keys(record)
    .sort((left, right) => Number(left) - Number(right) || left.localeCompare(right))
    .map((key) => record[key])
    .filter((item): item is string => typeof item === "string" && item.trim() !== "")
    .map((item) => item.trim());
}

function clampGroups(value: number): number {
  if (!Number.isFinite(value)) return 2;
  return Math.min(MAX_GROUPS, Math.max(1, Math.floor(value)));
}

export function levelKey(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const level = value.trim();
  if (!/^[0-9A-Za-z]{1,8}$/.test(level)) return null;
  if (isDivisionZero(`DYWIZJA ${level}`)) return null;
  return level;
}

export function playerKey(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const id = value.trim();
  if (!id || id.length > 128 || /[.#$[\]/]/.test(id)) return null;
  return id;
}

export function divisionSlotId(level: string, groupIndex: number, groupCount: number): string {
  if (groupCount <= 1) return `DYWIZJA ${level}`;
  return `DYWIZJA ${level} GRUPA ${LETTERS[groupIndex] ?? "?"}`;
}

function canonicalDiv(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.trim().toUpperCase().replace(/\s+/g, " ");
}

/** W schedule został mecz ligowy, więc bieżąca dywizja jeszcze obowiązuje. */
export function scheduleHasLeagueMatches(value: unknown): boolean {
  const record = asRecord(value);
  if (!record) return false;
  return Object.values(record).some((match) => match != null && !isBarrageMatch(match));
}

export function normalizeDrawDraft(input: unknown): { ok: true; level: string; draft: NormalizedDrawDraft } | { ok: false; message: string } {
  const record = asRecord(input);
  if (!record) return { ok: false, message: "Brak układu losowania." };
  const level = levelKey(record.level);
  if (!level) return { ok: false, message: "Nieprawidłowy poziom dywizji." };
  if (record.mode !== "pots" && record.mode !== "open") {
    return { ok: false, message: "Tryb losowania musi być koszykami albo jedną pulą." };
  }
  const groupCount = clampGroups(Number(record.groupCount));
  const updatedAt = typeof record.updatedAt === "number" ? record.updatedAt : Number.NaN;
  if (!Number.isFinite(updatedAt) || updatedAt <= 0) {
    return { ok: false, message: "Brak znacznika czasu układu." };
  }

  const seen = new Set<string>();
  const take = (value: unknown): { ok: true; ids: string[] } | { ok: false; message: string } => {
    const ids: string[] = [];
    for (const item of stringList(value)) {
      const id = playerKey(item);
      if (!id) return { ok: false, message: "Nieprawidłowy identyfikator zawodnika." };
      if (seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
    }
    return { ok: true, ids };
  };

  const rawPots = Array.isArray(record.pots)
    ? record.pots
    : Object.values(asRecord(record.pots) ?? {});
  if (rawPots.length > MAX_POTS) return { ok: false, message: "Za dużo koszyków." };
  const pots: string[][] = [];
  for (const pot of rawPots) {
    const parsed = take(pot);
    if (!parsed.ok) return parsed;
    pots.push(parsed.ids);
  }
  const pool = take(record.pool);
  if (!pool.ok) return pool;
  if (seen.size > MAX_PLAYERS) return { ok: false, message: "Za dużo zawodników w układzie." };

  return {
    ok: true,
    level,
    draft: {
      mode: record.mode,
      groupCount,
      pots,
      pool: pool.ids,
      updatedAt,
    },
  };
}

export function normalizeSeasonDraw(input: unknown): { ok: true; draw: NormalizedSeasonDraw } | { ok: false; message: string } {
  const record = asRecord(input);
  if (!record) return { ok: false, message: "Brak wylosowanych grup." };
  const level = levelKey(record.level);
  if (!level) return { ok: false, message: "Nieprawidłowy poziom dywizji." };
  const requested = Number(record.groupCount);
  if (!Number.isInteger(requested) || requested < 1 || requested > MAX_GROUPS) {
    return { ok: false, message: "Nieprawidłowa liczba grup." };
  }
  if (!Array.isArray(record.groups) || record.groups.length !== requested) {
    return { ok: false, message: "Liczba grup nie zgadza się ze składem." };
  }

  const seen = new Set<string>();
  const groups: NormalizedSeasonDraw["groups"] = [];
  for (let index = 0; index < record.groups.length; index += 1) {
    const row = asRecord(record.groups[index]);
    const letter = LETTERS[index] ?? "";
    if (!row || row.letter !== letter) {
      return { ok: false, message: "Kolejność grup musi iść od A." };
    }
    const playerIds: string[] = [];
    for (const item of stringList(row.playerIds)) {
      const id = playerKey(item);
      if (!id) return { ok: false, message: "Nieprawidłowy identyfikator zawodnika." };
      if (seen.has(id)) return { ok: false, message: "Ten sam zawodnik jest w dwóch grupach." };
      seen.add(id);
      playerIds.push(id);
    }
    groups.push({
      letter,
      slotId: divisionSlotId(level, index, requested),
      playerIds,
    });
  }
  if (seen.size === 0) return { ok: false, message: "Brak zawodników do zapisania." };
  if (seen.size > MAX_PLAYERS) return { ok: false, message: "Za dużo zawodników w losowaniu." };

  return { ok: true, draw: { level, groupCount: requested, groups } };
}

/** Slot wylosowany na kolejny sezon. Pierwsza dywizja wygrywa, gdyby ktoś siedział w dwóch. */
export function nextSeasonDivByPlayer(value: unknown): Map<string, string> {
  const assigned = new Map<string, string>();
  const levels = asRecord(value) ?? {};
  const keys = Object.keys(levels).sort((left, right) => Number(left) - Number(right) || left.localeCompare(right));
  for (const key of keys) {
    const groups = asRecord(asRecord(levels[key])?.groups) ?? {};
    for (const group of Object.values(groups)) {
      const row = asRecord(group);
      const slot = canonicalDiv(row?.slotId);
      if (!slot || slot.includes("POCZEKALNIA") || isDivisionZero(slot)) continue;
      for (const id of stringList(row?.playerIds)) {
        if (!playerKey(id) || assigned.has(id)) continue;
        assigned.set(id, slot);
      }
    }
  }
  return assigned;
}

export function previousSlots(value: unknown): Map<string, string> {
  const slots = new Map<string, string>();
  const groups = asRecord(asRecord(value)?.groups) ?? {};
  for (const group of Object.values(groups)) {
    const row = asRecord(group);
    const slot = canonicalDiv(row?.slotId);
    if (!slot) continue;
    for (const id of stringList(row?.playerIds)) {
      if (playerKey(id)) slots.set(id, slot);
    }
  }
  return slots;
}

/** Zdejmuje zawodników przeniesionych do innej dywizji z pozostałych zapisów. */
export function stripPlayersFromOtherLevels(
  value: unknown,
  banned: ReadonlySet<string>,
  skipLevel: string,
): Record<string, unknown> {
  const updates: Record<string, unknown> = {};
  const levels = asRecord(value) ?? {};
  for (const [level, raw] of Object.entries(levels)) {
    if (level === skipLevel) continue;
    const row = asRecord(raw);
    if (!row) continue;
    const groups = asRecord(row.groups) ?? {};
    let changed = false;
    let remaining = 0;
    const nextGroups: Record<string, StoredDrawGroup> = {};
    for (const [letter, group] of Object.entries(groups)) {
      const item = asRecord(group);
      const slotId = typeof item?.slotId === "string" ? item.slotId : "";
      const playerIds = stringList(item?.playerIds).filter((id) => {
        if (banned.has(id)) {
          changed = true;
          return false;
        }
        return true;
      });
      remaining += playerIds.length;
      nextGroups[letter] = { slotId, playerIds };
    }
    if (!changed) continue;
    updates[`settings/nextSeasonDraw/${level}`] = remaining === 0
      ? null
      : {
          groupCount: row.groupCount ?? Object.keys(nextGroups).length,
          savedAt: row.savedAt ?? Date.now(),
          groups: nextGroups,
        };
  }
  return updates;
}

export function sameDivision(current: unknown, slot: string): boolean {
  return canonicalDiv(current) === canonicalDiv(slot);
}

export function isErasedPlayer(value: unknown): boolean {
  const record = asRecord(value);
  if (!record) return false;
  if (record.erased === true) return true;
  return asRecord(record.rosterHold)?.erased === true;
}

export function readPlayerDiv(value: unknown): unknown {
  return asRecord(value)?.div;
}
