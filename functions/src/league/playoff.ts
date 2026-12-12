/**
 * Baraże ligowe. Półfinał i finał trzymamy po polsku.
 * Dwa rozegrane półfinały tego samego celu same układają finał.
 * Jeden mecz, który sam decyduje o awansie, zostaje w panelu admina.
 */

import type { Database } from "firebase-admin/database"

export const PLAYOFF_SEMIFINAL = "półfinał"
export const PLAYOFF_FINAL = "finał"

const SEMIFINALS = new Set([
  "semifinal",
  "semifinał",
  "polfinal",
  "polfinał",
  "półfinał",
  "półfinały",
  "polfinaly",
])

const FINALS = new Set(["final", "finał", "finaly", "finały"])

const DECIDED = new Set(["played", "approved", "finished"])

export type PlayoffStage = "semifinal" | "final"

export function playoffRoundKey(round: unknown): string {
  return String(round ?? "")
    .trim()
    .toLocaleLowerCase("pl")
    .replace(/[\s_-]+/g, "")
}

export function playoffStage(round: unknown): PlayoffStage | null {
  const key = playoffRoundKey(round)
  if (!key) return null
  if (SEMIFINALS.has(key)) return "semifinal"
  if (FINALS.has(key)) return "final"
  return null
}

export function playoffRoundTitle(round: unknown): string | null {
  const stage = playoffStage(round)
  if (stage === "semifinal") return "Półfinał"
  if (stage === "final") return "Finał"
  return null
}

export function isPlayoffRecord(match: { isPlayoff?: unknown; div?: unknown } | null | undefined): boolean {
  if (!match) return false
  if (match.isPlayoff === true) return true
  return typeof match.div === "string" && /BARAŻ|BARAZ/i.test(match.div)
}

interface Side {
  id: string
  name: string
}

interface FinalDraft {
  id: string
  div: string
  p1Id: string
  p1Name: string
  p2Id: string
  p2Name: string
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function sameBracket(target: string, row: Record<string, unknown>): boolean {
  if (!isPlayoffRecord(row)) return false
  return text(row.div).toUpperCase() === target
}

function playoffWinner(row: Record<string, unknown>): Side | null {
  if (row.isDoubleWO === true) return null
  const score1 = row.score1
  const score2 = row.score2
  if (typeof score1 !== "number" || typeof score2 !== "number" || score1 === score2) return null
  const status = text(row.status).toLowerCase()
  const official = DECIDED.has(status) || row.isPlayed === true || row.isWalkover === true
  if (!official) return null
  const home = score1 > score2
  const id = text(home ? row.p1Id : row.p2Id)
  if (!id) return null
  const name = text(home ? row.p1Name : row.p2Name)
  return { id, name: name || id }
}

function scheduleRows(schedule: unknown): Array<{ key: string; row: Record<string, unknown> }> {
  if (!schedule || typeof schedule !== "object") return []
  const entries = Array.isArray(schedule)
    ? schedule.map((value, index) => [String(index), value] as const)
    : Object.entries(schedule as Record<string, unknown>)
  return entries.flatMap(([key, value]) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return []
    return [{ key, row: value as Record<string, unknown> }]
  })
}

function playoffFinalId(div: string): string {
  const slug = div
    .toLowerCase()
    .replace(/ą/g, "a")
    .replace(/ć/g, "c")
    .replace(/ę/g, "e")
    .replace(/ł/g, "l")
    .replace(/ń/g, "n")
    .replace(/ó/g, "o")
    .replace(/ś/g, "s")
    .replace(/ź/g, "z")
    .replace(/ż/g, "z")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80)
  return `baraz-final-${slug || "mecz"}`
}

/**
 * Finał powstaje dopiero, gdy w tym celu są dokładnie dwa półfinały,
 * oba mają zwycięzcę i finału jeszcze nie ma.
 */
export function playoffFinalDraft(schedule: unknown, div: string): FinalDraft | null {
  const target = div.trim().toUpperCase()
  if (!target) return null
  const semis: Array<{ key: string; row: Record<string, unknown> }> = []
  let hasFinal = false
  for (const item of scheduleRows(schedule)) {
    if (!sameBracket(target, item.row)) continue
    const stage = playoffStage(item.row.round)
    if (stage === "final") hasFinal = true
    if (stage === "semifinal") semis.push(item)
  }
  if (hasFinal || semis.length !== 2) return null
  const winners = [...semis]
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((item) => playoffWinner(item.row))
  if (winners.some((winner) => winner == null)) return null
  const first = winners[0]
  const second = winners[1]
  if (!first || !second || first.id === second.id) return null
  return {
    id: playoffFinalId(div),
    div: div.trim(),
    p1Id: first.id,
    p1Name: first.name,
    p2Id: second.id,
    p2Name: second.name,
  }
}

/** Czyta terminarz po zapisie wyniku. Błąd finału nie cofa już zatwierdzonego meczu. */
export async function settlePlayoffBracket(
  database: Database,
  match: { div?: unknown; round?: unknown; isPlayoff?: unknown } | null,
): Promise<void> {
  try {
    if (!match || playoffStage(match.round) !== "semifinal" || !isPlayoffRecord(match)) return
    const div = text(match.div)
    if (!div) return
    const snap = await database.ref("schedule").once("value")
    const draft = playoffFinalDraft(snap.val(), div)
    if (!draft) return
    const result = await database.ref(`schedule/${draft.id}`).transaction((current: unknown) => {
      if (current != null) return undefined
      return {
        div: draft.div,
        round: PLAYOFF_FINAL,
        p1Id: draft.p1Id,
        p1Name: draft.p1Name,
        p2Id: draft.p2Id,
        p2Name: draft.p2Name,
        isPlayoff: true,
        status: "upcoming",
        timestamp: Date.now(),
      }
    })
    if (result.committed) {
      console.info(`[BARAŻ] Finał ${draft.id}: ${draft.p1Name} vs ${draft.p2Name}`)
    }
  } catch (error) {
    console.error("[BARAŻ] Nie utworzono finału.", error)
  }
}
