<script setup lang="ts">
import { computed, ref, onMounted } from 'vue'
import { ref as dbRef, get } from 'firebase/database'
import { getAuthClient, getDatabaseClient } from '@/services/firebase'
import PlayerCardModal from '@/components/player/PlayerCardModal.vue'
import { officialLeagueStats } from '@/utils/leagueDpi'
import { isDivisionZero } from '@/utils/divisions'
import { publicStoredName, publicSurnameLabel } from '@/utils/playerName'

/**
 * Podstrona „Rankingi” – Top 10 w 7 kategoriach.
 *
 * Liga i Puchar Ligi biorą protokoły z /schedule i /cup/schedule.
 * Liga Lato jest osobnym zakresem, jak puchar: tylko /summer_league, bez DPI.
 * Power Ranking bierze wyłącznie zatwierdzone mecze ligowe z silnika DPI.
 */

/* ------------------------------------------------------------------ *
 *  Modele danych
 * ------------------------------------------------------------------ */

/** Identyfikator zakładki: „ALL”, „CUP”, „SUMMER” albo id dywizji. */
type TabId = 'ALL' | 'CUP' | 'SUMMER' | 'D0' | string

/** Surowy rekord meczu (liga lub puchar). */
interface RawMatch {
  div?: string
  group?: string
  round?: string | number
  p1Id?: string
  p2Id?: string
  p1Name?: string
  p2Name?: string
  p1Stats?: Record<string, unknown>
  p2Stats?: Record<string, unknown>
  score1?: number | string
  score2?: number | string
  status?: string
  isDoubleWO?: boolean
}

/** Zagregowane statystyki zawodnika wyliczone z meczów. */
interface AggregatedStats {
  avgSum: number
  avgCount: number
  bestAvg: number
  bestAvgOpp: string
  totalMax: number
  bestFinish: number
  bestShort: number
  doublesHit: number
  doublesAttempts: number
}

/** Ostateczny rekord statystyk (taki sam kształt jak stary mock). */
interface PlayerStats {
  realAvg: number
  bestAvg: number
  bestAvgOpp: string
  max: number
  hf: number
  sl: number
  dpi: number
  doublesPct: number
}

/** Surowy zawodnik. */
interface Player {
  id: string
  uid?: string
  div: string
  group?: string
  firstName: string
  lastName: string
}

/** Pojedynczy wiersz listy rankingowej. */
interface RankingItem {
  id: string
  name: string
  val: number
  info: string
}

/** Sekcja rankingowa (karta Bento). */
interface RankingList {
  id: string
  icon: string
  title: string
  isPct: boolean
  highlight: boolean
  items: RankingItem[]
}

/** Zakładka / filtr. */
interface DivisionTab {
  id: string
  label: string
}

type FormResult = 'W' | 'D' | 'L' | 'N'

interface ModalPlayer extends Player {
  st: {
    m: number
    w: number
    d: number
    l: number
    lw: number
    ll: number
    realAvg: number
    pts: number
    form: FormResult[]
    dpi?: number
    doublesPct?: number
  }
  checkout: number
  short: number
  max: number
}

/** Liga Lato trzyma „Imię Nazwisko”. Ranking pokazuje „Nazwisko Imię”, jak liga. */
function splitGivenName(name: string): { firstName: string; lastName: string } {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return { firstName: '', lastName: '' }
  if (parts.length === 1) return { firstName: '', lastName: parts[0] }
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') }
}

function surnameFirst(name: string): string {
  const stored = publicStoredName(name)
  if (stored === 'Nieznany zawodnik') return stored
  const { firstName, lastName } = splitGivenName(stored)
  return `${lastName} ${firstName}`.trim()
}

function parseSummerPlayers(raw: unknown): Player[] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return []
  const players: Player[] = []
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue
    const row = value as Record<string, unknown>
    const stored = typeof row.name === 'string' ? row.name : ''
    const { firstName, lastName } = splitGivenName(stored)
    const group = typeof row.group === 'string' ? row.group.trim() : ''
    const uid = typeof row.uid === 'string' && row.uid.trim() ? row.uid.trim() : id
    players.push({
      id,
      uid,
      div: group ? `GR ${group}` : 'LATO',
      group: group || undefined,
      firstName,
      lastName,
    })
  }
  return players
}

