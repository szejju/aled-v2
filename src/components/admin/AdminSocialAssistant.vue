<script setup lang="ts">
/**
 * Asystent materiałów na social: 5 meczów kolejki i osobno osiągnięcia graczy.
 * Kafle kopiują się jako PNG do relacji (9:16) albo na tablicę (4:5).
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { get, ref as dbRef } from 'firebase/database'
import { getDatabaseClient } from '@/services/firebase'
import { getPlayersList } from '@/services/api'
import { errorText } from '@/utils/errorText'
import {
  buildPreview,
  buildRound,
  indexSeasonProfiles,
  listDivisions,
  listGroups,
  listPreviewRounds,
  listRounds,
  parseSocialSchedule,
  type SeasonProfile,
  type SocialMode,
  type SocialSchedule,
  type StoryCard,
} from '@/utils/socialRound'
import {
  cardHeight,
  copyCardPng,
  copyPosterPng,
  downloadCardPng,
  downloadPosterPng,
  drawPoster,
  drawStoryCard,
  ensureCardFonts,
  loadCardLogo,
  posterPreviewHeight,
  posterPreviewWidth,
  previewHeight,
  previewWidth,
  type CardFormat,
} from '@/utils/socialCardCanvas'
import AdminSectionCard from './shared/AdminSectionCard.vue'

const loading = ref(false)
const error = ref('')
const schedule = ref<SocialSchedule>({ results: [], fixtures: [] })
const seasonById = ref<ReadonlyMap<string, SeasonProfile>>(new Map())
const mode = ref<SocialMode>('summary')
const roundKey = ref('')
const divisionKey = ref('')
const groupKey = ref('')
const matchCount = ref(4)
const format = ref<CardFormat>('board')
const hint = ref('')
const hintOk = ref(true)
const busyId = ref('')
const canvases = new Map<string, HTMLCanvasElement>()
let paintToken = 0

const source = computed(() => (mode.value === 'preview' ? schedule.value.fixtures : schedule.value.results))
const rounds = computed(() => (
  mode.value === 'preview'
    ? listPreviewRounds(schedule.value.fixtures, schedule.value.results)
    : listRounds(source.value)
))
const divisions = computed(() => listDivisions(source.value, roundKey.value))
const groups = computed(() => listGroups(source.value, roundKey.value, divisionKey.value))
const pack = computed(() => {
  if (!roundKey.value) return null
  const options = {
    divisionKey: divisionKey.value,
    groupKey: groupKey.value,
    limit: matchCount.value,
  }
  return mode.value === 'preview'
    ? buildPreview(schedule.value.fixtures, roundKey.value, { ...options, profiles: seasonById.value })
    : buildRound(schedule.value.results, roundKey.value, options)
})

watch(rounds, (options) => {
  if (options.some((round) => round.key === roundKey.value)) return
  if (mode.value === 'preview') {
    roundKey.value = options[0]?.key ?? ''
    return
  }
  roundKey.value = options.find((round) => round.played >= 5)?.key ?? options[0]?.key ?? ''
})
watch(divisions, (options) => {
  if (divisionKey.value && !options.some((option) => option.key === divisionKey.value)) divisionKey.value = ''
})
watch(groups, (options) => {
  if (groupKey.value && !options.some((option) => option.key === groupKey.value)) groupKey.value = ''
})
const sections = computed(() => {
  if (!pack.value) return []
  if (mode.value === 'preview') {
    return [{
      title: 'Pojedyncze kafle',
      empty: 'W tej kolejce nie ma meczów do zapowiedzi.',
      cards: pack.value.matches,
    }]
  }
  return [
    {
      title: 'Pojedyncze kafle',
      empty: 'W tej kolejce nie ma jeszcze zatwierdzonych meczów.',
      cards: pack.value.matches,
    },
    {
      title: 'Osiągnięcia graczy',
      empty: 'Brak finiszu 80+, short lega do 15 lotek, 2×180 albo średniej 70+.',
      cards: pack.value.achievements,
    },
  ]
})

const posterBusy = computed(() => {
  const id = pack.value?.poster.id
  return id != null && (busyId.value === id || busyId.value === `${id}:save`)
})

const poolNote = computed(() => {
  const count = pack.value?.pool ?? 0
  if (mode.value === 'preview') {
    if (count === 1) return 'Jedyny mecz do rozegrania w tym filtrze. Na grafice jest najbliższy termin.'
    return `Spośród ${count} meczów do rozegrania. Na grafice są najbliższe terminy.`
  }
  if (count === 1) return 'Jedyny zatwierdzony mecz tej kolejki. Walkowery i Dywizja 0 są pominięte.'
  return `Spośród ${count} zatwierdzonych meczów tej kolejki. Walkowery i Dywizja 0 są pominięte.`
})

function setCanvas(id: string, el: unknown) {
  if (el instanceof HTMLCanvasElement) canvases.set(id, el)
  else canvases.delete(id)
}

async function loadSchedule() {
  if (loading.value) return
  loading.value = true
  error.value = ''
  try {
    const [snap, players] = await Promise.all([
      get(dbRef(getDatabaseClient(), 'schedule')),
      getPlayersList({}).catch(() => null),
    ])
    schedule.value = parseSocialSchedule(snap.val())
    seasonById.value = indexSeasonProfiles(players?.players ?? [])
    if (!players) {
      hintOk.value = false
      hint.value = 'Nie udało się dociągnąć średniej, power rankingu i dabli.'
    }
  } catch (err: unknown) {
    error.value = errorText(err)
  } finally {
    loading.value = false
  }
}

async function paint() {
  const token = ++paintToken
  await nextTick()
  const cards = [...(pack.value?.matches ?? []), ...(pack.value?.achievements ?? [])]
  const poster = pack.value?.poster
  if (token !== paintToken || (cards.length === 0 && !poster?.rows.length)) return
  await ensureCardFonts()
  const logo = await loadCardLogo()
  if (token !== paintToken) return
  const height = cardHeight(format.value)
  const posterEl = canvases.get('poster')
  if (poster && poster.rows.length > 0 && posterEl) drawPoster(posterEl, poster, logo, height)
  for (const card of cards) {
    const canvas = canvases.get(card.id)
    if (!canvas) continue
    drawStoryCard(canvas, card, logo, height)
  }
}

watch([pack, format], () => void paint(), { flush: 'post' })

async function copyPoster() {
  const poster = pack.value?.poster
  if (!poster || busyId.value) return
  busyId.value = poster.id
  hint.value = ''
  try {
    const result = await copyPosterPng(poster, format.value)
    hintOk.value = true
    hint.value = result === 'copied'
      ? 'Grafika jest w schowku. Wklej ją w relację albo na tablicę.'
      : 'Przeglądarka nie przyjęła obrazka do schowka. Zapisałem plik PNG.'
  } catch (err: unknown) {
    hintOk.value = false
    hint.value = errorText(err)
  } finally {
    busyId.value = ''
  }
}

async function downloadPoster() {
  const poster = pack.value?.poster
  if (!poster || busyId.value) return
  busyId.value = `${poster.id}:save`
  hint.value = ''
  try {
    await downloadPosterPng(poster, format.value)
    hintOk.value = true
    hint.value = 'Grafika pobrana jako plik PNG.'
  } catch (err: unknown) {
    hintOk.value = false
    hint.value = errorText(err)
  } finally {
    busyId.value = ''
  }
}

async function copyImage(card: StoryCard) {
  if (busyId.value) return
  busyId.value = card.id
  hint.value = ''
  try {
    const result = await copyCardPng(card, format.value)
    hintOk.value = true
    hint.value = result === 'copied'
      ? 'Kafelek jest w schowku. Wklej go w relację albo na tablicę.'
      : 'Przeglądarka nie przyjęła obrazka do schowka. Zapisałem plik PNG.'
  } catch (err: unknown) {
    hintOk.value = false
    hint.value = errorText(err)
  } finally {
    busyId.value = ''
  }
}

async function downloadImage(card: StoryCard) {
  if (busyId.value) return
  busyId.value = `${card.id}:save`
  hint.value = ''
  try {
    await downloadCardPng(card, format.value)
    hintOk.value = true
    hint.value = 'Kafelek pobrany jako plik PNG.'
  } catch (err: unknown) {
    hintOk.value = false
    hint.value = errorText(err)
  } finally {
    busyId.value = ''
  }
}

async function copyText(text: string) {
  hint.value = ''
  try {
    await navigator.clipboard.writeText(text)
    hintOk.value = true
    hint.value = 'Tekst skopiowany.'
  } catch (err: unknown) {
    hintOk.value = false
    hint.value = errorText(err)
  }
}

onMounted(() => void loadSchedule())
</script>

<template>
  <AdminSectionCard
    title="Asystent social media"
    dot-color="bg-lime"
    description="Podsumowanie składa wyniki, zapowiedź te same filtry na mecze, które dopiero się odbędą. Dywizja, grupa i liczba meczów na grafice działają tak samo."
  >
    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <label class="block min-w-0">
        <span class="label mb-1 block text-muted">Kolejka</span>
        <select
          v-model="roundKey"
          :disabled="loading || rounds.length === 0"
          class="w-full rounded-xl border border-line bg-fg/5 px-3 py-2 text-sm text-fg disabled:opacity-50"
        >
          <option v-if="rounds.length === 0" value="">{{ mode === 'preview' ? 'Brak meczów do zapowiedzi' : 'Brak zatwierdzonych meczów' }}</option>
          <option v-for="round in rounds" :key="round.key" :value="round.key">{{ round.label }}</option>
        </select>
      </label>
      <label class="block min-w-0">
        <span class="label mb-1 block text-muted">Dywizja</span>
        <select
          v-model="divisionKey"
          :disabled="loading || divisions.length === 0"
          class="w-full rounded-xl border border-line bg-fg/5 px-3 py-2 text-sm text-fg disabled:opacity-50"
        >
          <option value="">Wszystkie</option>
          <option v-for="division in divisions" :key="division.key" :value="division.key">{{ division.label }}</option>
        </select>
      </label>
      <label class="block min-w-0">
        <span class="label mb-1 block text-muted">Grupa</span>
        <select
          v-model="groupKey"
          :disabled="loading || groups.length === 0"
          class="w-full rounded-xl border border-line bg-fg/5 px-3 py-2 text-sm text-fg disabled:opacity-50"
        >
          <option value="">Wszystkie</option>
          <option v-for="group in groups" :key="group.key" :value="group.key">{{ group.label }}</option>
        </select>
      </label>
      <label class="block min-w-0">
        <span class="label mb-1 block text-muted">Mecze na grafice</span>
        <input
          v-model.number="matchCount"
          type="number"
          min="1"
          max="8"
          class="w-full rounded-xl border border-line bg-fg/5 px-3 py-2 text-sm text-fg"
        />
      </label>
    </div>
    <div class="mt-3 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
      <div class="flex gap-2">
        <button
          type="button"
          class="rounded-xl px-4 py-2 font-display text-[10px] font-extrabold uppercase tracking-widest"
          :class="mode === 'summary' ? 'bg-lime text-on-lime' : 'border border-line bg-fg/5 text-fg/70'"
          @click="mode = 'summary'"
        >
          Podsumowanie
        </button>
        <button
          type="button"
          class="rounded-xl px-4 py-2 font-display text-[10px] font-extrabold uppercase tracking-widest"
          :class="mode === 'preview' ? 'bg-lime text-on-lime' : 'border border-line bg-fg/5 text-fg/70'"
          @click="mode = 'preview'"
        >
          Zapowiedź
        </button>
      </div>
      <div class="flex gap-2">
        <button
          type="button"
          class="rounded-xl px-4 py-2 font-display text-[10px] font-extrabold uppercase tracking-widest"
          :class="format === 'board' ? 'bg-lime text-on-lime' : 'border border-line bg-fg/5 text-fg/70'"
          @click="format = 'board'"
        >
          Tablica 4:5
        </button>
        <button
          type="button"
          class="rounded-xl px-4 py-2 font-display text-[10px] font-extrabold uppercase tracking-widest"
          :class="format === 'story' ? 'bg-lime text-on-lime' : 'border border-line bg-fg/5 text-fg/70'"
          @click="format = 'story'"
        >
          Relacja 9:16
        </button>
      </div>
      <button
        type="button"
        class="rounded-xl border border-line bg-fg/5 px-4 py-2 font-display text-[10px] font-extrabold uppercase tracking-widest text-fg/80 hover:bg-fg/10 disabled:opacity-50"
        :disabled="loading"
        @click="loadSchedule"
      >
        {{ loading ? 'Wczytuję...' : 'Odśwież' }}
      </button>
    </div>

    <p v-if="error" class="mt-4 text-sm font-bold text-red-400">{{ error }}</p>
    <p v-else-if="loading" class="mt-4 text-sm text-muted">Czytam terminarz...</p>
    <template v-else-if="pack">
      <div class="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p class="text-xs text-muted">
          {{ poolNote }}
          <template v-if="mode === 'summary'"> Kolejność: finisz, short leg, 180, średnia i to, jak blisko było.</template>
        </p>
        <button
          type="button"
          class="shrink-0 rounded-xl border border-line bg-fg/5 px-4 py-2 font-display text-[10px] font-extrabold uppercase tracking-widest text-fg hover:bg-fg/10"
          @click="copyText(pack.caption)"
        >
          Kopiuj podpis kolejki
        </button>
      </div>
      <p v-if="hint" class="mt-3 text-sm font-bold" :class="hintOk ? 'text-lime' : 'text-red-400'">{{ hint }}</p>

      <section v-if="pack.poster.rows.length" class="mt-6">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h4 class="font-display text-sm font-extrabold uppercase tracking-widest text-fg">
            {{ mode === 'preview' ? 'Grafika zapowiedzi' : 'Grafika podsumowania' }}
          </h4>
          <div class="flex flex-wrap gap-2">
            <button
              type="button"
              class="rounded-lg bg-lime px-3 py-1.5 font-display text-[10px] font-extrabold uppercase tracking-widest text-on-lime disabled:opacity-50"
              :disabled="posterBusy"
              @click="copyPoster"
            >
              {{ busyId === pack.poster.id ? 'Kopiuję...' : 'Kopiuj grafikę' }}
            </button>
            <button
              type="button"
              class="rounded-lg border border-line bg-fg/5 px-3 py-1.5 font-display text-[10px] font-extrabold uppercase tracking-widest text-fg/80 hover:bg-fg/10 disabled:opacity-50"
              :disabled="posterBusy"
              @click="downloadPoster"
            >
              {{ busyId === `${pack.poster.id}:save` ? 'Pobieram...' : 'Pobierz grafikę' }}
            </button>
            <button
              type="button"
              class="rounded-lg border border-line bg-fg/5 px-3 py-1.5 font-display text-[10px] font-extrabold uppercase tracking-widest text-fg/80 hover:bg-fg/10"
              @click="copyText(pack.poster.caption)"
            >
              Kopiuj tekst
            </button>
          </div>
        </div>
        <canvas
          :ref="(el) => setCanvas('poster', el)"
          :width="posterPreviewWidth()"
          :height="posterPreviewHeight(format)"
          class="mx-auto mt-4 block h-auto w-full max-w-xl rounded-2xl bg-ink"
          :aria-label="pack.poster.caption"
        />
      </section>

      <section v-for="section in sections" :key="section.title" class="mt-8">
        <h4 class="font-display text-sm font-extrabold uppercase tracking-widest text-fg">{{ section.title }}</h4>
        <p v-if="section.cards.length === 0" class="mt-3 text-sm text-muted">{{ section.empty }}</p>
        <div v-else class="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <article v-for="(card, index) in section.cards" :key="card.id" class="min-w-0">
            <canvas
              :ref="(el) => setCanvas(card.id, el)"
              :width="previewWidth()"
              :height="previewHeight(format)"
              class="block h-auto w-full rounded-2xl bg-ink"
              :aria-label="card.caption"
            />
            <p class="mt-2 text-[11px] leading-snug text-muted">
              <span v-if="card.kind === 'match'" class="font-bold text-fg">{{ index + 1 }}. </span>{{ card.because }}
            </p>
            <div class="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                class="rounded-lg bg-lime px-3 py-1.5 font-display text-[10px] font-extrabold uppercase tracking-widest text-on-lime disabled:opacity-50"
                :disabled="busyId === card.id || busyId === `${card.id}:save`"
                @click="copyImage(card)"
              >
                {{ busyId === card.id ? 'Kopiuję...' : 'Kopiuj kafelek' }}
              </button>
              <button
                type="button"
                class="rounded-lg border border-line bg-fg/5 px-3 py-1.5 font-display text-[10px] font-extrabold uppercase tracking-widest text-fg/80 hover:bg-fg/10 disabled:opacity-50"
                :disabled="busyId === card.id || busyId === `${card.id}:save`"
                @click="downloadImage(card)"
              >
                {{ busyId === `${card.id}:save` ? 'Pobieram...' : 'Pobierz kafelek' }}
              </button>
              <button
                type="button"
                class="rounded-lg border border-line bg-fg/5 px-3 py-1.5 font-display text-[10px] font-extrabold uppercase tracking-widest text-fg/80 hover:bg-fg/10"
                @click="copyText(card.caption)"
              >
                Kopiuj tekst
              </button>
            </div>
          </article>
        </div>
      </section>
    </template>
  </AdminSectionCard>
</template>
