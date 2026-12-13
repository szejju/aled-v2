<script setup lang="ts">
/**
 * Podstrona „Tabela ligowa” – dane pobierane z Cloud Function `getDivisionTable`.
 *
 * Backend (functions/src/views/tables.ts) zwraca gotową, posortowaną tabelę:
 *  - liczone są tylko mecze zatwierdzone przez sędziego; baraże nie wchodzą
 *  - kary punktowe już odjęte od `st.pts` (osobno zwrócone w `minusPts`)
 *  - dyskwalifikacja zawsze na dnie tabeli
 *  - tie-breaki: punkty -> bilans legów -> zdobyte legi -> H2H remisujących -> średnia
 *  - config stref awansu / baraży / spadku
 */
import { computed, ref, watch, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import PlayerCardModal from '@/components/player/PlayerCardModal.vue'
import { useAuth } from '@/composables/useAuth'
import {
  getDivisionTable,
  getPlayersList,
  type DivisionTablePlayer,
  type DivisionConfig,
  type DivisionPenalty,
  type PlayerListItem,
} from '@/services/api'
import { publicPlayerLabel } from '@/utils/playerName'
import { isDivisionZero, isPlayableDivision } from '@/utils/divisions'
import { getDivisionZeroTable } from '@/services/api'

type FormResult = 'W' | 'D' | 'L' | 'N'

/** Zakładka dywizji – `id` przekazujemy bezpośrednio do Cloud Function. */
interface DivisionTab {
  id: string
  label: string
}

/** Wyodrębnij numer głównej dywizji. */
const extractDivNum = (divId: string): string => {
  const match = String(divId).match(/(\d+)/)
  return match ? match[1] : ''
}

/** Wyodrębnij literę grupy. */
const extractGroup = (divId: string): string | null => {
  const match = String(divId).match(/GRUPA\s+([A-Z]+)/i)
  return match ? match[1].toUpperCase() : null
}

const allRawDivisions = ref<DivisionTab[]>([]) // Wszystkie wpisy (z grupami)
const roster = ref<PlayerListItem[]>([])
const { playerId, loading: authLoading } = useAuth()

/** Główne dywizje (unikalne numery). */
const mainDivisions = computed<{ id: string; label: string }[]>(() => {
  const nums = new Set<string>()
  allRawDivisions.value.forEach((d) => {
    const n = extractDivNum(d.id)
    if (n && n !== '0') nums.add(n)
  })
  return [...nums].sort((a, b) => parseInt(a) - parseInt(b)).map((n) => ({
    id: n,
    label: `Dywizja ${n}`,
  }))
})

const selectedMainDiv = ref('')
const selectedGroup = ref<string | null>(null)

const route = useRoute()
const router = useRouter()

const queryValue = (value: unknown): string => {
  const raw = Array.isArray(value) ? value[0] : value
  return typeof raw === 'string' ? raw : ''
}

/** Dywizja i grupa z adresu, np. /tabela?div=2&grupa=A. */
const queryDivision = (): { div: string; group: string | null } | null => {
  const div = queryValue(route.query.div)
  if (!div) return null
  const group = queryValue(route.query.grupa).toUpperCase()
  return { div, group: group || null }
}

/** Grupy dostępne w ramach wybranej głównej dywizji. */
const availableGroups = computed<{ id: string; label: string }[]>(() => {
  if (!selectedMainDiv.value) return []
  const groups = new Set<string>()
  allRawDivisions.value.forEach((d) => {
    const n = extractDivNum(d.id)
    if (n === selectedMainDiv.value) {
      const g = extractGroup(d.id)
      if (g) groups.add(g)
    }
  })
  return [...groups].sort().map((g) => ({ id: g, label: `Grupa ${g}` }))
})

/** Rozwiązany pełny identyfikator dywizji używany w zapytaniu do API. */
const resolvedDivisionId = computed<string>(() => {
  if (!selectedMainDiv.value) return ''
  if (selectedGroup.value) {
    const fullId = `DYWIZJA ${selectedMainDiv.value} GRUPA ${selectedGroup.value}`
    const found = allRawDivisions.value.find((d) => d.id.toUpperCase() === fullId.toUpperCase())
    return found ? found.id : fullId
  }
  const mainId = `DYWIZJA ${selectedMainDiv.value}`
  const found = allRawDivisions.value.find((d) => {
    return extractDivNum(d.id) === selectedMainDiv.value && !extractGroup(d.id)
  })
  return found ? found.id : mainId
})

/** Ustawia dywizję i grupę. Nieznana grupa spada na pierwszą dostępną. */
const pickDivision = (divId: string, groupId: string | null): boolean => {
  if (!mainDivisions.value.some((d) => d.id === divId)) return false
  selectedMainDiv.value = divId
  const groups = availableGroups.value
  if (groupId && groups.some((g) => g.id === groupId)) {
    selectedGroup.value = groupId
  } else if (groups.length > 0) {
    selectedGroup.value = groups[0].id
  } else {
    selectedGroup.value = null
  }
  return true
}

/** Adres trzyma ten sam wybór, co zakładki. Bez tego powrót z kafelka nadpisuje kliknięcie. */
const syncQuery = () => {
  const next: Record<string, string> = {}
  if (selectedMainDiv.value === 'D0') next.div = '0'
  else if (selectedMainDiv.value) next.div = selectedMainDiv.value
  if (selectedGroup.value) next.grupa = selectedGroup.value
  const currentDiv = queryValue(route.query.div)
  const currentGroup = queryValue(route.query.grupa).toUpperCase()
  if (currentDiv === next.div && currentGroup === (next.grupa ?? '')) return
  router.replace({ name: 'standings', query: next })
}

const isZeroMode = computed(() => selectedMainDiv.value === 'D0')

/** Dywizja zalogowanego gracza. Poczekalnia i brak przypisania nie otwierają tabeli. */
const ownDivision = (): { div: string; group: string | null } | null => {
  const id = playerId.value
  if (!id) return null
  const label = roster.value.find((player) => player.id === id)?.div?.trim() ?? ''
  if (!label || /poczekalnia/i.test(label)) return null
  if (isDivisionZero(label)) return { div: '0', group: null }
  if (!isPlayableDivision(label)) return null
  const div = extractDivNum(label)
  if (!div) return null
  return { div, group: extractGroup(label) }
}

const applyQueryDivision = () => {
  const fromQuery = queryDivision()
  if (fromQuery?.div === '0' || fromQuery?.div.toUpperCase() === 'D0') {
    selectedMainDiv.value = 'D0'
    selectedGroup.value = null
    return
  }
  if (fromQuery && pickDivision(fromQuery.div, fromQuery.group)) return
  // Adres bez dywizji: sesja może dojść po liście graczy. Inaczej mignie Dywizja 1.
  if (authLoading.value) return
  const own = ownDivision()
  if (own?.div === '0') {
    selectedMainDiv.value = 'D0'
    selectedGroup.value = null
    return
  }
  if (own && pickDivision(own.div, own.group)) return
  if (mainDivisions.value.length > 0) {
    pickDivision(mainDivisions.value[0].id, null)
  }
}

const loading = ref(true)

/** Dynamicznie odkrywa wszystkie dywizje, odrzuca POCZEKALNIA i sortuje */
onMounted(async () => {
  try {
    const res = await getPlayersList({})
    const uniqueDivs = [...new Set(
      (res.players ?? [])
        .map((p) => p.div)
        .filter((d): d is string => !!d && !/poczekalnia/i.test(d) && !isDivisionZero(d))
    )].sort((a, b) => {
      const na = parseInt(a.replace(/\D/g, ''), 10) || 99
      const nb = parseInt(b.replace(/\D/g, ''), 10) || 99
      return na - nb || a.localeCompare(b)
    })
    roster.value = res.players ?? []
    allRawDivisions.value = uniqueDivs.map((id) => ({ id, label: id }))
    applyQueryDivision()
    if (!selectedMainDiv.value && !authLoading.value) loading.value = false
  } catch {
    loading.value = false
  }
})

// Sesja dochodzi po starcie widoku. Adres z dywizją (kafelek, udostępniony link) zostaje.
watch([authLoading, playerId], () => {
  if (!allRawDivisions.value.length || queryDivision()) return
  applyQueryDivision()
})

const COLUMN_COUNT = 10

/* ------------------------------------------------------------------ *
 *  Stan + pobieranie danych
 * ------------------------------------------------------------------ */

const error = ref<string | null>(null)

const tablePlayers = ref<DivisionTablePlayer[]>([])
const config = ref<DivisionConfig | null>(null)
const penalties = ref<DivisionPenalty[]>([])

const setDivision = (divId: string) => {
  if (divId === 'D0') {
    selectedMainDiv.value = 'D0'
    selectedGroup.value = null
    syncQuery()
    return
  }
  if (!pickDivision(divId, null)) return
  syncQuery()
}

const setGroup = (groupId: string | null) => {
  selectedGroup.value = groupId
  syncQuery()
}

const activeDivision = computed(() => {
  const id = resolvedDivisionId.value
  return allRawDivisions.value.find((d) => d.id === id) ?? null
})

const hasRules = computed(() => config.value !== null)

/** Zasady do legendy stref (promo / playoffs / releg). */
const rules = computed<DivisionConfig>(() => config.value ?? { promo: 0, playoffs: 0, releg: 0 })

/** Tabela pobrana z backendu – już posortowana i z odjętymi karami. */
const players = computed<DivisionTablePlayer[]>(() => tablePlayers.value)

const divisionPenalties = computed(() => penalties.value)

const fetchTable = async () => {
  if (isZeroMode.value) {
    loading.value = true
    error.value = null
    try {
      const res = await getDivisionZeroTable({})
      tablePlayers.value = res.players ?? []
      brokenAvatars.value = {}
      config.value = { promo: 0, playoffs: 0, releg: 0 }
      penalties.value = []
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Nie udało się pobrać tabeli Dywizji 0'
      tablePlayers.value = []
      config.value = null
      penalties.value = []
    } finally {
      loading.value = false
    }
    return
  }
  const divId = resolvedDivisionId.value
  if (!divId) return
  loading.value = true
  error.value = null
  try {
    const res = await getDivisionTable({ division: divId })
    tablePlayers.value = res.players ?? []
    brokenAvatars.value = {}
    config.value = res.config ?? null
    penalties.value = res.penalties ?? []
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Nie udało się pobrać tabeli'
    tablePlayers.value = []
    config.value = null
    penalties.value = []
  } finally {
    loading.value = false
  }
}

// Pobranie przy montowaniu + reakcja na zmianę dywizji lub grupy.
watch(resolvedDivisionId, fetchTable)

// Wejście z kafelka liderów (/tabela?div=2&grupa=A) i cofanie w historii.
watch(
  () => [queryValue(route.query.div), queryValue(route.query.grupa)] as const,
  () => {
    if (!allRawDivisions.value.length) return
    applyQueryDivision()
  },
)

/* ------------------------------------------------------------------ *
 *  Pomocnicze renderowania
 * ------------------------------------------------------------------ */

/** Ostatnie 5 rozstrzygnięć, dopełnione brakami meczu do pełnych 5 kropek. */
const lastFive = (form: FormResult[]): FormResult[] => {
  const dots = form.slice(-5)
  while (dots.length < 5) dots.unshift('N')
  return dots
}

const dotClass: Record<FormResult, string> = {
  W: 'bg-lime shadow-[0_0_10px_rgb(155_226_45/0.5)]',
  D: 'bg-yellow-400',
  L: 'bg-danger',
  N: 'bg-line',
}

const dotTitle: Record<FormResult, string> = {
  W: 'Wygrana',
  D: 'Remis',
  L: 'Przegrana',
  N: 'Brak meczu',
}

/**
 * Strefy tabeli: awans -> limonka, baraże -> pomarańcz,
 * spadek -> czerwień, DSQ -> poza strefami.
 */
const statusClass = (index: number, player: DivisionTablePlayer): string => {
  if (isZeroMode.value) return player.isDisqualified ? 'border-l-transparent bg-danger/5' : 'border-l-transparent'
  if (player.isDisqualified) return 'border-l-transparent bg-danger/5'
  if (!config.value) return 'border-l-transparent'
  if (index < config.value.promo) return 'border-l-lime bg-lime/10'
  if (index < config.value.promo + config.value.playoffs) return 'border-l-orange-400 bg-orange-400/10'
  if (config.value.releg > 0 && index >= players.value.length - config.value.releg) return 'border-l-danger bg-danger/10'
  return 'border-l-transparent'
}

/** Podświetlenie pozycji w strefie awansu. */
const rankClass = (index: number, player: DivisionTablePlayer): string =>
  index < (config.value?.promo ?? 0) && !player.isDisqualified ? 'text-accent' : 'text-muted'

/** Wyciszenie statystyk gracza zdyskwalifikowanego. */
const dimClass = (player: DivisionTablePlayer): string => (player.isDisqualified ? 'opacity-50' : '')

const rosterById = computed(() => {
  const map = new Map<string, PlayerListItem>()
  for (const player of roster.value) map.set(player.id, player)
  return map
})

/** Pęknięty adres nie zostaje pustym prostokątem — wraca miejsce na awatar. */
const brokenAvatars = ref<Record<string, true>>({})

const markAvatarBroken = (id: string) => {
  if (brokenAvatars.value[id]) return
  brokenAvatars.value = { ...brokenAvatars.value, [id]: true }
}

const standingAvatar = (player: DivisionTablePlayer): string => {
  if (brokenAvatars.value[player.id]) return ''
  const listed = rosterById.value.get(player.id)
  const url = player.avatarUrl || player.photoUrl || listed?.avatarUrl || listed?.photoUrl || ''
  return typeof url === 'string' ? url.trim() : ''
}

const playerInitials = (player: DivisionTablePlayer): string => {
  const first = (player.firstName ?? '').trim().charAt(0)
  const last = (player.lastName ?? '').trim().charAt(0)
  return `${first}${last}`.toUpperCase() || '?'
}

// Wybrany gracz dla modala profilu.
const selectedPlayer = ref<DivisionTablePlayer | null>(null)

const showPlayerCardModal = (player: DivisionTablePlayer) => {
  selectedPlayer.value = player
}
</script>


<template>
  <div class="flex flex-col gap-6">
    <!-- Nagłówek podstrony -->
    <header class="flex flex-wrap items-end justify-between gap-4">
      <div>
        <p class="label text-lime">Sezon 4</p>
        <h1 class="mt-2 font-display text-5xl font-black uppercase italic leading-[0.9] sm:text-6xl">
          Tabela <span class="text-glow text-accent">ligowa</span>
        </h1>
      </div>
    </header>

    <!-- Zakładki dywizji -->
    <nav aria-label="Wybór dywizji" class="flex flex-wrap items-center gap-2">
      <span class="label mr-1 text-muted">Dywizja</span>
      <button
        v-for="div in mainDivisions"
        :key="div.id"
        type="button"
        :aria-current="selectedMainDiv === div.id ? 'true' : undefined"
        class="rounded-full px-4 py-2 font-display text-sm font-bold uppercase tracking-[0.1em] transition-colors"
        :class="selectedMainDiv === div.id ? 'bg-lime text-on-lime' : 'bg-surface-2 text-muted hover:text-fg'"
        @click="setDivision(div.id)"
      >
        {{ div.label }}
      </button>
      <button
        type="button"
        :aria-current="isZeroMode ? 'true' : undefined"
        class="rounded-full px-4 py-2 font-display text-sm font-bold uppercase tracking-[0.1em] transition-colors"
        :class="isZeroMode ? 'bg-sky-500 text-white' : 'bg-surface-2 text-muted hover:text-fg'"
        @click="setDivision('D0')"
      >
        Dywizja 0
      </button>
    </nav>

    <!-- Drugi rząd – Grupy -->
    <nav
      v-if="selectedMainDiv && availableGroups.length > 0"
      aria-label="Wybór grupy"
      class="flex flex-wrap items-center gap-2"
    >
      <span class="label mr-1 text-muted">Grupa</span>
      <button
        v-for="g in availableGroups"
        :key="g.id"
        type="button"
        class="rounded-full px-3 py-1.5 font-display text-xs font-bold uppercase tracking-[0.1em] transition-colors"
        :class="selectedGroup === g.id ? 'bg-lime text-on-lime' : 'bg-surface-2 text-muted hover:text-fg'"
        @click="setGroup(g.id)"
      >
        {{ g.label }}
      </button>
    </nav>

    <!-- Stan ładowania -->
    <section v-if="loading" class="bento p-10 text-center">
      <p class="label animate-pulse text-muted">Ładowanie tabeli…</p>
    </section>

    <!-- Błąd pobierania -->
    <section v-else-if="error" class="bento border-danger/30 bg-danger/10 p-10 text-center">
      <p class="label text-danger">Błąd: {{ error }}</p>
    </section>

    <!-- Brak konfiguracji w drzewku -->
    <section v-else-if="!hasRules" class="bento p-10 text-center">
      <p class="label text-muted">Brak skonfigurowanych dywizji w drzewku rozgrywek.</p>
    </section>

    <template v-else>
      <!-- ============================ TABELA ============================ -->
      <section class="bento overflow-hidden" aria-labelledby="standings-title">
        <div class="flex flex-wrap items-center justify-between gap-4 border-b border-line px-6 py-5">
          <h2 id="standings-title" class="font-display text-2xl font-black uppercase italic">
            {{ isZeroMode ? 'Dywizja 0' : (activeDivision?.label ?? 'Tabela ligowa') }}
            <span class="label ml-2 font-sans text-muted">{{ players.length }} zawodników</span>
          </h2>

          <!-- Legenda stref -->
          <p v-if="isZeroMode" class="max-w-sm text-sm text-muted">Punkty, bilans legów i średnia. Kolumna meczów pokazuje aktywność, po której typuje się zmienników.</p>
          <ul v-else class="label flex flex-wrap items-center gap-x-4 gap-y-2 text-muted">
            <li class="inline-flex items-center gap-2">
              <span class="h-3 w-1 rounded-full bg-lime" aria-hidden="true" /> Awans {{ rules.promo }}
            </li>
            <li class="inline-flex items-center gap-2">
              <span class="h-3 w-1 rounded-full bg-orange-400" aria-hidden="true" /> Baraże {{ rules.playoffs }}
            </li>
            <li class="inline-flex items-center gap-2">
              <span class="h-3 w-1 rounded-full bg-danger" aria-hidden="true" /> Spadek {{ rules.releg }}
            </li>
            <li class="inline-flex items-center gap-2">
              <span class="h-3 w-1 rounded-full bg-line" aria-hidden="true" /> DSQ
            </li>
          </ul>
        </div>

        <div class="overflow-x-auto">
          <table class="w-full min-w-[calc(100%+9rem)] table-fixed border-collapse text-left md:min-w-[860px] md:table-auto">
            <caption class="sr-only">
              Tabela {{ activeDivision?.label }}: pozycja, zawodnik, mecze, zwycięstwa, remisy,
              porażki, legi, forma, średnia i punkty po odjęciu kar.
              Na wąskim ekranie widać mecze, zwycięstwa, remisy, porażki i punkty.
              Średnia i forma z pięciu meczów są za punktami, po przesunięciu tabeli w bok.
            </caption>
            <thead>
              <tr class="border-b border-line bg-surface-2/70">
                <th scope="col" class="label w-8 px-1 py-3 text-center text-muted md:w-auto md:p-4">#</th>
                <th v-if="isZeroMode" scope="col" class="label w-8 px-0.5 py-3 text-center text-sky-300 md:w-auto md:p-4" title="Rozegrane mecze">M</th>
                <th scope="col" class="label px-2 py-3 text-muted md:p-4">Zawodnik</th>
                <th v-if="!isZeroMode" scope="col" class="label w-8 px-0.5 py-3 text-center text-muted md:w-auto md:p-4" title="Rozegrane mecze">M</th>
                <th scope="col" class="label w-8 px-0.5 py-3 text-center text-muted md:w-auto md:p-4" title="Zwycięstwa">W</th>
                <th scope="col" class="label w-8 px-0.5 py-3 text-center text-muted md:w-auto md:p-4" title="Remisy">D</th>
                <th scope="col" class="label w-8 px-0.5 py-3 text-center text-muted md:w-auto md:p-4" title="Porażki">L</th>
                <th scope="col" class="label hidden p-4 text-center text-muted md:table-cell" title="Legi: wygrane : przegrane">Legi</th>
                <th scope="col" class="label hidden p-4 text-center text-muted md:table-cell">Forma</th>
                <th scope="col" class="label hidden p-4 text-center text-muted md:table-cell" title="Średnia ligowa">Śr.</th>
                <th scope="col" class="label w-10 px-0.5 py-3 text-center text-muted md:w-auto md:p-4">Pkt</th>
                <th scope="col" class="label w-[3.75rem] px-1 py-3 text-center text-muted md:hidden" title="Średnia ligowa">Śr.</th>
                <th scope="col" class="label w-[5.25rem] px-1 py-3 text-center text-muted md:hidden" title="Forma z pięciu ostatnich meczów">Forma</th>
              </tr>
            </thead>


            <tbody>
              <!-- Stan pusty -->
              <tr v-if="players.length === 0">
                <td :colspan="COLUMN_COUNT" class="label p-10 text-center text-muted">
                  Brak zawodników w tej lidze
                </td>
              </tr>

              <tr
                v-for="(p, idx) in players"
                :key="p.id"
                class="border-b border-b-line border-l-4 transition-colors hover:bg-surface-2/60"
                :class="statusClass(idx, p)"
              >
                <!-- Pozycja -->
                <td class="px-1 py-3 text-center font-display text-base font-black tabular-nums md:p-4 md:text-lg" :class="rankClass(idx, p)">
                  {{ idx + 1 }}
                </td>
                <td v-if="isZeroMode" class="px-0.5 py-3 text-center font-display text-sm font-black tabular-nums whitespace-nowrap text-sky-300 md:p-4 md:text-lg" :class="dimClass(p)">
                  {{ p.st.m }}
                </td>

                <!-- Zawodnik -->
                <td
                  class="group min-w-0 cursor-pointer px-2 py-3 md:p-4"
                  :title="`Otwórz kartę zawodnika: ${publicPlayerLabel(p.firstName, p.lastName)}`"
                  @click="showPlayerCardModal(p)"
                >
                  <div class="flex min-w-0 items-center gap-2 md:gap-3">
                    <span
                      class="grid size-8 shrink-0 place-items-center overflow-hidden rounded-full bg-surface-2 font-display text-[10px] font-black uppercase tracking-wide ring-1 ring-line md:size-10 md:text-xs"
                      :class="p.isDisqualified ? 'text-danger opacity-60' : 'text-muted'"
                      aria-hidden="true"
                    >
                      <img
                        v-if="standingAvatar(p)"
                        :src="standingAvatar(p)"
                        alt=""
                        class="size-full object-cover"
                        @error="markAvatarBroken(p.id)"
                      />
                      <span v-else>{{ playerInitials(p) }}</span>
                    </span>
                    <div class="flex min-w-0 flex-col leading-tight">
                    <span class="flex min-w-0 flex-wrap items-center gap-1.5">
                      <span
                        class="cursor-pointer break-words font-display text-xs font-extrabold uppercase tracking-wide transition-colors hover:text-accent md:text-sm"
                        :class="p.isDisqualified ? 'text-danger line-through' : 'text-fg'"
                      >
                        {{ publicPlayerLabel(p.firstName, p.lastName) }}
                      </span>

                      <span v-if="p.isDisqualified" class="label rounded bg-danger/20 px-1.5 py-0.5 text-[8px] font-black text-danger">
                        DSQ
                      </span>

                      <span
                        v-if="p.minusPts > 0"
                        :title="`Kara: -${p.minusPts} pkt`"
                        class="label rounded bg-danger px-1.5 py-0.5 text-[8px] font-black text-white"
                      >
                        -{{ p.minusPts }} PKT
                      </span>
                    </span>

                    <span
                      v-if="p.nick"
                      class="label mt-0.5 text-[9px] italic text-muted"
                      :class="p.isDisqualified ? 'line-through opacity-50' : ''"
                    >
                      „{{ p.nick }}”
                    </span>
                    </div>
                  </div>
                </td>

                <!-- Statystyki meczowe -->
                <td v-if="!isZeroMode" class="px-0.5 py-3 text-center font-display text-sm font-bold tabular-nums whitespace-nowrap text-fg/80 md:p-4 md:text-base" :class="dimClass(p)">
                  {{ p.st.m }}
                </td>
                <td class="px-0.5 py-3 text-center font-display text-sm font-bold tabular-nums whitespace-nowrap text-lime md:p-4 md:text-base" :class="dimClass(p)">
                  {{ p.st.w }}
                </td>
                <td class="px-0.5 py-3 text-center font-display text-sm font-bold tabular-nums whitespace-nowrap text-muted md:p-4 md:text-base" :class="dimClass(p)">
                  {{ p.st.d }}
                </td>
                <td class="px-0.5 py-3 text-center font-display text-sm font-bold tabular-nums whitespace-nowrap text-danger md:p-4 md:text-base" :class="dimClass(p)">
                  {{ p.st.l }}
                </td>
                <td class="hidden p-4 text-center font-display text-sm font-bold tabular-nums text-muted md:table-cell" :class="dimClass(p)">
                  {{ p.st.lw }}:{{ p.st.ll }}
                </td>

                <!-- Forma -->
                <td class="hidden p-4 md:table-cell">
                  <div
                    class="flex items-center justify-center gap-1"
                    :class="p.isDisqualified ? 'opacity-30 grayscale' : ''"
                  >
                    <span
                      v-for="(result, dotIndex) in lastFive(p.st.form)"
                      :key="`${p.id}-${dotIndex}`"
                      class="size-2.5 rounded-full"
                      :class="dotClass[result]"
                      :title="dotTitle[result]"
                    />
                  </div>
                </td>

                <!-- Średnia -->
                <td class="hidden p-4 text-center font-display text-base font-extrabold tabular-nums text-fg md:table-cell" :class="dimClass(p)">
                  {{ p.st.realAvg.toFixed(2) }}
                </td>

                <!-- Punkty -->
                <td
                  class="px-0.5 py-3 text-center font-display text-base font-black tabular-nums whitespace-nowrap md:p-4 md:text-lg"
                  :class="p.isDisqualified ? 'text-danger opacity-50' : 'bg-lime/10 text-accent'"
                >
                  {{ p.st.pts }}
                </td>

                <!-- Średnia i forma dopiero po przesunięciu, za punktami. -->
                <td class="px-1 py-3 text-center font-display text-sm font-extrabold tabular-nums whitespace-nowrap text-fg md:hidden" :class="dimClass(p)">
                  {{ p.st.realAvg.toFixed(2) }}
                </td>
                <td class="px-1 py-3 md:hidden">
                  <div
                    class="flex items-center justify-center gap-1"
                    :class="p.isDisqualified ? 'opacity-30 grayscale' : ''"
                  >
                    <span
                      v-for="(result, dotIndex) in lastFive(p.st.form)"
                      :key="`${p.id}-scroll-${dotIndex}`"
                      class="size-2.5 shrink-0 rounded-full"
                      :class="dotClass[result]"
                      :title="dotTitle[result]"
                    />
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <p class="border-t border-line px-6 py-4 text-xs text-muted">
          Kolejność w tabeli ustalana jest następująco: punkty po odjęciu kar → różnica legów → wygrane legi → bilans H2H.
          Zdyskwalifikowani zawodnicy zawsze zamykają tabelę i nie zajmują miejsc barażowych.
          <span class="mt-2 block md:hidden">Średnia i forma z pięciu meczów są za punktami — przesuń tabelę w bok.</span>
        </p>
      </section>



      <!-- ================== KOMUNIKATY LIGI / KARY ================== -->
      <section v-if="divisionPenalties.length > 0" class="rounded-3xl border border-danger/30 bg-danger/10 p-6">
        <h3 class="label flex items-center gap-2 text-danger">
          <span class="size-2 animate-pulse-dot rounded-full bg-danger" aria-hidden="true" />
          Komunikaty ligi: kary dyscyplinarne w tej dywizji
        </h3>

        <ul class="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          <li
            v-for="pen in divisionPenalties"
            :key="`${pen.playerId}-${pen.reason}`"
            class="flex items-center justify-between gap-3 rounded-2xl border border-danger/20 bg-surface-2 p-3 transition-colors hover:border-danger/60"
          >
            <div class="flex flex-col">
              <span class="font-display text-sm font-extrabold uppercase tracking-wide text-fg">
                {{ pen.playerName }}
              </span>
              <span class="mt-0.5 text-xs text-muted">
                Powód: <span class="text-fg/80">{{ pen.reason }}</span>
              </span>
            </div>

            <span class="shrink-0 rounded-lg bg-danger px-3 py-1.5 font-display text-sm font-black tabular-nums text-white">
              -{{ pen.points }} PKT
            </span>
          </li>
        </ul>
      </section>
    </template>

    <!-- Modal profilu gracza -->
    <PlayerCardModal
      :player="selectedPlayer"
      @close="selectedPlayer = null"
      v-if="selectedPlayer"
    />
  </div>
</template>
