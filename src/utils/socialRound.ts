/**
 * Wybór materiałów na social z jednej kolejki.
 * Podsumowanie bierze tylko zatwierdzone mecze ligowe (jak StatsEngine): bez walkowerów i Dywizji 0.
 * Zapowiedź bierze te same mecze, zanim mają wynik.
 * Wynik meczu to suma punktów za finisz, short leg, 180, średnią, przebieg i upset.
 * Osiągnięcia to te same fakty, ale osobno — karta gracza, nie karta wyniku.
 */
import { isAwardedWalkover } from '@/utils/matchFlags'
import { extractDivisionNumber, formatDivisionName, isDivisionZero } from '@/utils/divisions'
import { asRecord, flag, optNum, optStr } from '@/utils/rtdb'

export type StoryLead = 'primary' | 'secondary' | 'even'

export interface StoryCard {
  id: string
  kind: 'match' | 'feat'
  kicker: string
  eyebrow: string
  headline: string
  primary: string
  secondary: string
  /** Jednostka pod wielką liczbą osiągnięcia, np. „lotek”. */
  unit: string
  score1: number
  score2: number
  /** Linia kontekstu na karcie osiągnięcia. */
  context: string
  chips: string[]
  lead: StoryLead
  /** Średnia z tego meczu, już sformatowana. Pusta, gdy protokół jej nie ma. */
  primaryAvg: string
  secondaryAvg: string
  /** Zapowiedź: na środku jest VS, nie wynik. */
  versus: boolean
  /** Sezon pod nazwiskiem: średnia, power ranking, skuteczność dabli. */
  primaryLines: string[]
  secondaryLines: string[]
  caption: string
  because: string
}

export interface PosterRow {
  badge: string
  left: string
  right: string
  leftAvg: string
  rightAvg: string
  leftLines: string[]
  rightLines: string[]
  score1: number
  score2: number
  lead: StoryLead
}

export type SocialMode = 'summary' | 'preview'

export interface StoryPoster {
  id: string
  kicker: string
  headline: string
  /** Zakres dat albo filtr, pod tytułem. */
  subtitle: string
  /** Zapowiedź rysuje VS zamiast wyniku. */
  fixture: boolean
  rows: PosterRow[]
  caption: string
}

export interface SocialSchedule {
  results: SocialMatch[]
  fixtures: FixtureMatch[]
}

export interface FilterOption {
  key: string
  label: string
}

export interface RoundOption {
  key: string
  label: string
  played: number
}

export interface RoundPack {
  pool: number
  matches: StoryCard[]
  achievements: StoryCard[]
  poster: StoryPoster
  caption: string
}

interface SideStats {
  avg: number | null
  max: number | null
  hf: number | null
  sl: number | null
}

interface SocialMatch {
  id: string
  roundKey: string
  p1: string
  p2: string
  score1: number
  score2: number
  place: string
  /** Sam numer, np. "3". Pusty przy barażu bez numeru. */
  divisionKey: string
  /** Litera grupy, np. "A". Pusta, gdy dywizja nie ma grup. */
  groupKey: string
  /** Krótki znacznik z grafiki, np. "DYWIZJA 2A". */
  badge: string
  p1Stats: SideStats
  p2Stats: SideStats
}

interface Reason {
  weight: number
  headline: string
  chip: string
  text: string
}

const FEAT_LIMIT = 5
const POSTER_LIMIT_MAX = 8
const FEATS_PER_PLAYER = 2

export function roundLabel(key: string): string {
  return /^\d+$/.test(key) ? `Kolejka ${key}` : key
}

export function parseSocialSchedule(raw: unknown): SocialSchedule {
  const record = asRecord(raw)
  const schedule: SocialSchedule = { results: [], fixtures: [] }
  if (!record) return schedule
  for (const [id, value] of Object.entries(record)) {
    const row = asRecord(value)
    if (!row) continue
    const played = toMatch(id, row)
    if (played) {
      schedule.results.push(played)
      continue
    }
    const fixture = toFixture(id, row)
    if (fixture) schedule.fixtures.push(fixture)
  }
  return schedule
}

export function listRounds(matches: { roundKey: string }[]): RoundOption[] {
  const counts = new Map<string, number>()
  for (const match of matches) {
    counts.set(match.roundKey, (counts.get(match.roundKey) ?? 0) + 1)
  }
  return [...counts.entries()]
    .sort(([a], [b]) => compareRounds(a, b))
    .map(([key, played]) => ({
      key,
      label: `${roundLabel(key)} · ${played} ${playedLabel(played)}`,
      played,
    }))
}