/* ------------------------------------------------------------------ *
 *  Stan ładowania i surowe dane z RTDB
 * ------------------------------------------------------------------ */

const loading = ref(true)
const error = ref<string | null>(null)

const allPlayers = ref<Player[]>([])
const scheduleData = ref<Record<string, RawMatch>>({})
const cupScheduleData = ref<Record<string, RawMatch>>({})
const summerScheduleData = ref<Record<string, RawMatch>>({})
const summerPlayers = ref<Player[]>([])
/** Odczyt /summer_league wymaga logowania. Gość widzi zakładkę, ale bez liczb. */
const summerLocked = ref(false)
const zeroScheduleData = ref<Record<string, RawMatch>>({})
const divisions = ref<DivisionTab[]>([])

onMounted(async () => {
  try {
    const db = getDatabaseClient()
    const auth = getAuthClient()
    const summerTask = (async () => {
      try {
        await auth.authStateReady()
        if (!auth.currentUser) {
          summerLocked.value = true
          return
        }
        const [scheduleSnap, participantsSnap] = await Promise.all([
          get(dbRef(db, '/summer_league/schedule')),
          get(dbRef(db, '/summer_league/participants')),
        ])
        summerScheduleData.value = (scheduleSnap.val() || {}) as Record<string, RawMatch>
        summerPlayers.value = parseSummerPlayers(participantsSnap.val())
      } catch (summerError: unknown) {
        console.warn('[RankingsView] Liga Lato:', summerError)
        summerLocked.value = true
      }
    })()
    const leagueReads = Promise.all([
      get(dbRef(db, '/players')),
      get(dbRef(db, '/schedule')),
      get(dbRef(db, '/cup/schedule')),
      get(dbRef(db, '/settings/leagueStructure')),
    ])
    await summerTask
    const [playersSnap, scheduleSnap, cupSnap, structureSnap] = await leagueReads
    const rawPlayers = (playersSnap.val() || {}) as Record<string, any>
    allPlayers.value = Object.entries(rawPlayers).map(([id, data]) => ({
      id,
      uid: typeof data.uid === 'string' ? data.uid : undefined,
      div: String(data.div ?? ''),
      group: data.group ? String(data.group) : undefined,
      firstName: String(data.firstName ?? ''),
      lastName: String(data.lastName ?? ''),
    }))
    scheduleData.value = (scheduleSnap.val() || {}) as Record<string, RawMatch>
    cupScheduleData.value = (cupSnap.val() || {}) as Record<string, RawMatch>
    const structure = (structureSnap.val() || {}) as Record<string, { name?: string }>
    const divTabs: DivisionTab[] = []
    for (const [key, val] of Object.entries(structure)) {
      if (val && typeof val === 'object' && key !== '0' && !/poczekalnia/i.test(key) && !isDivisionZero(key)) {
        divTabs.push({ id: key, label: val.name || key })
      }
    }
    if (divTabs.length > 0) divisions.value = divTabs
    try {
      const zeroSnap = await get(dbRef(db, '/division0/schedule'))
      zeroScheduleData.value = (zeroSnap.val() || {}) as Record<string, RawMatch>
    } catch (zeroError: unknown) {
      console.warn('[RankingsView] Dywizja 0:', zeroError)
      zeroScheduleData.value = {}
    }
  } catch (e: any) {
    error.value = e.message || 'Błąd pobierania danych'
  } finally {
    loading.value = false
  }
})

/* ------------------------------------------------------------------ *
 *  Filtry
 * ------------------------------------------------------------------ */

const activeTab = ref<TabId>('ALL')
const activeGroup = ref<string | null>(null)

const isAllActive = computed(() => activeTab.value === 'ALL')
const isCupActive = computed(() => activeTab.value === 'CUP')
const isSummerActive = computed(() => activeTab.value === 'SUMMER')
const isZeroActive = computed(() => activeTab.value === 'D0')

const themeAccentText = computed(() => {
  if (isCupActive.value) return 'text-purple-400'
  if (isSummerActive.value) return 'text-amber-400'
  if (isZeroActive.value) return 'text-sky-400'
  return 'text-accent'
})

