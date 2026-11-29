import { isDivisionZero } from '../../functions/src/league/divisionZero.ts'
import { collectOfficialLeagueMatches } from '../../functions/src/league/table.ts'
import {
  countsAsFastLeg,
  DPI_CHECKOUT_FLOOR,
  DPI_FAST_LEG_DARTS,
  StatsEngine,
  type Match,
  type MatchPlayerStats,
  type Player,
} from '../../functions/src/stats_engine/calculator.ts'

export { DPI_CHECKOUT_FLOOR, DPI_FAST_LEG_DARTS }

/** Wartość oficjalnej statystyki po zamknięciu kolejki. Ten sam silnik co tabela. */
export interface SeasonStatPoint {
  round: number
  dpi: number
  realAvg: number
  doublesPct: number
  /** Suma 180 z protokołów do tej kolejki włącznie. */
  max180: number
  /** Ile protokołów ma checkout od progu DPI wzwyż. */
  checkouts100: number
  /** Ile protokołów ma szybki leg w progu DPI. */
  fastLegs: number
}

export type SeasonStatKey = 'dpi' | 'realAvg' | 'doublesPct' | 'max180' | 'checkouts100' | 'fastLegs'

/** Jedno zdarzenie z protokołu: kolejka, rywal i zapisana wartość. */
export interface SeasonProtocolEvent {
  round: number
  opponent: string
  value: number
}

export interface PlayerSeasonStats {
  points: SeasonStatPoint[]
  maxes: SeasonProtocolEvent[]
  checkouts: SeasonProtocolEvent[]
  fastLegs: SeasonProtocolEvent[]
}

const FLAT_EPSILON = 0.005

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

function countedWhole(stats: MatchPlayerStats | undefined, key: 'max' | 'hf' | 'sl'): number {
  if (!stats) return 0
  const parsed = parseInt(String(stats[key] || 0), 10)
  return Number.isFinite(parsed) ? parsed : 0
}

function sideStats(match: Match, playerId: string): MatchPlayerStats | undefined {
  if (match.p1Id === playerId) return match.p1Stats
  if (match.p2Id === playerId) return match.p2Stats
  return undefined
}

function opponentName(match: Match, playerId: string): string {
  const name = match.p1Id === playerId ? match.p2Name : match.p1Name
  const trimmed = name?.trim()
  return trimmed ? trimmed : 'rywal'
}

/**
 * Narastający Power Ranking, średnia, dable %, licznik 180, checkouty 100+
 * i szybkie legi po każdej kolejce. Koszyk: oficjalne mecze tego zawodnika.
 * Dywizja 0 bierze swój terminarz. Próg szybkiego legu i checkoutu jest z silnika DPI.
 */
export function buildPlayerSeasonStats(
  player: Pick<Player, 'id' | 'firstName' | 'lastName' | 'div'>,
  schedule: unknown,
): PlayerSeasonStats {
  const scope = isDivisionZero(player.div) ? 'division0' : 'league'
  const mine = collectOfficialLeagueMatches(schedule, scope)
    .filter((match) => match.p1Id === player.id || match.p2Id === player.id)
    .sort((a, b) => (a.round ?? 0) - (b.round ?? 0) || (a.timestamp ?? 0) - (b.timestamp ?? 0))

  const byRound = new Map<number, Match[]>()
  for (const match of mine) {
    const round = match.round ?? 0
    const bucket = byRound.get(round)
    if (bucket) bucket.push(match)
    else byRound.set(round, [match])
  }

  const enginePlayer: Player = {
    id: player.id,
    firstName: player.firstName,
    lastName: player.lastName,
    div: player.div,
  }

  const prefix: Match[] = []
  const points: SeasonStatPoint[] = []
  const maxes: SeasonProtocolEvent[] = []
  const checkouts: SeasonProtocolEvent[] = []
  const fastLegs: SeasonProtocolEvent[] = []
  let max180 = 0
  let checkouts100 = 0
  let fastLegCount = 0

  for (const round of [...byRound.keys()].sort((a, b) => a - b)) {
    const bucket = byRound.get(round) ?? []
    for (const match of bucket) {
      const stats = sideStats(match, player.id)
      const max = countedWhole(stats, 'max')
      if (max > 0) {
        max180 += max
        maxes.push({ round, opponent: opponentName(match, player.id), value: max })
      }

      const checkout = countedWhole(stats, 'hf')
      if (checkout >= DPI_CHECKOUT_FLOOR) {
        checkouts100 += 1
        checkouts.push({ round, opponent: opponentName(match, player.id), value: checkout })
      }

      const darts = countedWhole(stats, 'sl')
      if (countsAsFastLeg(darts)) {
        fastLegCount += 1
        fastLegs.push({ round, opponent: opponentName(match, player.id), value: darts })
      }
    }

    prefix.push(...bucket)
    const stats = StatsEngine.calculateAllStats([enginePlayer], prefix, scope)[player.id]
    if (!stats) continue
    points.push({
      round,
      dpi: round2(stats.dpi),
      realAvg: round2(stats.realAvg),
      doublesPct: round2(stats.doublesPct),
      max180,
      checkouts100,
      fastLegs: fastLegCount,
    })
  }

  return { points, maxes, checkouts, fastLegs }
}

/** Narastający szereg po kolejkach. Listy zdarzeń zwraca buildPlayerSeasonStats. */
export function buildSeasonStatSeries(
  player: Pick<Player, 'id' | 'firstName' | 'lastName' | 'div'>,
  schedule: unknown,
): SeasonStatPoint[] {
  return buildPlayerSeasonStats(player, schedule).points
}

export function lastStatDelta(
  points: readonly SeasonStatPoint[],
  key: SeasonStatKey,
): { diff: number; previousRound: number } | null {
  if (points.length < 2) return null
  const last = points[points.length - 1]
  const prev = points[points.length - 2]
  if (!last || !prev) return null
  return { diff: last[key] - prev[key], previousRound: prev.round }
}

export function trendOf(diff: number): 'up' | 'down' | 'flat' {
  if (Math.abs(diff) < FLAT_EPSILON) return 'flat'
  return diff > 0 ? 'up' : 'down'
}
