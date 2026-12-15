// ============================================================================
// services/api.ts
// Klient Cloud Functions – typowane wywołania httpsCallable.
//
// Wszystkie funkcje poniżej odzwierciedlają kontrakty zdefiniowane w
// `functions/src/views/*.ts`. Odpowiadają one 1:1 zwracanym strukturom.
// ============================================================================

import { get, onValue, ref } from 'firebase/database'
import { httpsCallable } from 'firebase/functions'
import type { PlayerAchievements } from '../utils/achievementsCatalog'
import { getDatabaseClient, getFunctionsClient } from './firebase'

// ─── Typy wspólne ────────────────────────────────────────────────────────────

export type FormResult = 'W' | 'D' | 'L' | 'N'

/** Statystyki zawodnika wyliczane przez StatsEngine.calculateAllStats(). */
export interface PlayerEngineStats {
  id: string
  name: string
  div?: string
  m: number
  w: number
  d: number
  l: number
  lw: number
  ll: number
  pts: number
  form: FormResult[]
  avgSum: number
  avgCount: number
  realAvg: number
  bestAvg: number
  bestAvgOpp: string
  max: number
  hf: number
  sl: number
  dpi: number
  doublesHit: number
  doublesAttempts: number
  doublesPct: number
}

// ─── getDivisionTable ────────────────────────────────────────────────────────

export interface DivisionConfig {
  promo: number
  playoffs: number
  releg: number
}

export interface DivisionPenalty {
  playerId: string
  playerName: string
  div: string
  reason: string
  points: number
}

export interface DivisionTablePlayer {
  id: string
  div: string
  firstName: string
  lastName: string
  nick?: string
  avatarUrl?: string
  photoUrl?: string
  isDisqualified?: boolean
  /** Punkty odjęte za kary (przed odjęciem od pts). */
  minusPts: number
  st: PlayerEngineStats
}

export interface DivisionTableResponse {
  success: boolean
  division: string
  config: DivisionConfig
  players: DivisionTablePlayer[]
  penalties: DivisionPenalty[]
}

// ─── getSchedule ─────────────────────────────────────────────────────────────

export type ScheduleBadgeState =
  | 'finished'
  | 'scheduled'
  | 'exception'
  | 'in_negotiation'
  | 'upcoming'

