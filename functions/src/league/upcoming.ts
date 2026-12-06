/**
 * Mecze na stronę główną: umówione spotkania oraz wyniki zamknięte przez admina.
 * Ta sama funkcja zasila Cloud Function i widok, żeby lista nie wracała do mocka.
 */

import { isDivisionZero } from "./divisionZero.js";
import { isSingleWalkover, listedScore } from "./walkover.js";

export interface ListedMatch {
  id: string
  div?: string
  group?: string
  round: string | number
  p1Name: string
  p2Name: string
  p1Id?: string
  p2Id?: string
  score1?: number
  score2?: number
  isDoubleWO?: boolean
  isWalkover?: boolean
  walkoverPlayerId?: string
  isPlayoff?: boolean
  badgeState: 'finished' | 'scheduled' | 'exception' | 'in_negotiation' | 'upcoming'
  hasScore: boolean
  displayDate?: string | null
  displayTime?: string | null
  status?: string
  /** Moment zatwierdzenia protokołu przez admina (`timestamp` przy statusie played/approved). */
  acceptedAt?: number
  proposedDate?: string
  proposedTime?: string
  proposedTimestamp?: number
  p1Stats?: Record<string, unknown>
  p2Stats?: Record<string, unknown>
  proofUrl1?: string
  proofUrl2?: string
  screenshotUrl?: string
  screen1?: string
  screen2?: string
}

interface RawFixture {
  div?: string
  group?: string
  round?: string | number
  p1Id?: string
  p2Id?: string
  p1Name?: string
  p2Name?: string
  score1?: number | null
  score2?: number | null
  isDoubleWO?: boolean
  isWalkover?: boolean
  walkoverPlayerId?: string
  bestOf?: unknown
  isPlayoff?: boolean
  isKnockout?: boolean
  status?: string
  timestamp?: number | null
  verifiedAt?: number | null
  proposedDate?: string | null
  proposedTime?: string | null
  date?: string | null
  time?: string | null
  proposedTimestamp?: number | null
  p1Stats?: Record<string, unknown>
  p2Stats?: Record<string, unknown>
  proofUrl1?: string
  proofUrl2?: string
  screenshotUrl?: string
  screen1?: string
  screen2?: string
}

function asRecord(value: unknown): Record<string, RawFixture> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return value as Record<string, RawFixture>
}

function polishDate(value: string): string {
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim())
  if (!iso) return value.trim()
  return `${iso[3]}.${iso[2]}.${iso[1]}`
}

const OFFICIAL_RESULT_STATUSES = new Set(['played', 'approved'])

function positiveStamp(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined
}

/**
 * Czas zamknięcia protokołu. Zwykły wynik bierze `timestamp` przy statusie played/approved.
 * Walkover jednego gracza, zapisany zanim doszedł wynik, bierze `verifiedAt`.
 */
function acceptanceStamp(match: RawFixture): number | undefined {
  const status = (match.status ?? '').trim().toLowerCase()
  const closedAt = positiveStamp(match.timestamp)
  if (OFFICIAL_RESULT_STATUSES.has(status) && closedAt !== undefined) return closedAt
  // Samą flagę walkowera zapisuje się na meczu ze starym `timestamp` z generatora.
  // Do kolejności ostatnich wyników liczy się moment przyznania.
  if (!isSingleWalkover(match)) return undefined
  return positiveStamp(match.verifiedAt)
}

function agreedStamp(match: RawFixture): number | undefined {
  if (typeof match.proposedTimestamp === 'number' && match.proposedTimestamp > 0) {
    return match.proposedTimestamp
  }
  const date = (match.proposedDate || match.date || '').trim()
  if (!/^\d{4}-\d{2}-\d{2}/.test(date)) return undefined
  const time = (match.proposedTime || match.time || '00:00').trim()
  const clock = /^\d{2}:\d{2}$/.test(time) ? time : '00:00'
  const parsed = Date.parse(`${date.slice(0, 10)}T${clock}:00`)
  return Number.isNaN(parsed) ? undefined : parsed
}

/** Litera grupy pucharu. „Finał” i „Runda 1” to faza KO, nie grupa. */
function isCupGroupCode(value: string): boolean {
  return /^[A-Z]$/i.test(value.replace(/^grupa\s+/i, ''))
}

function cupRoundLabel(id: string, match: RawFixture, group: string): string | number {
  const stage = group.replace(/^grupa\s+/i, '')
  const knockout = match.isKnockout === true
    || id.startsWith('CUP-KO-')
    || (stage !== '' && !isCupGroupCode(stage))
  if (knockout) return stage || (match.round ?? '')
  if (stage) return `Grupa ${stage}`
  return match.round ?? ''
}

function summerRoundLabel(match: RawFixture): string {
  const group = typeof match.group === 'string' ? match.group.trim() : ''
  const parts = [
    group ? `Grupa ${group}` : '',
    match.round != null && match.round !== '' ? `Kolejka ${match.round}` : '',
  ]
  return parts.filter(Boolean).join(' · ')
}