/** Zapowiedź: kolejka w toku albo jeszcze nierozegana, bez zaległych pojedynczych meczów ze starych kolejek. */
export function listPreviewRounds(
  fixtures: { roundKey: string }[],
  results: { roundKey: string }[],
): RoundOption[] {
  const open = new Map<string, number>()
  const closed = new Map<string, number>()
  for (const match of fixtures) open.set(match.roundKey, (open.get(match.roundKey) ?? 0) + 1)
  for (const match of results) closed.set(match.roundKey, (closed.get(match.roundKey) ?? 0) + 1)
  return [...open.keys()]
    .filter((key) => isUpcomingRound(open.get(key) ?? 0, closed.get(key) ?? 0))
    .sort(compareUpcoming)
    .map((key) => {
      const count = open.get(key) ?? 0
      return {
        key,
        label: `${roundLabel(key)} · ${count} ${playedLabel(count)} do rozegrania`,
        played: count,
      }
    })
}

export function listDivisions(matches: Slotted[], roundKey: string): FilterOption[] {
  const keys = new Set<string>()
  for (const match of matches) {
    if (match.roundKey === roundKey && match.divisionKey) keys.add(match.divisionKey)
  }
  return [...keys]
    .sort((a, b) => Number(a) - Number(b))
    .map((key) => ({ key, label: `Dywizja ${key}` }))
}

export function listGroups(matches: Slotted[], roundKey: string, divisionKey: string): FilterOption[] {
  const keys = new Set<string>()
  for (const match of matches) {
    if (match.roundKey !== roundKey || !match.groupKey) continue
    if (divisionKey && match.divisionKey !== divisionKey) continue
    keys.add(match.groupKey)
  }
  return [...keys].sort((a, b) => a.localeCompare(b, 'pl')).map((key) => ({ key, label: `Grupa ${key}` }))
}

export function buildRound(
  matches: SocialMatch[],
  roundKey: string,
  options: { divisionKey?: string; groupKey?: string; limit?: number } = {},
): RoundPack {
  const divisionKey = options.divisionKey ?? ''
  const groupKey = options.groupKey ?? ''
  const limit = clampLimit(options.limit ?? 4)
  const pool = matches.filter((match) => (
    match.roundKey === roundKey
    && (!divisionKey || match.divisionKey === divisionKey)
    && (!groupKey || match.groupKey === groupKey)
  ))
  const ranked = pool
    .map((match) => ({ match, reasons: matchReasons(match) }))
    .sort((a, b) => compareRanked(a, b))
  const picked = ranked.slice(0, limit).map(({ match, reasons }) => toMatchCard(match, reasons))
  const achievements = pickAchievements(pool)
  const kicker = roundLabel(roundKey)
  const scope = scopeLabel(divisionKey, groupKey)
  const poster = toPoster(kicker, scope, ranked.slice(0, limit))
  return {
    pool: pool.length,
    matches: picked,
    achievements,
    poster,
    caption: roundCaption(kicker, scope, picked, achievements),
  }
}

export function buildPreview(
  fixtures: FixtureMatch[],
  roundKey: string,
  options: {
    divisionKey?: string
    groupKey?: string
    limit?: number
    profiles?: ReadonlyMap<string, SeasonProfile>
  } = {},
): RoundPack {
  const divisionKey = options.divisionKey ?? ''
  const groupKey = options.groupKey ?? ''
  const limit = clampLimit(options.limit ?? 4)
  const pool = fixtures
    .filter((match) => (
      match.roundKey === roundKey
      && (!divisionKey || match.divisionKey === divisionKey)
      && (!groupKey || match.groupKey === groupKey)
    ))
    .sort(compareFixtures)
  const picked = pool.slice(0, limit)
  const kicker = roundLabel(roundKey)
  const scope = scopeLabel(divisionKey, groupKey)
  const profiles = options.profiles
  const cards = picked.map((match) => toFixtureCard(match, profiles))
  const poster = toFixturePoster(kicker, scope, picked, profiles)
  return {
    pool: pool.length,
    matches: cards,
    achievements: [],
    poster,
    caption: ['Zapowiedź', kicker, scope, poster.subtitle, '', ...cards.map((card) => card.caption)]
      .filter(Boolean)
      .join('\n'),
  }
}

interface Slotted {
  roundKey: string
  divisionKey: string
  groupKey: string
}

export interface SeasonProfile {
  avg: string
  ranking: string
  doubles: string
}