const scopeEyebrow = computed(() => {
  if (isCupActive.value) return 'Puchar Ligi'
  if (isSummerActive.value) return 'Liga Lato'
  if (isZeroActive.value) return 'Dywizja 0'
  return 'Statystyki ligowe'
})

/** Parsowanie wartości numerycznej ze statystyk (może być string). */
const parseNum = (v: unknown): number => {
  if (typeof v === 'number') return v
  if (typeof v === 'string') {
    const n = parseFloat(v)
    return isNaN(n) ? 0 : n
  }
  return 0
}

/* ------------------------------------------------------------------ *
 *  Obliczanie statystyk z meczów
 * ------------------------------------------------------------------ */

const leagueEngine = computed(() => officialLeagueStats(
  allPlayers.value.map((player) => ({
    id: player.id,
    firstName: player.firstName,
    lastName: player.lastName,
    div: player.div,
  })),
  scheduleData.value,
))

const statsMap = computed<Record<string, PlayerStats>>(() => {
  const acc: Record<string, AggregatedStats> = {}

  const ensure = (id: string) => {
    if (!acc[id]) {
      acc[id] = {
        avgSum: 0, avgCount: 0, bestAvg: 0, bestAvgOpp: '',
        totalMax: 0, bestFinish: 0, bestShort: 999,
        doublesHit: 0, doublesAttempts: 0,
      }
    }
    return acc[id]
  }

  const processPlayer = (
    playerId: string,
    opponentName: string,
    stats: Record<string, unknown> | undefined,
  ) => {
    if (!playerId || !stats) return
    const s = ensure(playerId)
    const avg = parseNum(stats.avg)
    const max = parseNum(stats.max)
    const hf = parseNum(stats.hf)
    const sl = parseNum(stats.sl)
    const da = parseNum(stats.da)

    if (avg > 0) {
      s.avgSum += avg
      s.avgCount++
      if (avg > s.bestAvg) {
        s.bestAvg = avg
        s.bestAvgOpp = opponentName
      }
    }
    if (max > 0) s.totalMax += max
    if (hf > 0 && hf > s.bestFinish) s.bestFinish = hf
    if (sl > 0 && sl < s.bestShort) s.bestShort = sl
    if (da > 0) {
      s.doublesAttempts += Math.round(da)
      s.doublesHit += Math.round(da * 0.4)
    }
  }

  if (isSummerActive.value) {
    const alias = new Map<string, string>()
    for (const player of summerPlayers.value) {
      alias.set(player.id, player.id)
      if (player.uid) alias.set(player.uid, player.id)
    }
    for (const player of allPlayers.value) {
      if (!player.uid) continue
      const canonical = alias.get(player.uid)
      if (canonical) alias.set(player.id, canonical)
    }
    const summerMatches = Object.values(summerScheduleData.value) as RawMatch[]
    for (const m of summerMatches) {
      if (!m.p1Stats && !m.p2Stats) continue
      const left = alias.get(m.p1Id || '') || m.p1Id || ''
      const right = alias.get(m.p2Id || '') || m.p2Id || ''
      processPlayer(left, surnameFirst(m.p2Name || ''), m.p1Stats as Record<string, unknown> | undefined)
      processPlayer(right, surnameFirst(m.p1Name || ''), m.p2Stats as Record<string, unknown> | undefined)
    }
  } else if (isZeroActive.value) {
    for (const match of Object.values(zeroScheduleData.value) as RawMatch[]) {
      const status = String(match.status ?? '').trim().toLowerCase()
      if (status !== 'played' && status !== 'approved') continue
      if (!match.p1Stats && !match.p2Stats) continue
      processPlayer(match.p1Id || '', match.p2Name || '', match.p1Stats as Record<string, unknown> | undefined)
      processPlayer(match.p2Id || '', match.p1Name || '', match.p2Stats as Record<string, unknown> | undefined)
    }
  } else if (isCupActive.value) {
    const cupMatches = Object.values(cupScheduleData.value) as RawMatch[]
    for (const m of cupMatches) {
      if (!m.p1Stats && !m.p2Stats) continue
      processPlayer(m.p1Id || '', m.p2Name || '', m.p1Stats as Record<string, unknown> | undefined)
      processPlayer(m.p2Id || '', m.p1Name || '', m.p2Stats as Record<string, unknown> | undefined)
    }
  } else {
    const scope = activeScope.value
    const leagueMatches = Object.values(scheduleData.value) as RawMatch[]
    for (const m of leagueMatches) {
      if (isDivisionZero(m.div)) continue
      if (!m.p1Stats && !m.p2Stats) continue
      if (scope !== 'ALL') {
        const mDiv = (m.div || '').toUpperCase()
        const scopeNum = extractDivNumber(scope)
        const mDivNum = extractDivNumber(mDiv)
        if (scopeNum && mDivNum === scopeNum) {
          // Pasuje po numerze dywizji – kontynuuj
        } else if (mDiv === scope.toUpperCase()) {
          // Pasuje dokładnie
        } else {
          continue
        }
      }
      processPlayer(m.p1Id || '', m.p2Name || '', m.p1Stats as Record<string, unknown> | undefined)
      processPlayer(m.p2Id || '', m.p1Name || '', m.p2Stats as Record<string, unknown> | undefined)
    }
  }

  const result: Record<string, PlayerStats> = {}
  for (const [id, s] of Object.entries(acc)) {
    const realAvg = s.avgCount > 0 ? s.avgSum / s.avgCount : 0
    const doublesPct = s.doublesAttempts > 0
      ? (s.doublesHit / s.doublesAttempts) * 100
      : 0

    result[id] = {
      realAvg: Math.round(realAvg * 100) / 100,
      bestAvg: Math.round(s.bestAvg * 100) / 100,
      bestAvgOpp: s.bestAvgOpp,
      max: s.totalMax,
      hf: s.bestFinish,
      sl: s.bestShort < 999 ? s.bestShort : 0,
      dpi: isZeroActive.value || isCupActive.value || isSummerActive.value ? 0 : (leagueEngine.value[id]?.dpi ?? 0),
      doublesPct: Math.round(doublesPct * 10) / 10,
    }
  }
  return result
})
/* ------------------------------------------------------------------ *
 *  Filtrowanie zawodników
 * ------------------------------------------------------------------ */

