<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { get, ref as dbRef } from 'firebase/database'
import { X } from 'lucide-vue-next'
import StatSeasonChart from '@/components/player/StatSeasonChart.vue'
import { useToast } from '@/composables/useToast'
import { getDatabaseClient } from '@/services/firebase'
import {
  buildPlayerSeasonStats,
  type PlayerSeasonStats,
  type SeasonProtocolEvent,
  type SeasonStatKey,
} from '@/utils/seasonStatSeries'

interface StatsPlayer {
  id: string
  firstName: string
  lastName: string
  div?: string
}

interface CountSection {
  key: 'max180' | 'checkouts100' | 'fastLegs'
  title: string
  empty: string
  events: SeasonProtocolEvent[]
  unit: (value: number) => string
}

interface HoveredPoint {
  key: SeasonStatKey
  round: number
  label: string
}

const props = defineProps<{ player: StatsPlayer | null }>()
const emit = defineEmits<{ close: [] }>()
const { showToast } = useToast()

const panelRef = ref<HTMLElement | null>(null)
const loading = ref(false)
const error = ref('')
const season = ref<PlayerSeasonStats>({ points: [], maxes: [], checkouts: [], fastLegs: [] })

let ticket = 0

const open = computed(() => props.player !== null)
const playerName = computed(() => {
  const player = props.player
  if (!player) return ''
  return `${player.firstName} ${player.lastName}`.trim()
})
const latest = computed(() => season.value.points.at(-1) ?? null)
const focus = ref<HoveredPoint | null>(null)

const runningCharts: { key: SeasonStatKey; title: string }[] = [
  { key: 'dpi', title: 'Power Ranking' },
  { key: 'realAvg', title: 'Średnia' },
  { key: 'doublesPct', title: 'Double' },
]

const countSections = computed<CountSection[]>(() => [
  {
    key: 'max180',
    title: '180',
    empty: 'Brak 180 w tym sezonie.',
    events: season.value.maxes,
    unit: (value) => String(value),
  },
  {
    key: 'checkouts100',
    title: '100+',
    empty: 'Brak checkoutu 100+ w tym sezonie.',
    events: season.value.checkouts,
    unit: (value) => String(value),
  },
  {
    key: 'fastLegs',
    title: 'Szybkie legi',
    empty: 'Brak szybkiego legu w tym sezonie.',
    events: season.value.fastLegs,
    unit: (value) => `${value} lotek`,
  },
])

const INTEGER_STATS = new Set<SeasonStatKey>(['max180', 'checkouts100', 'fastLegs'])

function formatStat(key: SeasonStatKey, value: number): string {
  if (key === 'doublesPct') return `${value.toFixed(2)}%`
  if (INTEGER_STATS.has(key)) return String(Math.round(value))
  return value.toFixed(2)
}

function shown(key: SeasonStatKey): string {
  if (focus.value?.key === key) return focus.value.label
  const point = latest.value
  if (!point) return '—'
  return formatStat(key, point[key])
}

function hot(key: SeasonStatKey): boolean {
  return focus.value?.key === key
}

function onHover(key: SeasonStatKey, point: { round: number; label: string } | null) {
  if (point) focus.value = { key, ...point }
  else if (focus.value?.key === key) focus.value = null
}

async function load(player: StatsPlayer) {
  const current = ++ticket
  loading.value = true
  error.value = ''
  season.value = { points: [], maxes: [], checkouts: [], fastLegs: [] }
  try {
    const snap = await get(dbRef(getDatabaseClient(), 'schedule'))
    if (current !== ticket) return
    season.value = buildPlayerSeasonStats(player, snap.val())
  } catch (cause: unknown) {
    if (current !== ticket) return
    console.error('[PlayerSeasonStatsModal]', cause)
    error.value = 'Nie udało się wczytać statystyk sezonu.'
    showToast(error.value, 'error')
  } finally {
    if (current === ticket) loading.value = false
  }
}

function close() {
  emit('close')
}

function onBackdrop(event: MouseEvent) {
  if (event.target === event.currentTarget) close()
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && open.value) close()
}

watch(
  () => props.player,
  (player) => {
    focus.value = null
    if (!player) {
      ticket += 1
      loading.value = false
      error.value = ''
      season.value = { points: [], maxes: [], checkouts: [], fastLegs: [] }
      return
    }
    void load(player)
  },
  { immediate: true },
)

watch(open, (isOpen) => {
  document.body.style.overflow = isOpen ? 'hidden' : ''
  if (!isOpen) return
  void nextTick(() => {
    panelRef.value?.focus()
  })
}, { immediate: true })