export interface FixtureMatch extends Slotted {
  id: string
  p1: string
  p2: string
  p1Id: string
  p2Id: string
  place: string
  badge: string
  when: string
  whenStamp: number | null
}

interface MatchShell extends Slotted {
  id: string
  p1: string
  p2: string
  place: string
  badge: string
}

function toMatch(id: string, row: Record<string, unknown>): SocialMatch | null {
  const shell = readShell(id, row)
  if (!shell) return null
  const score1 = optNum(row.score1)
  const score2 = optNum(row.score2)
  if (score1 == null || score2 == null || !isClosedResult(row, score1, score2)) return null
  return {
    ...shell,
    score1,
    score2,
    p1Stats: sideStats(row.p1Stats),
    p2Stats: sideStats(row.p2Stats),
  }
}

function toFixture(id: string, row: Record<string, unknown>): FixtureMatch | null {
  const shell = readShell(id, row)
  if (!shell) return null
  const score1 = optNum(row.score1)
  const score2 = optNum(row.score2)
  if (score1 != null && score2 != null && isClosedResult(row, score1, score2)) return null
  const when = fixtureWhen(row)
  return {
    ...shell,
    p1Id: idOf(row.p1Id),
    p2Id: idOf(row.p2Id),
    when: when.label,
    whenStamp: when.stamp,
  }
}

function readShell(id: string, row: Record<string, unknown>): MatchShell | null {
  const div = optStr(row.div) ?? ''
  if (isDivisionZero(div)) return null
  if (isAwardedWalkover({
    isWalkover: flag(row.isWalkover),
    isDoubleWO: flag(row.isDoubleWO),
    walkoverPlayerId: optStr(row.walkoverPlayerId) ?? null,
    status: optStr(row.status),
  })) return null
  const p1 = clean(optStr(row.p1Name))
  const p2 = clean(optStr(row.p2Name))
  const roundKey = clean(row.round == null ? '' : String(row.round))
  if (!p1 || !p2 || !roundKey) return null
  const groupKey = groupKeyOf(div, clean(optStr(row.group)))
  const divisionKey = extractDivisionNumber(div)
  const division = formatDivisionName(div)
  return {
    id,
    roundKey,
    p1,
    p2,
    place: groupKey ? `${division} · ${groupLabel(groupKey)}` : division,
    divisionKey,
    groupKey,
    badge: divisionBadge(divisionKey, groupKey, division),
  }
}

/** Ten sam próg co półka osiągnięć: played/approved, stara flaga albo wynik bez statusu. */
function isClosedResult(row: Record<string, unknown>, score1: number, score2: number): boolean {
  const status = (optStr(row.status) ?? '').trim().toLowerCase()
  if (status === 'played' || status === 'approved') return true
  if (flag(row.isPlayed) || flag(row.played)) return true
  return status === '' && !(score1 === 0 && score2 === 0)
}

function sideStats(raw: unknown): SideStats {
  const row = asRecord(raw) ?? {}
  return {
    avg: averageOf(optNum(row.avg)),
    max: countOf(optNum(row.max), 20),
    hf: countOf(optNum(row.hf), 170),
    sl: countOf(optNum(row.sl), 40),
  }
}

function averageOf(value: number | undefined): number | null {
  if (value == null || value < 20 || value > 167) return null
  return Math.round(value * 100) / 100
}

function countOf(value: number | undefined, max: number): number | null {
  if (value == null || value <= 0 || value > max) return null
  return Math.round(value)
}