/** „DYWIZJA 2 GR A”, a bez grupy samo „DYWIZJA 1”. */
const formatDivisionLabel = (player: Player): string => {
  const div = player.div || ''
  const number = (div.match(/(\d+)/) || [])[1] || ''
  const embedded = div.match(/GRUPA\s+([A-Z0-9]+)/i)?.[1] || ''
  const group = (player.group || embedded).trim().toUpperCase().replace(/^(?:GRUPA|GR)\s+/i, '')
  if (!number) {
    if (group) return `LIGA LATO GR ${group}`
    return /^lato$/i.test(div) ? 'LIGA LATO' : div.toUpperCase()
  }
  return group ? `DYWIZJA ${number} GR ${group}` : `DYWIZJA ${number}`
}

const divisionPlayers = computed<Player[]>(() => {
  const scope = activeScope.value
  if (scope === 'D0') return allPlayers.value.filter((player) => isDivisionZero(player.div))
  if (scope === 'CUP') return allPlayers.value
  if (scope === 'ALL') return allPlayers.value.filter((player) => !isDivisionZero(player.div))
  if (scope === 'SUMMER') return summerPlayers.value
  // Dopasuj graczy do konkretnej dywizji (z opcjonalną grupą)
  return allPlayers.value.filter((p) => {
    const pDivNorm = (p.div || '').replace(/DYWIZJA/gi, '').trim().toUpperCase()
    // Jeśli mamy aktywną grupę, filtruj też po polu group gracza
    if (activeGroup.value) {
      const groupMatch = (p.group || '').toUpperCase() === activeGroup.value.toUpperCase()
      if (!groupMatch) return false
    }
    // Porównaj z numerem wybranej dywizji
    const scopeNum = extractDivNumber(scope)
    const playerNum = extractDivNumber(pDivNorm)
    // Gracz pasuje do dywizji, jeśli numery się zgadzają
    // lub pełny ID pasuje (fallback dla niestandardowych formatów)
    if (scopeNum && playerNum === scopeNum) return true
    return pDivNorm === scope.toUpperCase()
  })
})

