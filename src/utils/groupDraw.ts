/**
 * Losowanie grup dywizji.
 * Koszyki: po jednym zawodniku z koszyka do kolejnych grup (A, B, C…),
 * więc jedna grupa nie dostaje dwóch osób z tego samego koszyka.
 * Pula otwarta: los do grupy, która ma aktualnie najmniej osób.
 */
import { compareAssignmentAverage } from '@/utils/massAssign'
import { asRecord } from '@/utils/rtdb'

export const MAX_GROUPS = 26
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

export interface DrawEntrant {
  id: string
  name: string
  average: number | null
  averageLabel: string
  divisionLabel: string
}

export interface DrawGroup {
  letter: string
  label: string
  players: DrawEntrant[]
}

export interface StagedGroupPlayer {
  id: string
  name: string
  average: number | null
}

export interface StagedGroup {
  letter: string
  label: string
  slotId: string
  players: StagedGroupPlayer[]
}

/** Składy wpisane w formularz struktury. Zapis do bazy jest osobnym krokiem. */
export interface StagedDraw {
  level: string
  groupCount: number
  groups: StagedGroup[]
}

export interface PotPick {
  kind: 'pot'
  player: DrawEntrant
  potIndex: number
  groupIndex: number
}

export interface OpenPick {
  kind: 'open'
  player: DrawEntrant
  groupIndex: number
}

export function clampGroups(value: number): number {
  if (!Number.isFinite(value)) return 2
  return Math.min(MAX_GROUPS, Math.max(1, Math.floor(value)))
}

export function groupLetter(index: number): string {
  return LETTERS[index] ?? '?'
}

export function groupLabel(index: number): string {
  return `Grupa ${groupLetter(index)}`
}

/** Identyfikator z `players/{id}/div`, taki sam jak w masowym przydziale. */
export function divisionSlotId(level: string, groupIndex: number, groupCount: number): string {
  const clean = level.trim()
  if (groupCount <= 1) return `DYWIZJA ${clean}`
  return `DYWIZJA ${clean} GRUPA ${groupLetter(groupIndex)}`
}

export function formatDrawAverage(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—'
  return value.toFixed(2)
}

export function compareDrawStrength(a: DrawEntrant, b: DrawEntrant): number {
  return compareAssignmentAverage(a.average, b.average, 'desc')
    || a.name.localeCompare(b.name, 'pl')
}

export function compareDrawNames(a: DrawEntrant, b: DrawEntrant): number {
  return a.name.localeCompare(b.name, 'pl')
}

export function potCountFor(playerCount: number, groupCount: number): number {
  if (playerCount <= 0) return 1
  return Math.max(1, Math.ceil(playerCount / clampGroups(groupCount)))
}

/** Liczba koszyków = liczba miejsc w grupie. Najwyższe średnie trafiają do koszyka 1. */
export function seedPots(players: DrawEntrant[], groupCount: number): DrawEntrant[][] {
  const groups = clampGroups(groupCount)
  const sorted = [...players].sort(compareDrawStrength)
  const pots = Array.from({ length: potCountFor(sorted.length, groups) }, () => [] as DrawEntrant[])
  sorted.forEach((player, index) => {
    const potIndex = Math.min(pots.length - 1, Math.floor(index / groups))
    pots[potIndex]?.push(player)
  })
  return pots
}

export function emptyGroups(groupCount: number): DrawGroup[] {
  const groups = clampGroups(groupCount)
  return Array.from({ length: groups }, (_, index) => ({
    letter: groupLetter(index),
    label: groupLabel(index),
    players: [],
  }))
}

/** Indeks koszyka, który nie mieści się w liczbie grup. */
export function potTooFull(pots: DrawEntrant[][], groupCount: number): number | null {
  const groups = clampGroups(groupCount)
  const index = pots.findIndex((pot) => pot.length > groups)
  return index >= 0 ? index : null
}

export function moveToPot(pots: DrawEntrant[][], playerId: string, target: number): DrawEntrant[][] {
  const player = pots.flat().find((item) => item.id === playerId)
  if (!player) return pots
  const next = pots.map((pot) => pot.filter((item) => item.id !== playerId))
  if (next.length === 0) next.push([])
  const index = Math.min(next.length - 1, Math.max(0, target))
  const destination = next[index] ?? []
  next[index] = [...destination, player]
  return next
}