function matchReasons(match: SocialMatch): Reason[] {
  const reasons: Reason[] = []
  const checkout = betterStat(match, (side) => side.hf)
  if (checkout && checkout.value >= 80) {
    const headline = checkout.value >= 160 ? `FINISZ ${checkout.value}` : `CHECKOUT ${checkout.value}`
    reasons.push({
      weight: checkoutWeight(checkout.value),
      headline,
      chip: `Checkout ${checkout.value}`,
      text: `checkout ${checkout.value} (${checkout.name})`,
    })
  }
  const tons = betterStat(match, (side) => side.max)
  if (tons && tons.value >= 2) {
    reasons.push({
      weight: tonWeight(tons.value),
      headline: `${tons.value}× 180`,
      chip: `${tons.value}× 180`,
      text: `${tons.value}× 180 (${tons.name})`,
    })
  }
  const leg = betterStat(match, (side) => (side.sl != null && side.sl >= 9 && side.sl <= 15 ? side.sl : null), true)
  if (leg) {
    reasons.push({
      weight: shortWeight(leg.value),
      headline: leg.value === 9 ? '9 LOTEK' : `SHORT LEG ${leg.value}`,
      chip: leg.value === 9 ? '9 lotek' : `Short leg ${leg.value}`,
      text: leg.value === 9 ? `9 lotek (${leg.name})` : `short leg ${leg.value} (${leg.name})`,
    })
  }
  const avg = betterStat(match, (side) => (side.avg != null && side.avg >= 70 ? side.avg : null))
  if (avg) {
    const shown = formatAvg(avg.value)
    reasons.push({
      weight: avgWeight(avg.value),
      headline: `ŚREDNIA ${shown}`,
      chip: `Średnia ${shown}`,
      text: `średnia ${shown} (${avg.name})`,
    })
  }
  const close = closeness(match.score1, match.score2)
  if (close) reasons.push(close)
  const upset = upsetReason(match)
  if (upset) reasons.push(upset)
  reasons.sort((a, b) => b.weight - a.weight)
  return reasons
}

function toMatchCard(match: SocialMatch, reasons: Reason[]): StoryCard {
  const draw = match.score1 === match.score2
  const p1Top = draw || match.score1 > match.score2
  const primary = p1Top ? match.p1 : match.p2
  const secondary = p1Top ? match.p2 : match.p1
  const score1 = p1Top ? match.score1 : match.score2
  const score2 = p1Top ? match.score2 : match.score1
  const headline = reasons[0]?.headline ?? 'MECZ KOLEJKI'
  const chips = unique(reasons.map((reason) => reason.chip)).slice(0, 3)
  const because = reasons.map((reason) => reason.text).join(', ') || 'wynik bez wyróżnionego protokołu'
  const topStats = p1Top ? match.p1Stats : match.p2Stats
  const bottomStats = p1Top ? match.p2Stats : match.p1Stats
  const primaryAvg = avgText(topStats.avg)
  const secondaryAvg = avgText(bottomStats.avg)
  const avgNote = avgPair(primaryAvg, secondaryAvg)
  return {
    id: `match-${match.id}`,
    kind: 'match',
    kicker: roundLabel(match.roundKey),
    eyebrow: match.place,
    headline,
    primary,
    secondary,
    unit: '',
    score1,
    score2,
    context: '',
    chips,
    lead: draw ? 'even' : 'primary',
    primaryAvg,
    secondaryAvg,
    versus: false,
    primaryLines: [],
    secondaryLines: [],
    caption: `${match.place}: ${primary} ${score1}:${score2} ${secondary}${avgNote} — ${because}`,
    because,
  }
}

interface FeatDraft {
  id: string
  playerKey: string
  kind: string
  weight: number
  card: StoryCard
}

function pickAchievements(pool: SocialMatch[]): StoryCard[] {
  const drafts: FeatDraft[] = []
  for (const match of pool) {
    pushFeats(drafts, match, 'p1')
    pushFeats(drafts, match, 'p2')
  }
  drafts.sort((a, b) => b.weight - a.weight || a.card.primary.localeCompare(b.card.primary, 'pl'))
  const picked: FeatDraft[] = []
  const skipped: FeatDraft[] = []
  const perPlayer = new Map<string, number>()
  const perKind = new Map<string, number>()
  for (const draft of drafts) {
    if ((perPlayer.get(draft.playerKey) ?? 0) >= FEATS_PER_PLAYER) {
      skipped.push(draft)
      continue
    }
    if ((perKind.get(draft.kind) ?? 0) >= kindCap(draft.kind)) {
      skipped.push(draft)
      continue
    }
    takeFeat(picked, perPlayer, perKind, draft)
    if (picked.length === FEAT_LIMIT) return picked.map((item) => item.card)
  }
  for (const draft of skipped) {
    if (picked.length === FEAT_LIMIT) break
    if ((perPlayer.get(draft.playerKey) ?? 0) >= FEATS_PER_PLAYER) continue
    takeFeat(picked, perPlayer, perKind, draft)
  }
  return picked.map((draft) => draft.card)
}

function takeFeat(
  picked: FeatDraft[],
  perPlayer: Map<string, number>,
  perKind: Map<string, number>,
  draft: FeatDraft,
) {
  picked.push(draft)
  perPlayer.set(draft.playerKey, (perPlayer.get(draft.playerKey) ?? 0) + 1)
  perKind.set(draft.kind, (perKind.get(draft.kind) ?? 0) + 1)
}