const filteredPlayers = computed<Player[]>(() => {
  return divisionPlayers.value
})

/* ------------------------------------------------------------------ *
 *  Budowanie 7 list rankingowych
 * ------------------------------------------------------------------ */

const rankingRows = computed(() => {
  const rows = {
    avg: [] as RankingItem[],
    bestAvg: [] as RankingItem[],
    max: [] as RankingItem[],
    finish: [] as RankingItem[],
    short: [] as RankingItem[],
    doubles: [] as RankingItem[],
    dpi: [] as RankingItem[],
  }

  filteredPlayers.value.forEach((p) => {
    const st = statsMap.value[p.id]
    if (!st) return
    const name = publicSurnameLabel(p.firstName, p.lastName)
    const divLabel = formatDivisionLabel(p)

    if (st.realAvg > 0) rows.avg.push({ id: p.id, name, val: st.realAvg, info: divLabel })
    if (st.bestAvg > 0) rows.bestAvg.push({ id: p.id, name, val: st.bestAvg, info: divLabel })
    if (st.max > 0) rows.max.push({ id: p.id, name, val: st.max, info: divLabel })
    if (st.hf > 0) rows.finish.push({ id: p.id, name, val: st.hf, info: divLabel })
    if (st.sl > 0) rows.short.push({ id: p.id, name, val: st.sl, info: divLabel })
    if (st.doublesPct > 0) rows.doubles.push({ id: p.id, name, val: st.doublesPct, info: divLabel })
    if (st.dpi > 0) rows.dpi.push({ id: p.id, name, val: st.dpi, info: divLabel })
  })

  return rows
})

const sortTop = (data: RankingItem[], isAsc: boolean): RankingItem[] =>
  [...data].sort((a, b) => (isAsc ? a.val - b.val : b.val - a.val)).slice(0, 10)

const rankingLists = computed<RankingList[]>(() => [
  { id: 'dpi', icon: '👑', title: 'Power Ranking', isPct: false, highlight: true, items: sortTop(rankingRows.value.dpi, false) },
  { id: 'avg', icon: '🎯', title: 'Średnia meczowa', isPct: false, highlight: false, items: sortTop(rankingRows.value.avg, false) },
  { id: 'max', icon: '🔥', title: 'Maksy 180', isPct: false, highlight: false, items: sortTop(rankingRows.value.max, false) },
  { id: 'bestAvg', icon: '🚀', title: 'Najwyższa średnia w meczu', isPct: false, highlight: false, items: sortTop(rankingRows.value.bestAvg, false) },
  { id: 'finish', icon: '💥', title: 'Najwyższy checkout', isPct: false, highlight: false, items: sortTop(rankingRows.value.finish, false) },
  { id: 'short', icon: '⚡', title: 'Najszybszy leg', isPct: false, highlight: false, items: sortTop(rankingRows.value.short, true) },
  { id: 'doubles', icon: '🟢', title: 'Skuteczność dablów', isPct: true, highlight: false, items: sortTop(rankingRows.value.doubles, false) },
])

const visibleLists = computed<RankingList[]>(() =>
  rankingLists.value.filter((list) => list.id !== 'dpi' || (!isCupActive.value && !isSummerActive.value && !isZeroActive.value)),
)

/** Od md pierwszy rząd ma 3 kafle, drugi 4. Bez Power Rankingu zostają dwa rzędy po 3. */
const tileSpan = (index: number): string => {
  if (visibleLists.value.length === 7) return index < 3 ? 'md:col-span-4' : 'md:col-span-3'
  return 'md:col-span-4'
}

const formatVal = (item: RankingItem, isPct: boolean): string => {
  const displayVal = item.val.toFixed(Number.isInteger(item.val) && !isPct ? 0 : 2)
  return isPct ? `${displayVal}%` : displayVal
}

/* ------------------------------------------------------------------ *
 *  Zakładki – dwupoziomowa nawigacja: Dywizja → Grupa
 * ------------------------------------------------------------------ */

/** Wyodrębnia numer głównej dywizji z identyfikatora (np. "DYWIZJA 2 GRUPA A" → "2"). */
const extractDivNumber = (divId: string): string => {
  const match = String(divId).match(/(\d+)/)
  return match ? match[1] : ''
}