function toListed(id: string, match: RawFixture, source: 'league' | 'cup' | 'summer'): ListedMatch | null {
  if (!match || !match.p1Id || !match.p2Id || !match.p1Name || !match.p2Name) return null
  if (match.p1Id === match.p2Id) return null

  const scores = listedScore(match, source === 'cup' ? 'cup' : 'league')
  const singleWalkover = isSingleWalkover(match)
  const scored = scores !== null && (
    (typeof match.score1 === 'number' && typeof match.score2 === 'number') || singleWalkover
  )
  let badgeState: ListedMatch['badgeState'] = 'upcoming'
  if (scored) badgeState = 'finished'
  else if (match.status === 'accepted') badgeState = 'scheduled'
  else if (match.status === 'pending_exception') badgeState = 'exception'
  else if (match.status === 'proposed') badgeState = 'in_negotiation'

  const dateRaw = (match.proposedDate || match.date || '').trim()
  const timeRaw = (match.proposedTime || match.time || '').trim()
  const group = typeof match.group === 'string' ? match.group.trim() : ''
  const stamp = agreedStamp(match)

  return {
    id,
    div: source === 'cup' ? 'Puchar Ligi' : source === 'summer' ? 'Liga Lato' : (match.div || 'Liga'),
    group: group || undefined,
    round: source === 'summer'
      ? summerRoundLabel(match)
      : source === 'cup'
        ? cupRoundLabel(id, match, group)
        : (match.round ?? ''),
    p1Name: match.p1Name,
    p2Name: match.p2Name,
    p1Id: match.p1Id,
    p2Id: match.p2Id,
    score1: scored && scores ? scores.score1 : undefined,
    score2: scored && scores ? scores.score2 : undefined,
    isDoubleWO: match.isDoubleWO === true,
    isWalkover: singleWalkover,
    walkoverPlayerId: singleWalkover ? match.walkoverPlayerId : undefined,
    isPlayoff: source === 'cup' || match.isPlayoff === true,
    badgeState,
    hasScore: scored,
    displayDate: dateRaw ? polishDate(dateRaw) : null,
    displayTime: timeRaw && timeRaw !== '--:--' ? timeRaw : null,
    status: match.status,
    acceptedAt: acceptanceStamp(match),
    proposedDate: match.proposedDate || undefined,
    proposedTime: match.proposedTime || undefined,
    proposedTimestamp: stamp,
    p1Stats: match.p1Stats,
    p2Stats: match.p2Stats,
    proofUrl1: match.proofUrl1,
    proofUrl2: match.proofUrl2,
    screenshotUrl: match.screenshotUrl,
    screen1: match.screen1,
    screen2: match.screen2,
  }
}

function rowsOf(value: unknown, source: 'league' | 'cup' | 'summer'): ListedMatch[] {
  return Object.entries(asRecord(value))
    .filter(([, match]) => source !== 'league' || !isDivisionZero(match.div))
    .map(([id, match]) => toListed(id, match, source))
    .filter((match): match is ListedMatch => match !== null)
}

/** Umówione mecze bez wyniku. Przyszłe od najbliższego, potem zaległe od najświeższej daty. */
export function pickUpcoming(matches: readonly ListedMatch[], now = Date.now(), limit = 5): ListedMatch[] {
  const open = matches.filter((match) =>
    !match.hasScore &&
    !match.isDoubleWO &&
    !match.isWalkover &&
    typeof match.proposedTimestamp === 'number'
  )
  const future = open
    .filter((match) => match.proposedTimestamp! >= now)
    .sort((a, b) => a.proposedTimestamp! - b.proposedTimestamp!)
  const overdue = open
    .filter((match) => match.proposedTimestamp! < now)
    .sort((a, b) => b.proposedTimestamp! - a.proposedTimestamp!)
  return [...future, ...overdue].slice(0, limit)
}

/**
 * Wyniki zamknięte przez admina, od najświeższej akceptacji protokołu.
 * Obustronny walkower nie ma protokołu, więc nie wchodzi do tej listy.
 */
export function pickRecentResults(matches: readonly ListedMatch[], limit = 5): ListedMatch[] {
  return matches
    .filter((match) => match.hasScore && !match.isDoubleWO && typeof match.acceptedAt === 'number')
    .sort((a, b) => b.acceptedAt! - a.acceptedAt! || String(b.id).localeCompare(String(a.id)))
    .slice(0, limit)
}

export function buildHomeMatchLists(
  schedule: unknown,
  cupSchedule: unknown,
  now = Date.now(),
  recentLimit = 5,
  summerSchedule: unknown = null,
  upcomingLimit = 5,
) {
  const league = rowsOf(schedule, 'league')
  const cup = rowsOf(cupSchedule, 'cup')
  const summer = rowsOf(summerSchedule, 'summer')
  const all = [...league, ...cup, ...summer]
  return {
    league,
    cup,
    upcoming: pickUpcoming(all, now, upcomingLimit),
    recent: pickRecentResults(all, recentLimit),
  }
}