/** Dwa finisze, a z reszty po jednym — żeby podsumowanie nie było pięcioma checkoutami. */
function kindCap(kind: string): number {
  return kind === 'hf' ? 2 : 1
}

function pushFeats(drafts: FeatDraft[], match: SocialMatch, side: 'p1' | 'p2') {
  const stats = side === 'p1' ? match.p1Stats : match.p2Stats
  const name = side === 'p1' ? match.p1 : match.p2
  const opponent = side === 'p1' ? match.p2 : match.p1
  const own = side === 'p1' ? match.score1 : match.score2
  const other = side === 'p1' ? match.score2 : match.score1
  const context = `vs ${opponent} · ${own}:${other} · ${match.place}`
  const base = {
    kicker: roundLabel(match.roundKey),
    secondary: name,
    score1: own,
    score2: other,
    context,
    chips: [] as string[],
    lead: 'even' as const,
    primaryAvg: '',
    secondaryAvg: '',
    versus: false,
    primaryLines: [],
    secondaryLines: [],
  }

  if (stats.hf != null && stats.hf >= 80) {
    const headline = stats.hf >= 160 ? 'FINISZ' : 'CHECKOUT'
    addFeat(drafts, match, side, 'hf', stats.hf, checkoutWeight(stats.hf), {
      ...base,
      eyebrow: headline,
      headline,
      primary: String(stats.hf),
      unit: '',
      caption: `${headline} ${stats.hf} — ${name} vs ${opponent} (${own}:${other}) · ${match.place}`,
      because: `checkout ${stats.hf}`,
    })
  }
  if (stats.max != null && stats.max >= 2) {
    addFeat(drafts, match, side, 'max', stats.max, tonWeight(stats.max), {
      ...base,
      eyebrow: '180',
      headline: '180',
      primary: `${stats.max}×`,
      unit: '',
      caption: `${stats.max}× 180 — ${name} vs ${opponent} (${own}:${other}) · ${match.place}`,
      because: `${stats.max}× 180`,
    })
  }
  if (stats.sl != null && stats.sl >= 9 && stats.sl <= 15) {
    const eyebrow = 'SHORT LEG'
    addFeat(drafts, match, side, 'sl', stats.sl, shortWeight(stats.sl), {
      ...base,
      eyebrow,
      headline: stats.sl === 9 ? '9 LOTEK' : eyebrow,
      primary: String(stats.sl),
      unit: 'lotek',
      caption: `${stats.sl === 9 ? '9 lotek' : `Short leg ${stats.sl}`} — ${name} vs ${opponent} (${own}:${other}) · ${match.place}`,
      because: stats.sl === 9 ? '9 lotek' : `short leg ${stats.sl}`,
    })
  }
  if (stats.avg != null && stats.avg >= 70) {
    const shown = formatAvg(stats.avg)
    addFeat(drafts, match, side, 'avg', stats.avg, avgWeight(stats.avg), {
      ...base,
      eyebrow: 'ŚREDNIA',
      headline: 'ŚREDNIA',
      primary: shown,
      unit: '',
      caption: `Średnia ${shown} — ${name} vs ${opponent} (${own}:${other}) · ${match.place}`,
      because: `średnia ${shown}`,
    })
  }
}

function addFeat(
  drafts: FeatDraft[],
  match: SocialMatch,
  side: 'p1' | 'p2',
  kind: string,
  value: number,
  weight: number,
  card: Omit<StoryCard, 'id' | 'kind'>,
) {
  const name = side === 'p1' ? match.p1 : match.p2
  drafts.push({
    id: `${match.id}:${side}:${kind}:${value}`,
    playerKey: name.toLocaleLowerCase('pl'),
    kind,
    weight,
    card: { ...card, id: `feat-${match.id}-${side}-${kind}`, kind: 'feat' },
  })
}

function roundCaption(kicker: string, scope: string, matches: StoryCard[], feats: StoryCard[]): string {
  const lines = [`${kicker}${scope ? ` — ${scope}` : ''} — podsumowanie`, '', 'Mecze:']
  if (matches.length === 0) lines.push('Brak rozegranych meczów.')
  matches.forEach((card, index) => lines.push(`${index + 1}. ${card.caption}`))
  lines.push('', 'Osiągnięcia:')
  if (feats.length === 0) lines.push('Brak wyróżnionych osiągnięć.')
  feats.forEach((card) => lines.push(`• ${card.caption}`))
  return lines.join('\n')
}