export interface ScheduleMatch {
  id: string | number
  div?: string
  group?: string
  round: string | number
  p1Name: string
  p2Name: string
  p1Id?: string
  p2Id?: string
  /** Aktualne imię i nazwisko z `players`, doklejane przez getSchedule. */
  p1FirstName?: string
  p1LastName?: string
  p2FirstName?: string
  p2LastName?: string
  score1?: number
  score2?: number
  isDoubleWO?: boolean
  isWalkover?: boolean
  walkoverPlayerId?: string
  isPlayoff?: boolean
  badgeState: ScheduleBadgeState
  hasScore: boolean
  displayDate?: string | null
  displayTime?: string | null
  status?: string
  proposerId?: string
  proposedBy?: string
  /** Moment zatwierdzenia protokołu przez admina. */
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

export interface ScheduleRound {
  round: string
  roundTitle: string
  matches: ScheduleMatch[]
}

export interface ScheduleResponse {
  success: boolean
  division: string
  schedule: ScheduleRound[]
}

// ─── getPlayersList ──────────────────────────────────────────────────────────

export interface PlayerListItem {
  id: string
  div?: string
  firstName: string
  lastName: string
  nick?: string
  avatarUrl?: string
  photoUrl?: string
  checkout?: number | string
  short?: number | string
  max?: number | string
  dartcounter?: string
  isDisqualified?: boolean
  stats: {
    realAvg: number
    dpi: number
    form: FormResult[]
    matchesPlayed: number
    wins: number
    losses: number
    /** Skuteczność dablów z StatsEngine. Starsza funkcja mogła tego pola nie zwracać. */
    doublesPct?: number
  }
  achievements: PlayerAchievements
}

export interface PlayersListResponse {
  success: boolean
  division: string
  players: PlayerListItem[]
}

// ─── Fabryka wywołań ─────────────────────────────────────────────────────────

/**
 * Tworzy funkcję wywołującą Cloud Function przez httpsCallable.
 * Zwracana jest funkcja `(data) => Promise<ResponseData>`.
 */
function makeCallable<RequestData, ResponseData>(name: string) {
  const fn = httpsCallable<RequestData, ResponseData>(getFunctionsClient(), name)
  return async (data: RequestData): Promise<ResponseData> => {
    const result = await fn(data)
    return result.data
  }
}

// ─── Publiczne API ───────────────────────────────────────────────────────────

/** Pobiera przeliczoną tabelę dywizji (getDivisionTable). */
export const getDivisionTable = makeCallable<
  { division: string },
  DivisionTableResponse
>('getDivisionTable')

/** Pobiera terminarz meczów (getSchedule). */
export const getSchedule = makeCallable<
  { division: string; group?: string },
  ScheduleResponse
>('getSchedule')

/** Tabela Dywizji 0. Osobny koszyk meczów, bez kar i stref. */
export const getDivisionZeroTable = makeCallable<
  Record<string, never>,
  DivisionTableResponse
>('getDivisionZeroTable')

/** Terminarz Dywizji 0, jedna lista spotkań. */
export const getDivisionZeroSchedule = makeCallable<
  Record<string, never>,
  ScheduleResponse
>('getDivisionZeroSchedule')

export const joinDivisionZero = makeCallable<
  Record<string, never>,
  { success: boolean; message: string }
>('joinDivisionZero')

export const createDivisionZeroMatch = makeCallable<
  { opponentId: string; date: string; time: string; timestamp: number },
  { success: boolean; message: string; matchId: string }
>('createDivisionZeroMatch')

export const promoteFromDivisionZero = makeCallable<
  { oldPlayerId: string; newPlayerId: string },
  { success: boolean; message: string }
>('promoteFromDivisionZero')

/** Pobiera listę zawodników (getPlayersList). `division` opcjonalne = wszyscy. */
export const getPlayersList = makeCallable<
  { division?: string; group?: string },
  PlayersListResponse
>('getPlayersList')

// ─── registerNewPlayer ──────────────────────────────────────────────────────

export interface RegisterNewPlayerRequest {
  firstName: string
  lastName: string
  nick: string
}

export interface RegisterNewPlayerResponse {
  success: boolean
  playerId?: string
  message?: string
  error?: string
}

/** Rejestruje nowego gracza w poczekalni (registerNewPlayer). */
export const registerNewPlayer = makeCallable<
  RegisterNewPlayerRequest,
  RegisterNewPlayerResponse
>('registerNewPlayer')

// ─── approveWaitlistPlayer ──────────────────────────────────────────────────

export interface ApproveWaitlistPlayerRequest {
  playerId: string
}

export interface ApproveWaitlistPlayerResponse {
  success: boolean
  message?: string
  error?: string
}

/** Akceptuje gracza z poczekalni i tworzy pełny profil (approveWaitlistPlayer). */
export const approveWaitlistPlayer = makeCallable<
  ApproveWaitlistPlayerRequest,
  ApproveWaitlistPlayerResponse
>('approveWaitlistPlayer')

// ─── updateVacation ──────────────────────────────────────────────────────────

export interface UpdateVacationRequest {
  playerId: string
  start?: string
  end?: string
  isDelete?: boolean
}

export interface UpdateVacationResponse {
  ok: boolean
  message?: string
}

/** Ustawia lub anuluje urlop gracza (updateVacation). */
export const updateVacation = makeCallable<
  UpdateVacationRequest,
  UpdateVacationResponse
>('updateVacation')

// ─── enrollForNextSeason ─────────────────────────────────────────────────────

export interface EnrollForNextSeasonRequest {
  playerId: string
  targetSeason: number
}

export interface EnrollForNextSeasonResponse {
  ok: boolean
  message?: string
}

/** Zapisuje gracza na kolejny sezon (enrollForNextSeason). */
export const enrollForNextSeason = makeCallable<
  EnrollForNextSeasonRequest,
  EnrollForNextSeasonResponse
>('enrollForNextSeason')

// ─── registerForSummerLeague ─────────────────────────────────────────────────

export interface RegisterForSummerLeagueResponse {
  ok: true
  alreadyRegistered: boolean
  message: string
}

/**
 * Zapis do Ligi Lato. Imię i UID bierze Cloud Function z konta Auth
 * oraz profilu — klient nie przysyła danych zawodnika.
 */
export const registerForSummerLeague = makeCallable<
  Record<string, never>,
  RegisterForSummerLeagueResponse
>('registerForSummerLeague')

// ─── submitSummerMatchResult ─────────────────────────────────────────────────

export interface SubmitSummerStatsPayload {
  da?: number | null
  max?: number | null
  hf?: number | null
  sl?: number | null
  avg?: number | null
}

export interface SubmitSummerMatchResultPayload {
  matchId: string
  score1: number
  score2: number
  p1Stats: SubmitSummerStatsPayload
  p2Stats: SubmitSummerStatsPayload
  /** Screen protokołu. Drugi jest wymagany, gdy w meczu padło 180. */
  screenUrl1: string
  screenUrl2?: string
}

export interface SubmitSummerMatchResultResponse {
  ok: true
  message: string
}

/**
 * Wynik Ligi Lato. score1/score2 to legi.
 * Zapis dostaje status `pending_result` i czeka na akceptację admina.
 * Tabela i ostatnie wyniki dostają go dopiero po zatwierdzeniu. Bez DPI.
 */
export const submitSummerMatchResult = makeCallable<
  SubmitSummerMatchResultPayload,
  SubmitSummerMatchResultResponse
>('submitSummerMatchResult')

export interface SummerDatePayload {
  matchId: string
  date: string
  time: string
  timestamp: number
}

export const proposeSummerMatchDate = makeCallable<
  SummerDatePayload,
  { success: true; message: string }
>('proposeSummerMatchDate')

export const respondToSummerMatchDate = makeCallable<
  {
    matchId: string
    action: 'accept' | 'reject' | 'counter'
    date?: string
    time?: string
    timestamp?: number
  },
  { success: true; message: string }
>('respondToSummerMatchDate')

export const approveSummerMatchResult = makeCallable<
  {
    matchId: string
    score1: number
    score2: number
    p1Stats: Record<string, unknown>
    p2Stats: Record<string, unknown>
  },
  { success: true; message: string }
>('approveSummerMatchResult')

export const rejectSummerMatchResult = makeCallable<
  { matchId: string },
  { success: true; message: string }
>('rejectSummerMatchResult')

export interface SummerPlayerStatsResponse {
  realAvg: number
  max: number
  hf: number
  sl: number
  doublesPct: number
}

/**
 * Osiągnięcia Ligi Lato zalogowanego gracza.
 * Liczy je Cloud Function z /summer_league/schedule. Bez DPI.
 */
export const getSummerPlayerStats = makeCallable<
  Record<string, never>,
  SummerPlayerStatsResponse
>('getSummerPlayerStats')

// ─── getCupData ────────────────────────────────────────────────────────────────

export interface CupDataResponse {
  groups: Record<string, string[]>
  participants: Record<string, boolean | { joinedAt?: number; firstName?: string; lastName?: string }>
  schedule: Record<string, {
    id?: string
    p1Id: string; p2Id: string
    p1Name: string; p2Name: string
    p1FirstName?: string; p1LastName?: string
    p2FirstName?: string; p2LastName?: string
    group?: string; round?: number; roundNum?: number
    score1?: number; score2?: number
    legs1?: number; legs2?: number
    status?: string
    isKnockout?: boolean; isDoubleWO?: boolean; isWalkover?: boolean
    walkoverPlayerId?: string
    proposedDate?: string; proposedTime?: string; proposedTimestamp?: number
    proposerId?: string; proposedBy?: string
    timestamp?: number
    p1Stats?: { avg?: number | string; max?: number | string; hf?: number | string; sl?: number | string; da?: number | string }
    p2Stats?: { avg?: number | string; max?: number | string; hf?: number | string; sl?: number | string; da?: number | string }
  }>
  settings: {
    status?: string
    leagueStartDate?: string
    advancingPerGroup?: number
    luckyLosers?: number
    groupCount?: number
    playersPerGroup?: number
  }
}

/** Pobiera strukturę pucharu: grupy, uczestników, harmonogram i ustawienia. */
export const getCupData = makeCallable<
  { cupId?: string },
  CupDataResponse
>('getCupData')

// ─── fetchCupData (direct RTDB – lightweight, no Cloud Function overhead) ──────

/** Pobiera surowe dane pucharu bezpośrednio z RTDB (omija Cloud Functions). */
export const fetchCupData = async () => {
  const { getDatabase, ref, get } = await import('firebase/database')
  const snap = await get(ref(getDatabase(), 'cup'))
  return snap.val() || {}
}
// ─── updateProfile ─────────────────────────────────────────────────────────────

export interface UpdateProfilePayload {
  nick?: string
  dartcounter?: string
}

/** Aktualizuje profil zalogowanego gracza (nick, dartcounter). */
export const updateProfile = makeCallable<
  UpdateProfilePayload,
  { success: boolean; message: string }
>('updateProfile')

// ─── joinCup ─────────────────────────────────────────────────────────────

/** Zapisuje zalogowanego, zweryfikowanego gracza do Pucharu Ligi. */
export const joinCup = makeCallable<
  void,
  { success: boolean; message: string }
>('joinCup')

// ─── submitVerification ─────────────────────────────────────────────────────

export interface SubmitVerificationPayload {
  type: 'avg' | 'cam';
  fileUrl: string;
}

/** Wysyła URL screena (AVG/CAM) do weryfikacji przez administratora. */
export const submitVerification = makeCallable<
  SubmitVerificationPayload,
  { success: boolean; message: string }
>('submitVerification')

// ─── updateAvatar ────────────────────────────────────────────────────────

export interface UpdateAvatarPayload {
  avatarUrl: string;
}

/** Aktualizuje awatar gracza. */
export const updateAvatar = makeCallable<
  UpdateAvatarPayload,
  { success: boolean; message: string }
>('updateAvatar')

// ─── proposeMatchDate ─────────────────────────────────────────────────────────

export interface ProposeMatchDatePayload {
  matchId: string;
  date: string;
  time: string;
  timestamp: number;
  isException: boolean;
  exceptionReason?: string;
  isCup: boolean;
  isDivisionZero?: boolean;
}

/** Proponuje nowy termin meczu (lub wyjątek do Admina). */
export const proposeMatchDate = makeCallable<
  ProposeMatchDatePayload,
  { success: boolean; message: string }
>('proposeMatchDate')

// ─── respondToMatchDate ────────────────────────────────────────────────────────

export interface RespondToMatchDatePayload {
  matchId: string;
  action: 'accept' | 'reject' | 'counter';
  isCup: boolean;
  /** Kontrpropozycja: nowy dzień w formacie YYYY-MM-DD. */
  date?: string;
  time?: string;
  timestamp?: number;
  isException?: boolean;
  exceptionReason?: string;
  isDivisionZero?: boolean;
}

/** Akceptuje, odrzuca albo podmienia propozycję terminu meczu. */
export const respondToMatchDate = makeCallable<
  RespondToMatchDatePayload,
  { success: boolean; message: string }
>('respondToMatchDate')

// ─── admin (Radar Wyników) ──────────────────────────────────────────────────

export interface ApproveResultPayload {
  matchId: string
  sourcePath: string // 'schedule' | 'cup/schedule'
  finalScore1: number
  finalScore2: number
  finalLegs1?: number
  finalLegs2?: number
  p1Stats: Record<string, unknown>
  p2Stats: Record<string, unknown>
}

export const approveMatchResult = makeCallable<
  ApproveResultPayload,
  { success: boolean; message: string }
>('approveMatchResult')

export interface RejectResultPayload {
  matchId: string
  sourcePath: string
  pendingData: Record<string, unknown>
}

export const rejectMatchResult = makeCallable<
  RejectResultPayload,
  { success: boolean; message: string }
>('rejectMatchResult')

/** Zatwierdzenie zgłoszonego protokołu (`approveMatchResult`). */
export const apiApproveMatch = approveMatchResult

/** Odrzucenie zgłoszonego protokołu (`rejectMatchResult`). */
export const apiRejectMatch = rejectMatchResult

// ─── admin (Weryfikacja Graczy) ────────────────────────────────────────────────

export interface VerifyPlayerFeaturePayload {
  playerId: string
  feature: 'avg' | 'cam' | 'all' | 'manual'
  action?: 'approve' | 'reject'
  declaredAvg?: number
}

export const verifyPlayerFeature = makeCallable<
  VerifyPlayerFeaturePayload,
  { success: boolean; message: string }
>('verifyPlayerFeature')

export interface DeletePlayerPayload {
  playerId: string
}

export const deletePlayerDefinitively = makeCallable<
  DeletePlayerPayload,
  { success: boolean; message: string }
>('deletePlayerDefinitively')

/** Twardo usuwa gracza i jego osiągnięcia (`deletePlayerDefinitively`). */
export const apiDeletePlayer = deletePlayerDefinitively

// ─── verifyPlayer (flaga weryfikacji konta) ─────────────────────────────────

export interface VerifyPlayerPayload {
  playerId: string
  verified?: boolean
}

export interface VerifyPlayerResponse {
  ok: boolean
  playerId: string
}

/** Ustawia flagę `verified` na profilu gracza (`verifyPlayer`). */
export const verifyPlayer = makeCallable<
  VerifyPlayerPayload,
  VerifyPlayerResponse
>('verifyPlayer')

export const apiVerifyPlayer = verifyPlayer

// ─── admin (Zarządzanie Aktywnymi Graczami) ──────────────────────────────────

export interface AssignPlayerDivPayload {
  playerId: string
  division: string
}

export const assignPlayerToDivision = makeCallable<
  AssignPlayerDivPayload,
  { success: boolean; message: string }
>('assignPlayerToDivision')

export interface KickPlayerPayload {
  playerId: string
  walkoverScore: number
  isCup: boolean
}

export const kickPlayer = makeCallable<
  KickPlayerPayload,
  { success: boolean; message: string }
>('kickPlayer')

export interface ReplacePlayerPayload {
  oldPlayerId: string
  newPlayerId: string
  isCup: boolean
  oldPlayerDiv?: string
}

export const replacePlayer = makeCallable<
  ReplacePlayerPayload,
  { success: boolean; message: string }
>('replacePlayer')

export const restoreHeldPlayer = makeCallable<
  { playerId: string },
  { success: boolean; message: string }
>('restoreHeldPlayer')

export const eraseHeldPlayer = makeCallable<
  { playerId: string },
  { success: boolean; message: string }
>('eraseHeldPlayer')

// ─── admin (Kolejka Wyjątków) ──────────────────────────────────────────────

export interface HandleExceptionPayload {
  matchId: string
  isCup: boolean
  action: 'approve' | 'reject'
}

export const handleExceptionRequest = makeCallable<
  HandleExceptionPayload,
  { success: boolean; message: string }
>('handleExceptionRequest')

// ─── admin (Struktura Ligi i Masowy Przydział) ────────────────────────────────

export interface SaveLeagueLevelPayload {
  level: string
  groups: number
  promo: number
  playoffs: number
  releg: number
  playersLimit: number
}

export const saveLeagueLevel = makeCallable<
  SaveLeagueLevelPayload,
  { success: boolean; message: string }
>('saveLeagueLevel')

export interface DeleteLeagueLevelPayload { level: string }

export const deleteLeagueLevel = makeCallable<
  DeleteLeagueLevelPayload,
  { success: boolean; message: string }
>('deleteLeagueLevel')

export interface MassAssignPayload {
  playerIds: string[]
  targetDiv: string
}

export const massAssignPlayers = makeCallable<
  MassAssignPayload,
  { success: boolean; message: string }
>('massAssignPlayers')

export interface SaveGroupDrawDraftPayload {
  level: string
  mode: 'pots' | 'open'
  groupCount: number
  pots: string[][]
  pool: string[]
  updatedAt: number
}

/** Zapisany układ koszyków. Czyta go funkcja admina, nie nasłuch reguł RTDB. */
export const loadGroupDrawDrafts = makeCallable<
  Record<string, never>,
  { drafts: unknown }
>('loadGroupDrawDrafts')

/** Układ koszyków albo puli, edytowalny do startu losowania. */
export const saveGroupDrawDraft = makeCallable<
  SaveGroupDrawDraftPayload,
  { success: boolean; message: string }
>('saveGroupDrawDraft')

export interface SaveNextSeasonDrawPayload {
  level: string
  groupCount: number
  groups: { letter: string; playerIds: string[] }[]
}

/** Wylosowane grupy na kolejny sezon. Bieżąca dywizja zostaje, dopóki sezon ma mecze. */
export const saveNextSeasonGroupDraw = makeCallable<
  SaveNextSeasonDrawPayload,
  { success: boolean; message: string; appliedNow?: boolean }
>('saveNextSeasonGroupDraw')

// ─── submitMatchResult (Zgłaszanie wyniku przez gracza) ──────────────────────

export interface SubmitMatchResultPayload {
  matchId: string
  isCup: boolean
  score1: number
  score2: number
  legs1?: number
  legs2?: number
  p1Stats?: Record<string, unknown>
  p2Stats?: Record<string, unknown>
  screenUrl1: string
  screenUrl2?: string
  isDivisionZero?: boolean
}

/** Gracz wysyła wynik meczu ze screenami (status: pending_result). */
export const submitMatchResult = makeCallable<
  SubmitMatchResultPayload,
  { success: boolean; message: string }
>('submitMatchResult')

// ─── submitPollVote (Ankiety) ──────────────────────────────────────────────────

export interface SubmitPollVotePayload {
  pollId: string
  optionKey: string
}

/** Głosowanie w ankiecie – zabezpieczone przez Cloud Function (OWASP). */
export const submitPollVote = makeCallable<
  SubmitPollVotePayload,
  { success: boolean; message: string }
>('submitPollVote')

// ─── adminSaveMatchResult (Ręczny Protokół Meczowy) ──────────────────────────

export interface AdminSaveMatchPayload {
  matchId: string
  isCupMatch: boolean
  isDivisionZero?: boolean
  s1: number
  s2: number
  l1?: number
  l2?: number
  p1Stats: Record<string, unknown>
  p2Stats: Record<string, unknown>
}

/** Admin ręcznie edytuje/zapisuje wynik meczu (z walidacją statsów). */
export const adminSaveMatchResult = makeCallable<
  AdminSaveMatchPayload,
  { success: boolean; message: string }
>('adminSaveMatchResult')

/** Ręczny zapis protokołu przez admina (`adminSaveMatchResult`). */
export const apiAdminSaveMatch = adminSaveMatchResult

// ─── addSinglePlayer (Dodawanie nowego gracza przez Admina) ──────────────────

export interface AddSinglePlayerPayload {
  firstName: string
  lastName: string
  nick?: string
  div?: string
}

export const addSinglePlayer = makeCallable<
  AddSinglePlayerPayload,
  { success: boolean; message: string }
>('addSinglePlayer')

// ─── deletePlayerAdmin (Usuwanie gracza przez Admina) ──────────────────────

export interface DeletePlayerAdminPayload {
  playerId: string
}

export const deletePlayerAdmin = makeCallable<
  DeletePlayerAdminPayload,
  { success: boolean; message: string }
>('deletePlayerAdmin')

// ─── generateLeagueSchedule (Round-Robin calej ligi) ────────────────────────

export interface GenerateLeagueScheduleResult {
  success: boolean
  message: string
  matches: number
  divisions: number
}

const callGenerateLeagueSchedule = makeCallable<
  { withRematches: boolean },
  GenerateLeagueScheduleResult
>('generateLeagueSchedule')

/** Generuje terminarz Round-Robin. `withRematches` dokleja kolejki rewanżowe. */
export function apiGenerateLeagueSchedule(withRematches: boolean) {
  return callGenerateLeagueSchedule({ withRematches })
}

// ─── saveNewsAdmin (Zarządzanie Newsami) ─────

export interface SaveNewsAdminPayload {
  id?: string
  title: string
  content: string
  imageUrl?: string
}

export const saveNewsAdmin = makeCallable<
  SaveNewsAdminPayload,
  { success: boolean; message: string }
>('saveNewsAdmin')

export interface DeleteNewsAdminPayload { id: string }

export const deleteNewsAdmin = makeCallable<
  DeleteNewsAdminPayload,
  { success: boolean; message: string }
>('deleteNewsAdmin')

// ─── updateGlobalSettings (Ustawienia Globalne Ligi) ─

export interface UpdateGlobalSettingsPayload {
  startDate?: string
  enrollmentEndDate?: string
  currentSeason?: number
}

export const updateGlobalSettings = makeCallable<
  UpdateGlobalSettingsPayload,
  { success: boolean; message: string }
>('updateGlobalSettings')

// ─── forceMatchDateAdmin (Boska Interwencja) ─

export interface ForceMatchDatePayload {
  matchId: string
  isCup: boolean
  scope?: 'league' | 'cup' | 'summer' | 'division0'
  date: string
  time: string
}

export const forceMatchDateAdmin = makeCallable<
  ForceMatchDatePayload,
  { success: boolean; message: string }
>('forceMatchDateAdmin')

// ─── archiveCurrentSeason (Archiwizacja Sezonu) ─

export const archiveCurrentSeason = makeCallable<
  Record<string, never>,
  { success: boolean; message: string }
>('archiveCurrentSeason')

/** Zamyka sezon: zapis na osobną instancję archiwum i reset bazy operacyjnej. */
export const apiArchiveCurrentSeason = archiveCurrentSeason

// ─── backfillArchiveTables (jednorazowe tabele archiwum) ─

export interface BackfillArchiveTablesPayload {
  /** `season_2` albo sam numer. Puste przelicza sezony bez węzła `tables`. */
  seasonKey?: string
}

export interface BackfillArchiveSeasonReport {
  seasonKey: string
  divisions: string[]
  rows: number
  matches: number
}

export interface BackfillArchiveTablesResult {
  success: boolean
  message: string
  source: 'archive' | 'operational'
  seasons: BackfillArchiveSeasonReport[]
}

/** Przelicza zamrożone tabele archiwum tym samym silnikiem co zamknięcie sezonu. */
export const apiBackfillArchiveTables = makeCallable<
  BackfillArchiveTablesPayload,
  BackfillArchiveTablesResult
>('backfillArchiveTables')

// ─── setCupStatusAdmin (Status Pucharu Ligi) ────────────────────────────────

export interface SetCupStatusPayload {
  status: string
}

/** Admin zmienia status Pucharu Ligi (registration/groups/knockout/completed). */
export const setCupStatusAdmin = makeCallable<
  SetCupStatusPayload,
  { success: boolean; message: string }
>('setCupStatusAdmin')

// ─── generateCupGroupStage (równe grupy o zadanej liczebności) ──────────────

export interface GenerateCupGroupStagePayload {
  numberOfGroups: number
  playersPerGroup: number
}

export interface GenerateCupGroupStageResult {
  success: boolean
  message: string
  matches: number
  groups: string
}

const callGenerateCupGroupStage = makeCallable<
  GenerateCupGroupStagePayload,
  GenerateCupGroupStageResult
>('generateCupGroupStage')

/** Losuje równe grupy o zadanej liczebności. Awans ustala się później, przy drabince. */
export function apiGenerateCupGroups(
  numberOfGroups: number,
  playersPerGroup: number,
) {
  return callGenerateCupGroupStage({ numberOfGroups, playersPerGroup })
}

// ─── generateCupKnockoutStage (drabinka; awans z żądania) ───────────────────

export interface GenerateCupKnockoutStagePayload {
  advancingPerGroup: number
  luckyLosers: number
}

export interface GenerateCupKnockoutStageResult {
  success: boolean
  message: string
  qualified: number
  matches: number
  totalRounds: number
}

/** Drabinka KO. Awans i lucky losers przychodzą z żądania, nie z losowania grup. */
export const generateCupKnockoutStage = makeCallable<
  GenerateCupKnockoutStagePayload,
  GenerateCupKnockoutStageResult
>('generateCupKnockoutStage')

/** Drabinka KO z podaną liczbą awansujących i lucky losers. */
export function apiGenerateCupKnockout(advancingPerGroup: number, luckyLosers: number) {
  return generateCupKnockoutStage({ advancingPerGroup, luckyLosers })
}

// ─── setDoubleWalkoverAdmin (Obustronny Walkower 0:0) ───────────────────────

export interface SetDoubleWalkoverPayload {
  matchId: string
  isDivisionZero?: boolean
}

/** Admin zapisuje obustronny walkower 0:0 (liga lub puchar). */
export const setDoubleWalkoverAdmin = makeCallable<
  SetDoubleWalkoverPayload,
  { success: boolean; message: string }
>('setDoubleWalkoverAdmin')

export interface AwardCupWalkoverPayload {
  matchId: string
  walkoverPlayerId: string
  /** Wygrane sety przy 0 dla rywala: 2, 3 albo 4. */
  walkoverScore: number
}

/** Walkover jednego gracza w meczu pucharowym. */
export const adminAwardCupWalkover = makeCallable<
  AwardCupWalkoverPayload,
  { success: boolean; message: string }
>('adminAwardCupWalkover')

export interface AdminSummerProtocolPayload {
  matchId: string
  action: 'result' | 'walkover' | 'double-walkover'
  score1?: number
  score2?: number
  walkoverPlayerId?: string
  /** Legi zwycięzcy przy walkoverze: 5 albo 6. */
  walkoverScore?: number
  p1Stats?: Record<string, unknown>
  p2Stats?: Record<string, unknown>
}

/** Ręczny protokół Ligi Lato. Zapis i tabela zostają w /summer_league. */
export const adminSaveSummerProtocol = makeCallable<
  AdminSummerProtocolPayload,
  { success: boolean; message: string }
>('adminSaveSummerProtocol')

// ─── awardWalkover (walkower jednego gracza, terminarz ligowy) ──────────────

export interface AwardWalkoverPayload {
  matchKey: string
  walkoverPlayerId: string
  /** Legi zwycięzcy: 5 albo 6. Rywal dostaje 0. */
  walkoverScore: number
  isDivisionZero?: boolean
}

export interface AwardWalkoverResponse {
  ok: boolean
  matchKey: string
  walkoverPlayerId: string
}

/**
 * Przyznaje walkover wskazanemu graczowi (`awardWalkover`).
 * Backend zamyka mecz w `schedule/{matchKey}` wybranym wynikiem 6:0 albo 5:0 i statusem `played`.
 */
export const awardWalkover = makeCallable<
  AwardWalkoverPayload,
  AwardWalkoverResponse
>('awardWalkover')

/** Przyznanie walkowera jednemu graczowi w meczu ligowym (`awardWalkover`). */
export const apiAwardWalkover = awardWalkover

// ─── backfillPlayerAchievements (jednorazowa migracja Gabloty) ───────────────

/**
 * Kopia `/achievements` → `/achievements_legacy`, potem czysta półka z historii meczów.
 * Konsola: `backfillPlayerAchievements({})` albo `runArcheologAdmin({})`.
 */
export const runArcheologAdmin = makeCallable<
  Record<string, never>,
  {
    success: boolean
    message: string
    players?: number
    legacyCreated?: boolean
    archivedSeasons?: number
  }
>('runArcheologAdmin')

export const backfillPlayerAchievements = makeCallable<
  Record<string, never>,
  {
    success: boolean
    message: string
    players?: number
    legacyCreated?: boolean
    archivedSeasons?: number
  }
>('backfillPlayerAchievements')

// ─── manageAdminEmails (Zarządzanie Uprawnieniami Admina) ────────────────────

export interface ManageAdminEmailsPayload {
  email: string
  action: 'add' | 'remove'
}

/** Admin dodaje lub usuwa adres e-mail z listy sędziów/adminów. */
export const manageAdminEmails = makeCallable<
  ManageAdminEmailsPayload,
  { success: boolean; message: string }
>('manageAdminEmails')

// ─── linkAdminProfile (Linkowanie Konta Admina do Profilu Gracza) ────────────

export interface LinkAdminProfilePayload {
  playerId: string
}

/** Admin łączy swoje konto Firebase z profilem gracza w lidze. */
export const linkAdminProfile = makeCallable<
  LinkAdminProfilePayload,
  { success: boolean; message: string }
>('linkAdminProfile')

// ─── generatePlayoffsAdmin (Generator Baraży) ────────────────────────────────

export interface PlayoffMatch {
  round: string | number
  p1Id: string
  p1Name: string
  p2Id: string
  p2Name: string
}

export interface GeneratePlayoffsPayload {
  target: string
  matches: PlayoffMatch[]
}

/** Admin generuje mecze barażowe (półfinały/finały). */
export const generatePlayoffsAdmin = makeCallable<
  GeneratePlayoffsPayload,
  { success: boolean; message: string }
>('generatePlayoffsAdmin')

/** Admin usuwa jeden błędnie wygenerowany mecz barażowy. Mecz ligowy zostaje. */
export const deletePlayoffMatchAdmin = makeCallable<
  { matchId: string },
  { success: boolean; message: string }
>('deletePlayoffMatchAdmin')

// ─── updateRules (Edycja Regulaminu) ───────────────────────────────────────

export interface UpdateRulesPayload {
  content: string
}

/** Admin aktualizuje treść regulaminu w RTDB (settings/rules). */
export const updateRules = makeCallable<
  UpdateRulesPayload,
  { success: boolean; message: string }
>('updateRules')

// ─── addPenalty (Kary dla graczy) ───────────────────────────────────────────

export interface AddPenaltyPayload {
  playerId: string
  points: number
  reason: string
}

export const addPenalty = makeCallable<
  AddPenaltyPayload,
  { success: boolean; message: string }
>('addPenalty')

// ─── removePenalty (cofnięcie wpisu z dziennika kar) ────────────────────────

export const apiRemovePenalty = makeCallable<
  { penaltyId: string },
  { success: boolean; message: string }
>('removePenalty')

// ─── sendPlayerNotification (Powiadomienia) ─────────────────────────────────

export interface SendNotificationPayload {
  playerId?: string
  playerIds?: string[]
  title: string
  message: string
}

export const sendPlayerNotification = makeCallable<
  SendNotificationPayload,
  { success: boolean; message: string; count?: number }
>('sendPlayerNotification')

// ─── generateSummerGroups (Generator Grup Letnich) ──────────────────────────

export interface GenerateSummerGroupsPayload {
  numberOfGroups: number
}

export const generateSummerGroups = makeCallable<
  GenerateSummerGroupsPayload,
  { success: boolean; message: string; groups?: Record<string, string[]> }
>('generateSummerGroups')

/**
 * Grupy i terminarz Ligi Lato.
 * Serwer czyta `/summer_league/participants`, zapisuje `group`, `schedule` i `standings`.
 */
export interface GenerateSummerSchedulePayload {
  numberOfGroups: number
}

export interface GenerateSummerScheduleResult {
  success: boolean
  message: string
  matchCount: number
  groups: Record<string, string[]>
}

export const generateSummerSchedule = makeCallable<
  GenerateSummerSchedulePayload,
  GenerateSummerScheduleResult
>('generateSummerSchedule')

export interface RemoveSummerLeaguePlayerPayload {
  uid: string
}

export const removeSummerLeaguePlayer = makeCallable<
  RemoveSummerLeaguePlayerPayload,
  { success: boolean; message: string; removedMatches: number }
>('removeSummerLeaguePlayer')

export interface ReplaceSummerLeaguePlayerPayload {
  oldUid: string
  newUid: string
  newName: string
}

export const replaceSummerLeaguePlayer = makeCallable<
  ReplaceSummerLeaguePlayerPayload,
  { success: boolean; message: string; changedMatches: number }
>('replaceSummerLeaguePlayer')

// ─── updateSummerLeagueStatus / updateSocialStats / updateScheduleDates ────

export interface UpdateSummerLeagueStatusPayload {
  status: string
}

export const updateSummerLeagueStatus = makeCallable<
  UpdateSummerLeagueStatusPayload,
  { success: boolean; message: string }
>('updateSummerLeagueStatus')

export interface ManageSummerLeagueSettingsPayload {
  isActive?: boolean
  registrationOpen?: boolean
  seasonName?: string
  playersLimit?: number
}

export const manageSummerLeagueSettings = makeCallable<
  ManageSummerLeagueSettingsPayload,
  { success: boolean; message: string }
>('manageSummerLeagueSettings')

export interface UpdateSocialStatsPayload {
  facebook?: string | number
  tiktok?: string | number
  discord?: string | number
}

export const updateSocialStats = makeCallable<
  UpdateSocialStatsPayload,
  { success: boolean; message: string }
>('updateSocialStats')

export interface UpdateScheduleDatesPayload {
  signupStart?: string
  signupEnd?: string
  leagueStart?: string
  summerStart?: string
  /** 0 albo puste pole w panelu oznacza brak limitu. */
  signupLimit?: number
}

export const updateScheduleDates = makeCallable<
  UpdateScheduleDatesPayload,
  { success: boolean; message: string }
>('updateScheduleDates')

// ─── replacePlayerWithHistory (Podmiana z historia rund) ───────────────────

export interface ReplacePlayerWithHistoryPayload {
  oldPlayerId: string
  newPlayerId: string
  fromRound: number
  walkoverScore: number
}

export const replacePlayerWithHistory = makeCallable<
  ReplacePlayerWithHistoryPayload,
  { success: boolean; message: string; walkoverCount: number; cleanCount: number }
>('replacePlayerWithHistory')

// ─── Archiwum (REST, osobna instancja RTDB) ─────────────────────────────────

function envUrl(value: unknown): string {
  return typeof value === 'string' ? value.trim().replace(/\/+$/, '') : ''
}

/** Baza archiwum. W produkcji brak URL-a jest błędem, nie cichym odczytem bazy operacyjnej. */
function archiveRestBase(): string {
  const archive = envUrl(import.meta.env.VITE_ARCHIVE_DB_URL)
  if (archive) return archive
  if (import.meta.env.PROD) {
    throw new Error(
      'Brak VITE_ARCHIVE_DB_URL. Produkcyjny build nie czyta archiwum z bazy operacyjnej.',
    )
  }
  const operational = envUrl(import.meta.env.VITE_FIREBASE_DATABASE_URL)
  if (!operational) throw new Error('Brak adresu bazy archiwum.')
  return operational
}

async function archiveGet(path: string): Promise<unknown> {
  let response: Response
  try {
    response = await fetch(`${archiveRestBase()}${path}`, { cache: 'no-store' })
  } catch {
    throw new Error('Nie udało się połączyć z archiwum.')
  }
  if (response.status === 401 || response.status === 403) {
    throw new Error('Baza archiwum odmówiła odczytu.')
  }
  if (!response.ok) throw new Error('Nie udało się pobrać archiwum.')
  try {
    return await response.json()
  } catch {
    throw new Error('Nie udało się odczytać archiwum.')
  }
}

/** Numery sezonów z płytkiego indeksu `archive`, od najnowszego. */
export async function listArchiveSeasons(): Promise<number[]> {
  const data = await archiveGet('/archive.json?shallow=true')
  if (!data || typeof data !== 'object' || Array.isArray(data)) return []
  const seasons: number[] = []
  for (const key of Object.keys(data)) {
    const match = /^season_(\d+)$/.exec(key)
    const season = match?.[1] ? Number(match[1]) : Number.NaN
    if (Number.isInteger(season) && season > 0) seasons.push(season)
  }
  seasons.sort((a, b) => b - a)
  return seasons
}

/** Pełny węzeł jednego sezonu. `null`, gdy klucz istnieje, ale nie ma treści. */
export async function fetchArchiveSeason(season: number): Promise<unknown> {
  if (!Number.isInteger(season) || season <= 0) throw new Error('Niepoprawny numer sezonu.')
  return archiveGet(`/archive/season_${season}.json`)
}

/** Terminarz i puchar sezonu archiwum — bez tabel, gabloty i pełnego payloadu. */
export async function fetchArchiveSeasonMatches(season: number): Promise<{
  schedule: unknown
  cup: unknown
}> {
  if (!Number.isInteger(season) || season <= 0) throw new Error('Niepoprawny numer sezonu.')
  const [schedule, cup] = await Promise.all([
    archiveGet(`/archive/season_${season}/schedule.json`),
    archiveGet(`/archive/season_${season}/cup.json`),
  ])
  return { schedule, cup }
}

// ─── getSocialStats (Statystyki Social Media) ─────────────────────────────────

export interface SocialStats {
  discord: string
  tiktok: string
  facebook: string
}

const SOCIAL_EMPTY = 'Brak danych'

function socialLabel(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed) return trimmed
  }
  return SOCIAL_EMPTY
}

/** Normalizuje węzeł `settings/socialStats` do trzech etykiet na kafelku. */
export function normalizeSocialStats(value: unknown): SocialStats {
  const row = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  return {
    discord: socialLabel(row.discord),
    tiktok: socialLabel(row.tiktok),
    facebook: socialLabel(row.facebook),
  }
}

/**
 * Pobiera statystyki społeczności (Discord, TikTok, Facebook) z RTDB.
 * Ścieżka: settings/socialStats
 */
export const getSocialStats = async (): Promise<SocialStats> => {
  const snap = await get(ref(getDatabaseClient(), 'settings/socialStats'))
  return normalizeSocialStats(snap.val())
}

/** Nasłuch `settings/socialStats`. Zwraca funkcję zdejmującą listener. */
export function subscribeSocialStats(
  onData: (stats: SocialStats) => void,
  onError?: (error: Error) => void,
): () => void {
  return onValue(
    ref(getDatabaseClient(), 'settings/socialStats'),
    (snap) => onData(normalizeSocialStats(snap.val())),
    (error) => onError?.(error),
  )
}