/** Wyodrębnia literę grupy z identyfikatora (np. "DYWIZJA 2 GRUPA A" → "A"). */
const extractGroupLetter = (divId: string): string | null => {
  const match = String(divId).match(/GRUPA\s+([A-Z]+)/i)
  return match ? match[1].toUpperCase() : null
}

/** Główne dywizje (unikalne numery) – pierwszy rząd przycisków. */
const mainDivisions = computed<{ id: string; label: string }[]>(() => {
  const nums = new Set<string>()
  divisions.value.forEach((d) => {
    const n = extractDivNumber(d.id)
    if (n && n !== '0') nums.add(n)
  })
  return [...nums].sort((a, b) => parseInt(a) - parseInt(b)).map((n) => ({
    id: n,
    label: `D${n}`,
  }))
})

const selectedDivision = ref<string>('')

/** Grupy dostępne w ramach aktualnie wybranej dywizji głównej. */
const availableGroupsForDivision = computed<{ id: string; label: string }[]>(() => {
  if (!selectedDivision.value) return []
  const groups = new Set<string>()
  // Zbieramy wszystkie wpisy w divisions, które pasują do wybranej dywizji
  divisions.value.forEach((d) => {
    const n = extractDivNumber(d.id)
    if (n === selectedDivision.value) {
      const g = extractGroupLetter(d.id)
      if (g) groups.add(g)
    }
  })
  // Również z danych graczy – jeśli dywizja ma grupy w polu group
  allPlayers.value.forEach((p) => {
    const pDiv = (p.div || '').replace(/DYWIZJA/gi, '').trim()
    const n = extractDivNumber(pDiv)
    if (n === selectedDivision.value && p.group) {
      groups.add(p.group.toUpperCase())
    }
  })
  return [...groups].sort().map((g) => ({ id: g, label: `Grupa ${g}` }))
})

/** Zbuduj pełne ID dywizji do filtrowania (np. "DYWIZJA 2 GRUPA A" lub "DYWIZJA 2"). */
const resolvedDivisionId = computed<string>(() => {
  if (!selectedDivision.value) return ''
  const groupId = activeGroup.value
  if (groupId) {
    const fullId = `DYWIZJA ${selectedDivision.value} GRUPA ${groupId}`
    // Sprawdź, czy taki wpis istnieje w divisions
    const found = divisions.value.find((d) => d.id.toUpperCase() === fullId.toUpperCase())
    if (found) return found.id
    return fullId
  }
  // Bez grupy – szukamy głównej dywizji
  const mainId = `DYWIZJA ${selectedDivision.value}`
  const found = divisions.value.find((d) => {
    const n = extractDivNumber(d.id)
    const g = extractGroupLetter(d.id)
    return n === selectedDivision.value && !g
  })
  return found ? found.id : mainId
})

/** Aktualny filtr zakresu: ALL, CUP, SUMMER albo konkretny identyfikator dywizji. */
const activeScope = computed<TabId>(() => {
  if (isAllActive.value) return 'ALL'
  if (isCupActive.value) return 'CUP'
  if (isSummerActive.value) return 'SUMMER'
  if (isZeroActive.value) return 'D0'
  return resolvedDivisionId.value
})

const tabOptions = computed<DivisionTab[]>(() => {
  const tabs: DivisionTab[] = [
    { id: 'ALL', label: 'Wszyscy' },
  ]
  // Dodajemy przyciski głównych dywizji
  mainDivisions.value.forEach((d) => {
    tabs.push({ id: d.id, label: d.label })
  })
  tabs.push({ id: 'D0', label: 'Dywizja 0' })
  tabs.push({ id: 'CUP', label: '🏆 Puchar Ligi' })
  tabs.push({ id: 'SUMMER', label: '☀️ Liga Lato' })
  return tabs
})

const tabButtonClass = (tab: TabId): string => {
  const isActive = activeTab.value === tab
  if (!isActive) return 'bg-surface-2 text-muted hover:text-fg'
  if (tab === 'CUP') return 'bg-purple-600 text-white'
  if (tab === 'SUMMER') return 'bg-amber-400 text-on-lime'
  if (tab === 'D0') return 'bg-sky-500 text-white'
  return 'bg-lime text-on-lime'
}