function betterStat(
  match: SocialMatch,
  read: (side: SideStats) => number | null,
  lowerWins = false,
): { name: string; value: number } | null {
  const left = read(match.p1Stats)
  const right = read(match.p2Stats)
  if (left == null && right == null) return null
  if (right == null || (left != null && (lowerWins ? left <= right : left >= right))) {
    return { name: match.p1, value: left as number }
  }
  return { name: match.p2, value: right }
}

function closeness(score1: number, score2: number): Reason | null {
  const high = Math.max(score1, score2)
  const low = Math.min(score1, score2)
  const diff = high - low
  if (score1 === score2 && high >= 5) {
    return { weight: 22, headline: 'REMIS', chip: 'Remis', text: `remis ${score1}:${score2}` }
  }
  if (diff === 1 && high >= 2) {
    return { weight: high === 6 ? 40 : 32, headline: 'DECYDUJĄCY LEG', chip: 'Decydujący leg', text: 'decydujący leg' }
  }
  if (high === 6 && diff === 2) {
    return { weight: 18, headline: 'BLISKI MECZ', chip: 'Bliski mecz', text: 'bliski mecz' }
  }
  return null
}

function upsetReason(match: SocialMatch): Reason | null {
  if (match.score1 === match.score2) return null
  const winner = match.score1 > match.score2 ? match.p1Stats : match.p2Stats
  const loser = match.score1 > match.score2 ? match.p2Stats : match.p1Stats
  if (winner.avg == null || loser.avg == null) return null
  if (winner.avg + 8 > loser.avg) return null
  return {
    weight: 22,
    headline: 'UPSET',
    chip: 'Niższa średnia',
    text: 'wygrana przy niższej średniej',
  }
}

function checkoutWeight(value: number): number {
  if (value >= 170) return 100
  if (value >= 160) return 86
  if (value >= 140) return 70
  if (value >= 120) return 54
  if (value >= 100) return 48
  if (value >= 90) return 28
  if (value >= 80) return 18
  return 0
}

function tonWeight(count: number): number {
  if (count >= 6) return 88
  if (count >= 5) return 76
  if (count >= 4) return 62
  if (count >= 3) return 48
  return 30
}

function shortWeight(darts: number): number {
  if (darts <= 9) return 96
  if (darts === 10) return 78
  if (darts === 11) return 66
  if (darts === 12) return 54
  if (darts === 13) return 40
  if (darts === 14) return 22
  if (darts === 15) return 14
  return 0
}

function avgWeight(value: number): number {
  if (value >= 110) return 72
  if (value >= 100) return 60
  if (value >= 90) return 46
  if (value >= 80) return 30
  if (value >= 74) return 22
  return 16
}

function compareRanked(
  a: { match: SocialMatch; reasons: Reason[] },
  b: { match: SocialMatch; reasons: Reason[] },
): number {
  const byScore = weightOf(b.reasons) - weightOf(a.reasons)
  if (byScore !== 0) return byScore
  const checkout = bestNumber(b.match, 'hf') - bestNumber(a.match, 'hf')
  if (checkout !== 0) return checkout
  const tons = bestNumber(b.match, 'max') - bestNumber(a.match, 'max')
  if (tons !== 0) return tons
  return a.match.id.localeCompare(b.match.id)
}

function weightOf(reasons: Reason[]): number {
  return reasons.reduce((sum, reason) => sum + reason.weight, 0)
}

function bestNumber(match: SocialMatch, key: 'hf' | 'max'): number {
  return Math.max(match.p1Stats[key] ?? 0, match.p2Stats[key] ?? 0)
}

function compareRounds(a: string, b: string): number {
  const na = /^\d+$/.test(a) ? Number(a) : NaN
  const nb = /^\d+$/.test(b) ? Number(b) : NaN
  if (!Number.isNaN(na) && !Number.isNaN(nb)) return nb - na
  if (!Number.isNaN(na)) return -1
  if (!Number.isNaN(nb)) return 1
  return a.localeCompare(b, 'pl')
}

function compareUpcoming(a: string, b: string): number {
  const na = /^\d+$/.test(a) ? Number(a) : NaN
  const nb = /^\d+$/.test(b) ? Number(b) : NaN
  if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb
  if (!Number.isNaN(na)) return -1
  if (!Number.isNaN(nb)) return 1
  return a.localeCompare(b, 'pl')
}

function isUpcomingRound(open: number, closed: number): boolean {
  if (open === 0) return false
  if (closed === 0 || open >= closed) return true
  return open >= 8 && open / (open + closed) >= 0.25
}