export function cyclePot(pots: DrawEntrant[][], playerId: string): DrawEntrant[][] {
  const from = pots.findIndex((pot) => pot.some((player) => player.id === playerId))
  if (from < 0 || pots.length < 2) return pots
  return moveToPot(pots, playerId, (from + 1) % pots.length)
}

export function removeFromPots(pots: DrawEntrant[][], playerId: string): DrawEntrant[][] {
  const next = pots.map((pot) => pot.filter((player) => player.id !== playerId))
  while (next.length > 1 && next[next.length - 1]?.length === 0) next.pop()
  if (next.length === 0) next.push([])
  return next
}

/** Nowy zawodnik ląduje w ostatnim koszyku, żeby nie wskoczył między rozstawionych. */
export function addToPots(pots: DrawEntrant[][], player: DrawEntrant, groupCount: number): DrawEntrant[][] {
  const groups = clampGroups(groupCount)
  const next = pots.map((pot) => [...pot])
  if (next.length === 0) next.push([])
  const last = next.length - 1
  const tail = next[last] ?? []
  if (tail.length < groups) next[last] = [...tail, player]
  else next.push([player])
  return next
}

export function peekPotDraw(
  pots: DrawEntrant[][],
  groupCount: number,
  drawnFromPot: number[],
): PotPick | null {
  for (let potIndex = 0; potIndex < pots.length; potIndex += 1) {
    const pot = pots[potIndex]
    if (!pot || pot.length === 0) continue
    const groupIndex = drawnFromPot[potIndex] ?? 0
    if (groupIndex >= groupCount) continue
    const player = pot[Math.floor(Math.random() * pot.length)]
    if (!player) return null
    return { kind: 'pot', player, potIndex, groupIndex }
  }
  return null
}

export function peekOpenDraw(pool: DrawEntrant[], groups: DrawGroup[]): OpenPick | null {
  if (pool.length === 0 || groups.length === 0) return null
  const player = pool[Math.floor(Math.random() * pool.length)]
  if (!player) return null
  let shortest = Infinity
  for (const group of groups) shortest = Math.min(shortest, group.players.length)
  const candidates: number[] = []
  groups.forEach((group, index) => {
    if (group.players.length === shortest) candidates.push(index)
  })
  const groupIndex = candidates[Math.floor(Math.random() * candidates.length)] ?? 0
  return { kind: 'open', player, groupIndex }
}

/** Ramki skanera kończą się na wylosowanym kafelku. */
export function scanFrames(length: number, winnerIndex: number): number[] {
  if (length <= 0) return []
  const safeWinner = ((winnerIndex % length) + length) % length
  if (length === 1) return [0]
  const loops = length <= 3 ? 3 : 2
  const steps = length * loops + safeWinner + 1
  const frames: number[] = []
  for (let step = 0; step < steps; step += 1) frames.push(step % length)
  return frames
}

/** Coraz dłuższe odstępy. Suma mieści się w czasie jednego kroku auto-losowania. */
export function frameDelays(frameCount: number): number[] {
  if (frameCount <= 1) return [160]
  const raw = Array.from({ length: frameCount }, (_, step) => {
    const t = step / (frameCount - 1)
    return 28 + (t * t * t) * 190
  })
  const sum = raw.reduce((total, delay) => total + delay, 0)
  const cap = 860
  const scale = sum > cap ? cap / sum : 1
  return raw.map((delay) => Math.max(16, Math.round(delay * scale)))
}

export function discordPost(level: string, groups: DrawGroup[]): string {
  const lines = [
    '🏆 Amatorska Liga e-Darta',
    `Losowanie grup — Dywizja ${level.trim()}`,
    '',
  ]
  for (const group of groups) {
    lines.push(group.label.toUpperCase())
    if (group.players.length === 0) {
      lines.push('• brak zawodników')
    } else {
      group.players.forEach((player, index) => {
        const avg = player.average === null ? '' : ` — śr. ${player.average.toFixed(2)}`
        lines.push(`${index + 1}. ${player.name}${avg}`)
      })
    }
    lines.push('')
  }
  return lines.join('\n').trim()
}

