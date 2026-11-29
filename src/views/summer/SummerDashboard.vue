<script setup lang="ts">
/**
 * SummerDashboard – zapisy i grupy Ligi Lato.
 * Status i skład grup nasłuchują RTDB, więc zamknięcie zapisów i losowanie
 * widać bez odświeżania. Zapis idzie wyłącznie przez registerForSummerLeague.
 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { onValue, ref as dbRef, type Unsubscribe } from 'firebase/database'
import { useAuth } from '@/composables/useAuth'
import { useRtdbValue } from '@/composables/useRtdbValue'
import { useToast } from '@/composables/useToast'
import { getDatabaseClient } from '@/services/firebase'
import { registerForSummerLeague } from '@/services/api'
import { errorText } from '@/utils/errorText'
import { asRecord } from '@/utils/rtdb'
import SummerSectionNav from '@/components/summer/SummerSectionNav.vue'

interface SummerPlayer {
  id: string
  name: string
  group: string
}

interface SummerGroup {
  id: string
  title: string
  players: { id: string; name: string }[]
}

interface SummerSettings {
  isActive: boolean
  registrationOpen: boolean
  seasonName: string
  playersLimit: number | null
}

const { userData } = useAuth()
const { showToast } = useToast()

const submitting = ref(false)
const registered = ref(false)
const ownReady = ref(false)
let ownUnsub: Unsubscribe | null = null
let ownFor = ''

const settingsNode = useRtdbValue(
  'summer_league/settings',
  (snapshot): SummerSettings => {
    const raw = asRecord(snapshot.val())
    const limit = raw?.playersLimit
    return {
      isActive: raw?.isActive === true,
      registrationOpen: raw?.registrationOpen === true,
      seasonName: typeof raw?.seasonName === 'string' ? raw.seasonName.trim() : '',
      playersLimit: typeof limit === 'number' && Number.isInteger(limit) && limit > 0 ? limit : null,
    }
  },
  { isActive: false, registrationOpen: false, seasonName: '', playersLimit: null },
)

const groupsNode = useRtdbValue(
  'summer_league/participants',
  (snapshot): SummerPlayer[] => parsePlayers(snapshot.val()),
  [] as SummerPlayer[],
)

const scheduleNode = useRtdbValue(
  'summer_league/schedule',
  (snapshot): Record<string, string> => groupsFromSchedule(snapshot.val()),
  {} as Record<string, string>,
)

const loading = computed(() =>
  !settingsNode.ready.value || !groupsNode.ready.value || !scheduleNode.ready.value || !ownReady.value,
)
const leagueActive = computed(() => settingsNode.data.value.isActive)
const registrationOpen = computed(() => settingsNode.data.value.registrationOpen)
const seasonName = computed(() => settingsNode.data.value.seasonName)
const playersLimit = computed(() => settingsNode.data.value.playersLimit)
const enrolledCount = computed(() => groupsNode.data.value.length)
const fillPercent = computed(() => {
  const limit = playersLimit.value
  if (limit == null) return 0
  return Math.min(100, Math.round((enrolledCount.value / limit) * 100))
})
const groups = computed(() => buildGroups(groupsNode.data.value, scheduleNode.data.value))

const closedReason = computed(() => {
  if (loading.value) return ''
  if (!leagueActive.value) return 'Liga Lato jest wyłączona.'
  if (!registrationOpen.value) return 'Zapisy do Ligi Lato są zamknięte.'
  return ''
})

const canRegister = computed(() => !loading.value && !submitting.value && !registered.value && closedReason.value === '')

function parsePlayers(value: unknown): SummerPlayer[] {
  const record = asRecord(value)
  if (!record) return []
  const players: SummerPlayer[] = []
  for (const [id, raw] of Object.entries(record)) {
    const row = asRecord(raw)
    if (!row) continue
    const name = typeof row.name === 'string' && row.name.trim() ? row.name.trim() : id
    const group = typeof row.group === 'string' ? row.group.trim() : ''
    players.push({ id, name, group })
  }
  return players
}

function groupsFromSchedule(value: unknown): Record<string, string> {
  const record = asRecord(value)
  if (!record) return {}
  const assigned: Record<string, string> = {}
  for (const raw of Object.values(record)) {
    const row = asRecord(raw)
    if (!row) continue
    const group = typeof row.group === 'string' ? row.group.trim() : ''
    if (!group) continue
    for (const key of ['p1Id', 'p2Id'] as const) {
      const id = typeof row[key] === 'string' ? row[key].trim() : ''
      if (id && !assigned[id]) assigned[id] = group
    }
  }
  return assigned
}

function buildGroups(players: SummerPlayer[], fromSchedule: Record<string, string>): SummerGroup[] {
  const buckets = new Map<string, { id: string; name: string }[]>()
  for (const player of players) {
    const group = player.group || fromSchedule[player.id] || ''
    if (!group) continue
    const list = buckets.get(group) ?? []
    list.push({ id: player.id, name: player.name })
    buckets.set(group, list)
  }
  return [...buckets.entries()]
    .sort(([left], [right]) => left.localeCompare(right, 'pl'))
    .map(([id, members]) => ({
      id,
      title: /^grupa\b/i.test(id) ? id : `Grupa ${id}`,
      players: members.sort((left, right) => left.name.localeCompare(right.name, 'pl')),
    }))
}

function stopOwn() {
  ownUnsub?.()
  ownUnsub = null
  ownFor = ''
}

function watchOwn(uid: string) {
  if (ownUnsub && ownFor === uid) return
  stopOwn()
  ownFor = uid
  if (!uid) {
    registered.value = false
    ownReady.value = true
    return
  }
  ownReady.value = false
  try {
    ownUnsub = onValue(
      dbRef(getDatabaseClient(), `summer_league/participants/${uid}`),
      (snapshot) => {
        if (ownFor !== uid) return
        registered.value = snapshot.exists()
        ownReady.value = true
      },
      () => {
        if (ownFor !== uid) return
        registered.value = false
        ownReady.value = true
        showToast('Nie udało się odczytać Twojego zapisu. Przycisk i tak sprawdzi warunki na serwerze.', 'warning')
      },
    )
  } catch (error: unknown) {
    registered.value = false
    ownReady.value = true
    showToast(errorText(error, 'Nie udało się odczytać Twojego zapisu.'), 'warning')
  }
}

watch(() => userData.value?.uid ?? '', watchOwn, { immediate: true })

watch(() => settingsNode.error.value || groupsNode.error.value || scheduleNode.error.value, (message) => {
  if (message) showToast('Nie udało się odczytać statusu Ligi Lato. Przycisk i tak sprawdzi warunki na serwerze.', 'warning')
})

onMounted(() => {
  settingsNode.start()
  groupsNode.start()
  scheduleNode.start()
})

onUnmounted(() => {
  stopOwn()
})

async function handleRegister() {
  if (!canRegister.value) return
  submitting.value = true
  try {
    const result = await registerForSummerLeague({})
    registered.value = true
    showToast(result.message, 'success')
  } catch (error) {
    console.error('[SummerDashboard] register:', error)
    showToast(errorText(error, 'Nie udało się zapisać do Ligi Lato.'), 'error')
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-6" aria-labelledby="summer-title">
    <header class="flex flex-wrap items-end justify-between gap-4">
      <div>
        <p class="label text-lime">{{ seasonName ? `${seasonName} · Liga Lato` : 'Sezon letni · Liga Lato' }}</p>
        <h1 id="summer-title" class="mt-2 font-display text-5xl font-black uppercase italic leading-[0.9] sm:text-6xl">
          Liga <span class="text-glow text-accent">Lato</span>
        </h1>
      </div>
    </header>

    <SummerSectionNav current="zapisy" />

    <div v-if="loading" class="h-12 max-w-xs animate-pulse rounded-full bg-fg/10" aria-hidden="true" />

    <template v-else>
      <section class="max-w-xl rounded-2xl border border-line bg-surface p-5 sm:p-6" aria-labelledby="summer-edition">
        <p class="label text-amber-400">Edycja</p>
        <h2 id="summer-edition" class="mt-2 font-display text-3xl font-black uppercase italic leading-none">
          {{ seasonName || 'Liga Lato' }}
        </h2>
        <p v-if="registered" class="mt-4 text-sm font-semibold text-fg">
          Jesteś zapisany do Ligi Lato.
        </p>
        <div class="mt-5">
          <div class="mb-2 flex items-baseline justify-between gap-3">
            <p class="label text-muted">Zapisanych</p>
            <p class="font-display text-2xl font-black tabular-nums text-fg">
              {{ enrolledCount }}
              <span v-if="playersLimit != null" class="text-base font-bold text-muted">/ {{ playersLimit }}</span>
            </p>
          </div>
          <div
            v-if="playersLimit != null"
            class="h-2 overflow-hidden rounded-full bg-fg/10"
            role="progressbar"
            :aria-valuenow="Math.min(enrolledCount, playersLimit)"
            aria-valuemin="0"
            :aria-valuemax="playersLimit"
            :aria-label="`Zapisanych ${enrolledCount} z ${playersLimit}`"
          >
            <div
              class="h-full rounded-full bg-amber-500 transition-[width] duration-500"
              :style="{ width: `${fillPercent}%` }"
            />
          </div>
        </div>
      </section>

      <p v-if="closedReason" class="max-w-xl rounded-2xl border border-line bg-surface px-4 py-3 text-sm text-muted">
        {{ closedReason }}
      </p>

      <div v-if="groups.length" class="flex flex-col gap-3" aria-label="Grupy Ligi Lato">
        <h2 class="label text-amber-400">Grupy</h2>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <article
            v-for="group in groups"
            :key="group.id"
            class="rounded-2xl border border-line bg-surface p-4"
          >
            <h3 class="label text-amber-400">
              {{ group.title }}
            </h3>
            <ul class="mt-3 space-y-1">
              <li v-for="player in group.players" :key="player.id" class="text-sm font-semibold text-fg">
                {{ player.name }}
              </li>
            </ul>
          </article>
        </div>
      </div>

      <p v-else-if="leagueActive" class="max-w-xl rounded-2xl border border-line bg-surface px-4 py-3 text-sm text-muted">
        Grupy pojawią się tutaj po losowaniu terminarza.
      </p>

      <button
        v-if="canRegister || submitting"
        type="button"
        class="inline-flex w-full items-center justify-center rounded-full bg-amber-500 px-6 py-3.5 text-sm font-bold text-gray-900 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
        :disabled="!canRegister"
        :aria-busy="submitting"
        @click="handleRegister"
      >
        {{ submitting ? 'Zapisywanie…' : 'Zapisz się do Ligi Lato' }}
      </button>
    </template>
  </div>
</template>