function playedLabel(count: number): string {
  if (count === 1) return 'mecz'
  const mod10 = count % 10
  const mod100 = count % 100
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'mecze'
  return 'meczów'
}

function toPoster(kicker: string, scope: string, ranked: { match: SocialMatch }[]): StoryPoster {
  const rows = ranked.map(({ match }) => ({
    badge: match.badge,
    left: match.p1,
    right: match.p2,
    leftAvg: avgText(match.p1Stats.avg),
    rightAvg: avgText(match.p2Stats.avg),
    leftLines: [],
    rightLines: [],
    score1: match.score1,
    score2: match.score2,
    lead: match.score1 === match.score2 ? 'even' as const : match.score1 > match.score2 ? 'primary' as const : 'secondary' as const,
  }))
  return {
    id: 'poster',
    kicker,
    headline: scope || 'Najciekawsze mecze',
    subtitle: '',
    fixture: false,
    rows,
    caption: rows
      .map((row) => `${row.badge}: ${row.left} ${row.score1}:${row.score2} ${row.right}${avgPair(row.leftAvg, row.rightAvg)}`)
      .join('\n'),
  }
}

function toFixtureCard(match: FixtureMatch, profiles?: ReadonlyMap<string, SeasonProfile>): StoryCard {
  const when = match.when || 'termin jeszcze nieustalony'
  const left = seasonOf(profiles, match.p1Id)
  const right = seasonOf(profiles, match.p2Id)
  return {
    id: `fixture-${match.id}`,
    kind: 'match',
    kicker: roundLabel(match.roundKey),
    eyebrow: match.place,
    headline: match.when || 'VS',
    primary: match.p1,
    secondary: match.p2,
    unit: '',
    score1: 0,
    score2: 0,
    context: '',
    chips: [],
    lead: 'even',
    primaryAvg: '',
    secondaryAvg: '',
    versus: true,
    primaryLines: seasonLines(left),
    secondaryLines: seasonLines(right),
    caption: `${match.place}: ${match.p1}${seasonNote(left)} vs ${match.p2}${seasonNote(right)} — ${when}`,
    because: when,
  }
}

function toFixturePoster(
  kicker: string,
  scope: string,
  picked: FixtureMatch[],
  profiles?: ReadonlyMap<string, SeasonProfile>,
): StoryPoster {
  const sides = picked.map((match) => ({
    match,
    left: seasonOf(profiles, match.p1Id),
    right: seasonOf(profiles, match.p2Id),
  }))
  const rows = sides.map(({ match, left, right }) => ({
    badge: match.badge,
    left: match.p1,
    right: match.p2,
    leftAvg: '',
    rightAvg: '',
    leftLines: seasonLines(left),
    rightLines: seasonLines(right),
    score1: 0,
    score2: 0,
    lead: 'even' as const,
  }))
  const subtitle = [kicker, dateSpan(picked), scope].filter(Boolean).join(' · ')
  return {
    id: 'poster',
    kicker: 'NOWA KOLEJKA',
    headline: 'STARTUJE',
    subtitle,
    fixture: true,
    rows,
    caption: [
      subtitle,
      ...sides.map(({ match, left, right }) => (
        `${match.badge}: ${match.p1}${seasonNote(left)} vs ${match.p2}${seasonNote(right)}${match.when ? ` — ${match.when}` : ''}`
      )),
    ].filter(Boolean).join('\n'),
  }
}

function compareFixtures(a: FixtureMatch, b: FixtureMatch): number {
  const left = a.whenStamp ?? Number.POSITIVE_INFINITY
  const right = b.whenStamp ?? Number.POSITIVE_INFINITY
  if (left !== right) return left - right
  const badge = a.badge.localeCompare(b.badge, 'pl')
  if (badge !== 0) return badge
  return a.p1.localeCompare(b.p1, 'pl')
}

function fixtureWhen(row: Record<string, unknown>): { label: string; stamp: number | null } {
  const raw = optNum(row.proposedTimestamp)
  const fromField = raw == null ? null : raw > 1_000_000_000_000 ? raw : raw > 1_000_000_000 ? raw * 1000 : null
  if (fromField != null) return { label: formatWhen(fromField), stamp: fromField }
  const date = clean(optStr(row.proposedDate) ?? optStr(row.date))
  const time = clean(optStr(row.proposedTime) ?? optStr(row.time))
  const clock = /^\d{2}:\d{2}$/.test(time) ? time : ''
  const iso = date.match(/^(\d{4}-\d{2}-\d{2})/)
  if (iso) {
    const parsed = Date.parse(`${iso[1]}T${clock || '00:00'}:00`)
    if (!Number.isNaN(parsed)) return { label: formatWhen(parsed), stamp: parsed }
  }
  return { label: [date, clock].filter(Boolean).join(' · '), stamp: null }
}