export type GroupDrawMode = 'pots' | 'open'

/** Układ koszyków zapisany do startu losowania. Identyfikatory, bez średnich. */
export interface GroupDrawDraft {
  mode: GroupDrawMode
  groupCount: number
  pots: string[][]
  pool: string[]
}

export interface NextSeasonDrawRow {
  level: string
  groupCount: number
  playerCount: number
}

function stringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .filter((item): item is string => typeof item === 'string' && item.trim() !== '')
      .map((item) => item.trim())
  }
  const record = asRecord(value)
  if (!record) return []
  return Object.keys(record)
    .sort((left, right) => Number(left) - Number(right) || left.localeCompare(right))
    .map((key) => record[key])
    .filter((item): item is string => typeof item === 'string' && item.trim() !== '')
    .map((item) => item.trim())
}

function potMatrix(value: unknown): string[][] {
  if (Array.isArray(value)) return value.map((row) => stringList(row))
  const record = asRecord(value)
  if (!record) return []
  return Object.keys(record)
    .sort((left, right) => Number(left) - Number(right) || left.localeCompare(right))
    .map((key) => stringList(record[key]))
}

export function parseGroupDrawDraft(value: unknown): GroupDrawDraft | null {
  const record = asRecord(value)
  if (!record) return null
  const mode = record.mode === 'open' || record.mode === 'pots' ? record.mode : null
  if (!mode) return null
  const groupCount = clampGroups(Number(record.groupCount))
  return {
    mode,
    groupCount,
    pots: potMatrix(record.pots),
    pool: stringList(record.pool),
  }
}

export function groupDrawDraftKey(draft: GroupDrawDraft): string {
  return JSON.stringify([draft.mode, draft.groupCount, draft.pots, draft.pool])
}

/** Składa koszyki z identyfikatorów. Nieznani zawodnicy odpadają. */
export function layoutFromDraft(
  draft: GroupDrawDraft,
  catalog: ReadonlyMap<string, DrawEntrant>,
): { mode: GroupDrawMode; groupCount: number; pots: DrawEntrant[][]; pool: DrawEntrant[] } {
  const take = (id: string) => {
    const player = catalog.get(id)
    return player ? { ...player } : null
  }
  const pots = draft.pots.map((pot) => pot.map(take).filter((player): player is DrawEntrant => player !== null))
  if (draft.mode === 'pots' && pots.length === 0) pots.push([])
  const pool = draft.pool.map(take).filter((player): player is DrawEntrant => player !== null)
  return {
    mode: draft.mode,
    groupCount: clampGroups(draft.groupCount),
    pots,
    pool,
  }
}

/** Baner „przydział na kolejny sezon” z węzła `settings/nextSeasonDraw`. */
export function summarizeNextSeasonDraws(value: unknown): NextSeasonDrawRow[] {
  const levels = asRecord(value) ?? {}
  const rows: NextSeasonDrawRow[] = []
  for (const [level, raw] of Object.entries(levels)) {
    const record = asRecord(raw)
    if (!record) continue
    const groups = asRecord(record.groups) ?? {}
    const ids = new Set<string>()
    for (const group of Object.values(groups)) {
      for (const id of stringList(asRecord(group)?.playerIds)) ids.add(id)
    }
    if (ids.size === 0) continue
    rows.push({
      level,
      groupCount: clampGroups(Number(record.groupCount)),
      playerCount: ids.size,
    })
  }
  return rows.sort((left, right) => Number(left.level) - Number(right.level) || left.level.localeCompare(right.level, 'pl'))
}

export function buildStagedDraw(level: string, groups: DrawGroup[]): StagedDraw {
  return {
    level: level.trim(),
    groupCount: groups.length,
    groups: groups.map((group, index) => ({
      letter: group.letter,
      label: group.label,
      slotId: divisionSlotId(level, index, groups.length),
      players: group.players.map((player) => ({
        id: player.id,
        name: player.name,
        average: player.average,
      })),
    })),
  }
}