const setFilter = (div: TabId) => {
  if (div === 'ALL' || div === 'CUP' || div === 'SUMMER' || div === 'D0') {
    activeTab.value = div
    selectedDivision.value = ''
    activeGroup.value = null
  } else {
    // Kliknięto główną dywizję
    activeTab.value = div
    selectedDivision.value = div
    // Auto-wybór pierwszej grupy, jeśli dywizja ma grupy
    if (availableGroupsForDivision.value.length > 0) {
      activeGroup.value = availableGroupsForDivision.value[0].id
    } else {
      activeGroup.value = null
    }
  }
}

const setGroup = (group: string | null) => {
  activeGroup.value = group
  // Upewnij się, że activeTab wskazuje na główną dywizję
  if (selectedDivision.value && activeTab.value !== selectedDivision.value) {
    activeTab.value = selectedDivision.value
  }
}

/* ------------------------------------------------------------------ *
 *  Modal profilu gracza
 * ------------------------------------------------------------------ */

const selectedPlayer = ref<ModalPlayer | null>(null)

const openPlayerModal = (id: string) => {
  const summer = summerPlayers.value.find((player) => player.id === id)
  const league = allPlayers.value.find((player) => player.id === id)
    ?? (summer?.uid
      ? allPlayers.value.find((player) => player.uid === summer.uid)
      : undefined)
  const p = league ?? summer
  if (!p) return
  const st = statsMap.value[id]
  if (!st) return
  selectedPlayer.value = {
    ...p,
    div: league ? league.div : '',
    st: {
      m: 10,
      w: 6,
      d: 1,
      l: 3,
      lw: 24,
      ll: 14,
      realAvg: st.realAvg,
      pts: 0,
      form: ['W', 'L', 'W', 'W', 'D'],
      dpi: st.dpi,
      doublesPct: st.doublesPct,
    },
    checkout: st.hf,
    short: st.sl,
    max: st.max,
  }
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <!-- Nagłówek podstrony -->
    <header class="flex flex-wrap items-end justify-between gap-4">
      <div>
        <p class="label" :class="themeAccentText">
          Sezon 4 · {{ scopeEyebrow }}
        </p>
        <h1 class="mt-2 font-display text-5xl font-black uppercase italic leading-[0.9] sm:text-6xl">
          Ranking<span class="text-glow" :class="themeAccentText">i</span>
        </h1>
      </div>
         </header>

    <!-- Zakładki zakresu: pierwszy rząd – Dywizje główne -->
    <nav aria-label="Wybór dywizji" class="flex flex-wrap items-center gap-2">
      <span class="label mr-1 text-muted">Dywizja</span>
      <button
        v-for="tab in tabOptions"
        :key="tab.id"
        type="button"
        :aria-current="activeTab === tab.id ? 'true' : undefined"
        class="rounded-full px-4 py-2 font-display text-sm font-bold uppercase tracking-[0.1em] transition-colors"
        :class="tabButtonClass(tab.id)"
        @click="setFilter(tab.id)"
      >
        <template v-if="tab.id === 'ALL'">Wszyscy</template>
        <template v-else-if="tab.id === 'D0'">Dywizja 0</template>
        <template v-else-if="tab.id === 'CUP'">🏆 Puchar Ligi</template>
        <template v-else-if="tab.id === 'SUMMER'">☀️ Liga Lato</template>
        <template v-else>Dywizja {{ tab.label.replace('D', '') }}</template>
      </button>
    </nav>

    <!-- Drugi rząd – Grupy (warunkowy, tylko gdy wybrano dywizję która ma grupy) -->
    <nav
      v-if="selectedDivision && availableGroupsForDivision.length > 0"
      aria-label="Wybór grupy"
      class="flex flex-wrap items-center gap-2"
    >
      <span class="label mr-1 text-muted">Grupa</span>
      <button
        v-for="g in availableGroupsForDivision"
        :key="g.id"
        type="button"
        class="rounded-full px-3 py-1.5 font-display text-xs font-bold uppercase tracking-[0.1em] transition-colors"
        :class="activeGroup === g.id ? 'bg-lime text-on-lime' : 'bg-surface-2 text-muted hover:text-fg'"
        @click="setGroup(g.id)"
      >
        {{ g.label }}
      </button>
    </nav>

    <p
      v-if="isSummerActive && summerLocked"
      class="rounded-2xl border border-line bg-surface px-4 py-6 text-sm text-muted"
    >
      Ranking Ligi Lato jest dostępny po zalogowaniu.
    </p>

    <!-- Karty Bento z rankingami -->
    <section
      v-else
      aria-label="Rankingi"
      class="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-12"
    >
      <article
        v-for="(list, index) in visibleLists"
        :key="list.id"
        class="relative overflow-hidden bg-surface border border-line rounded-2xl p-4"
        :class="[tileSpan(index), list.highlight ? 'power-metal border-l-4 border-l-accent' : '']"
      >
        <header class="relative z-10 mb-3">
          <h2 class="flex min-w-0 items-center gap-2 font-display text-base font-bold uppercase tracking-wide text-fg">
            <span aria-hidden="true">{{ list.icon }}</span>
            {{ list.title }}
          </h2>
        </header>

        <ol class="relative z-10 space-y-0.5">
          <li v-if="list.items.length === 0" class="py-4 text-center text-xs italic text-muted">
            Brak wyników
          </li>
          <li
            v-for="(item, i) in list.items"
            :key="item.id"
            class="flex cursor-pointer items-center justify-between gap-2 rounded-lg border-b border-line/60 p-2 transition-colors last:border-0 hover:bg-surface-2"
            :title="`Otwórz kartę zawodnika: ${item.name}`"
            @click="openPlayerModal(item.id)"
          >
            <div class="flex min-w-0 items-center gap-2">
              <span
                class="w-4 shrink-0 text-center font-display text-sm font-black tabular-nums"
                :class="i === 0 ? themeAccentText : 'text-muted'"
              >
                {{ i + 1 }}
              </span>
              <div class="flex min-w-0 flex-col leading-tight">
                <span class="truncate font-display text-sm font-bold uppercase tracking-wide text-fg">
                  {{ item.name }}
                </span>
                <span class="truncate text-xs text-muted">{{ item.info }}</span>
              </div>
            </div>
            <span class="shrink-0 font-display text-base font-black tabular-nums" :class="themeAccentText">
              {{ formatVal(item, list.isPct) }}
            </span>
          </li>
        </ol>
      </article>
    </section>

    <!-- Modal profilu gracza -->
    <PlayerCardModal
      v-if="selectedPlayer"
      :player="selectedPlayer"
      @close="selectedPlayer = null"
    />
  </div>
</template>

<style scoped>
/* Połysk jak odbicie światła na wygiętym metalu: miękki łuk u góry i wąski błysk. */
.power-metal {
  background-image:
    radial-gradient(90% 55% at 18% -8%, color-mix(in oklab, var(--fg) 11%, transparent), transparent 48%),
    linear-gradient(168deg, color-mix(in oklab, var(--accent) 16%, transparent), transparent 36%);
}

.power-metal::before {
  content: '';
  position: absolute;
  top: -40%;
  bottom: -40%;
  left: 0;
  width: 34%;
  pointer-events: none;
  background: linear-gradient(
    104deg,
    transparent 0%,
    color-mix(in oklab, var(--fg) 6%, transparent) 30%,
    color-mix(in oklab, var(--fg) 32%, transparent) 47%,
    color-mix(in oklab, var(--accent) 34%, transparent) 52%,
    color-mix(in oklab, var(--fg) 8%, transparent) 62%,
    transparent 78%
  );
  transform: translateX(-160%) skewX(-18deg);
  animation: ranking-metal-glint 6.8s cubic-bezier(0.45, 0.05, 0.25, 1) infinite;
}

@keyframes ranking-metal-glint {
  0%, 62% {
    transform: translateX(-170%) skewX(-18deg);
    opacity: 0;
  }
  70% {
    opacity: 1;
  }
  86% {
    transform: translateX(360%) skewX(-18deg);
    opacity: 0.9;
  }
  100% {
    transform: translateX(360%) skewX(-18deg);
    opacity: 0;
  }
}
</style>