function formatWhen(ms: number): string {
  const date = new Date(ms)
  const day = formatStamp(ms)
  const clock = date.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })
  return clock === '00:00' ? day : `${day} · ${clock}`
}

function dateSpan(items: FixtureMatch[]): string {
  const stamps = items.map((item) => item.whenStamp).filter((value): value is number => value != null)
  if (stamps.length === 0) return ''
  const start = formatStamp(Math.min(...stamps))
  const end = formatStamp(Math.max(...stamps))
  return start === end ? start : `${start} DO ${end}`
}

function formatStamp(ms: number): string {
  return new Date(ms).toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

function avgText(value: number | null): string {
  return value == null ? '' : formatAvg(value)
}

function avgPair(left: string, right: string): string {
  if (!left && !right) return ''
  return ` (śr. ${left || '—'}–${right || '—'})`
}

function groupKeyOf(div: string, group: string): string {
  const labeled = group.match(/GRUPA\s*([A-Z])/i)?.[1]
  if (labeled) return labeled.toUpperCase()
  if (/^[A-Z]$/i.test(group)) return group.toUpperCase()
  return div.match(/GRUPA\s*([A-Z])/i)?.[1]?.toUpperCase() ?? ''
}

function divisionBadge(divisionKey: string, groupKey: string, division: string): string {
  if (!divisionKey) return division.toLocaleUpperCase('pl')
  return `DYWIZJA ${divisionKey}${groupKey}`
}

function clampLimit(value: number): number {
  if (!Number.isFinite(value)) return 4
  return Math.min(POSTER_LIMIT_MAX, Math.max(1, Math.round(value)))
}

function scopeLabel(divisionKey: string, groupKey: string): string {
  if (!divisionKey && !groupKey) return ''
  if (!divisionKey) return `Grupa ${groupKey}`
  if (!groupKey) return `Dywizja ${divisionKey}`
  return `Dywizja ${divisionKey} · Grupa ${groupKey}`
}

function groupLabel(group: string): string {
  if (!group) return ''
  return /^grupa/i.test(group) ? group : `Grupa ${group}`
}

function clean(value: string | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim()
}

function idOf(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return ''
}

export function indexSeasonProfiles(
  players: { id: string; stats?: { realAvg?: number; dpi?: number; doublesPct?: number; matchesPlayed?: number } }[],
): Map<string, SeasonProfile> {
  const map = new Map<string, SeasonProfile>()
  for (const player of players) {
    const profile = seasonProfileFrom(player.stats)
    if (player.id && profile) map.set(player.id, profile)
  }
  return map
}

function seasonProfileFrom(
  stats: { realAvg?: number; dpi?: number; doublesPct?: number; matchesPlayed?: number } | undefined,
): SeasonProfile | null {
  if (!stats || (stats.matchesPlayed ?? 0) <= 0) return null
  return {
    avg: formatFixed(stats.realAvg),
    ranking: formatFixed(stats.dpi),
    doubles: stats.doublesPct && stats.doublesPct > 0 ? `${formatFixed(stats.doublesPct)}%` : '—',
  }
}

function seasonOf(profiles: ReadonlyMap<string, SeasonProfile> | undefined, id: string): SeasonProfile | null {
  if (!profiles || !id) return null
  return profiles.get(id) ?? null
}

function seasonLines(profile: SeasonProfile | null): string[] {
  if (!profile) return []
  const doubles = profile.doubles.replace(/%$/, '')
  return [`PR ${profile.ranking}`, `AVG ${profile.avg}`, `D% ${doubles}`]
}

function seasonNote(profile: SeasonProfile | null): string {
  const lines = seasonLines(profile)
  if (lines.length === 0) return ''
  return ` (${lines.join(' · ')})`
}

function formatFixed(value: number | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—'
  return value.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function formatAvg(value: number): string {
  const digits = Number.isInteger(value) ? 0 : 1
  return value.toLocaleString('pl-PL', { minimumFractionDigits: digits, maximumFractionDigits: 2 })
}

function unique(values: string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const value of values) {
    if (!value || seen.has(value)) continue
    seen.add(value)
    result.push(value)
  }
  return result
}