onMounted(() => {
  document.addEventListener('keydown', onKeydown)
})

onUnmounted(() => {
  ticket += 1
  document.removeEventListener('keydown', onKeydown)
  document.body.style.overflow = ''
})
</script>

<template>
  <Teleport to="body">
    <Transition name="modal" appear>
      <div
        v-if="open && player"
        class="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
        role="presentation"
        @click="onBackdrop"
      >
        <div
          ref="panelRef"
          class="relative max-h-[90vh] w-full max-w-6xl overflow-y-auto rounded-3xl border border-line bg-surface p-6 shadow-2xl"
          role="dialog"
          aria-modal="true"
          aria-labelledby="player-season-stats-title"
          tabindex="-1"
          @click.stop
        >
          <button
            type="button"
            class="absolute right-4 top-4 rounded-lg p-1.5 text-muted transition hover:bg-surface-2 hover:text-fg"
            aria-label="Zamknij"
            @click="close"
          >
            <X class="size-5" aria-hidden="true" />
          </button>

          <p class="label text-accent">Sezon</p>
          <h2 id="player-season-stats-title" class="pr-10 font-display text-2xl font-black uppercase italic leading-tight">
            {{ playerName }}
          </h2>
          <p class="mt-1 text-sm text-muted">Statystyki po kolejnych kolejkach.</p>

          <div v-if="loading" class="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3" aria-hidden="true">
            <div v-for="index in 6" :key="index" class="h-44 animate-pulse rounded-2xl bg-surface-2" />
          </div>
          <p v-else-if="error" class="mt-6 rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">
            {{ error }}
          </p>
          <p v-else-if="season.points.length === 0" class="mt-6 text-sm text-muted">
            Brak rozegranych kolejek w tym sezonie.
          </p>
          <div v-else class="mt-6 flex flex-col gap-4">
            <div class="grid grid-cols-1 gap-4 md:grid-cols-3">
              <section
                v-for="chart in runningCharts"
                :key="chart.key"
                class="flex flex-col gap-2 rounded-2xl border border-line bg-surface-2 p-4"
                :aria-label="chart.title"
              >
                <div class="flex items-end justify-between gap-2">
                  <h3 class="min-w-0 font-display text-lg font-black uppercase leading-tight">{{ chart.title }}</h3>
                  <p
                    class="shrink-0 font-display text-lg font-black tabular-nums"
                    :class="hot(chart.key) ? 'text-lime' : 'text-fg'"
                  >
                    {{ shown(chart.key) }}
                  </p>
                </div>
                <p class="min-h-4 text-[10px] font-bold uppercase tracking-wide text-lime">
                  <template v-if="hot(chart.key) && focus">Kolejka {{ focus.round || '—' }}</template>
                </p>
                <StatSeasonChart
                  bare
                  :stat="chart.key"
                  :title="chart.title"
                  :points="season.points"
                  @hover="onHover(chart.key, $event)"
                />
              </section>
            </div>

            <div class="grid grid-cols-1 gap-4 md:grid-cols-3">
              <section
                v-for="section in countSections"
                :key="section.key"
                class="flex flex-col gap-2 rounded-2xl border border-line bg-surface-2 p-4"
                :aria-label="section.title"
              >
                <div class="flex items-end justify-between gap-2">
                  <h3 class="min-w-0 font-display text-lg font-black uppercase leading-tight">{{ section.title }}</h3>
                  <p
                    class="shrink-0 font-display text-lg font-black tabular-nums"
                    :class="hot(section.key) ? 'text-lime' : 'text-fg'"
                  >
                    {{ shown(section.key) }}
                  </p>
                </div>
                <p class="min-h-4 text-[10px] font-bold uppercase tracking-wide text-lime">
                  <template v-if="hot(section.key) && focus">Kolejka {{ focus.round || '—' }}</template>
                </p>
                <StatSeasonChart
                  bare
                  :stat="section.key"
                  :title="section.title"
                  :points="season.points"
                  @hover="onHover(section.key, $event)"
                />
                <p v-if="section.events.length === 0" class="text-sm text-muted">{{ section.empty }}</p>
                <ul v-else class="flex flex-col gap-1.5">
                  <li
                    v-for="(event, index) in section.events"
                    :key="`${section.key}-${event.round}-${index}`"
                    class="flex items-center justify-between gap-2 text-xs"
                  >
                    <span class="min-w-0 truncate text-muted">
                      Kolejka {{ event.round || '—' }} · vs {{ event.opponent }}
                    </span>
                    <span class="shrink-0 font-display font-bold tabular-nums text-fg">
                      {{ section.unit(event.value) }}
                    </span>
                  </li>
                </ul>
              </section>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
