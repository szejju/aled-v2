<script setup lang="ts">
/**
 * Maszyna losująca grupy dywizji.
 * Wygląd transmisji Amatorskiej Ligi e-Darta. Składy wracają do formularza struktury.
 * Tryb LIVE: pełny ekran 100vw×100vh i wyśrodkowany kadr 9:16 pod TikTok.
 */
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import { useGroupDrawSession } from '@/composables/useGroupDrawSession'
import DrawRosterPicker from './DrawRosterPicker.vue'
import {
  formatDrawAverage,
  MAX_GROUPS,
  type DrawEntrant,
  type GroupDrawDraft,
  type StagedDraw,
} from '@/utils/groupDraw'

const props = withDefaults(defineProps<{
  level: string
  groupCount: number
  players: DrawEntrant[]
  extras: DrawEntrant[]
  statsReady: boolean
  draft?: GroupDrawDraft | null
  draftReady?: boolean
  persist?: boolean
  draftStatus?: 'idle' | 'saving' | 'saved' | 'error'
  draftError?: string
}>(), {
  draft: null,
  draftReady: true,
  persist: true,
  draftStatus: 'idle',
  draftError: '',
})

const emit = defineEmits<{
  close: []
  apply: [payload: StagedDraw]
  layout: [payload: GroupDrawDraft]
}>()

const panel = ref<HTMLElement | null>(null)
const stageRoot = ref<HTMLElement | null>(null)
const liveOn = ref(false)
let heldFullscreen = false
const session = useGroupDrawSession(props, {
  onApply: (payload) => emit('apply', payload),
  onDraft: (payload) => emit('layout', payload),
})

const {
  mode,
  localGroupCount,
  pots,
  groups,
  shownPot,
  drumTiles,
  highlightedId,
  freshId,
  targetGroup,
  banner,
  error,
  overflowPot,
  addable,
  copyLabel,
  lockedHint,
  spinning,
  autoOn,
  canEdit,
  done,
  assignedCount,
  remainingCount,
  pristine,
  stepDisabled,
  autoDisabled,
  canResetDraw,
  autoLabel,
  nextCue,
  soundOn,
  startSession,
  setMode,
  onGroupInput,
  focusPot,
  clickTile,
  onPotSelect,
  removePlayer,
  addPlayers,
  resetPots,
  resetDraw,
  drawNext,
  toggleAuto,
  toggleSound,
  copyResults,
  apply,
  tryDismiss,
} = session

const liveGroupsClass = computed(() => {
  const count = groups.value.length
  if (count > 4) return 'min-h-0 flex-1 auto-rows-[minmax(7.5rem,auto)] grid-cols-2 gap-2 overflow-y-auto'
  if (count > 2) return 'min-h-0 flex-1 grid-cols-2 grid-rows-2 gap-2'
  if (count > 1) return 'min-h-0 flex-1 grid-cols-2 grid-rows-1 gap-2'
  return 'min-h-0 flex-1 grid-cols-1 grid-rows-1 gap-2'
})

function dismiss(via: 'backdrop' | 'close') {
  if (tryDismiss(via)) emit('close')
}

function isFormField(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  const field = target.closest('textarea, select, [contenteditable="true"], input')
  if (!(field instanceof HTMLInputElement)) return field !== null
  const type = field.type
  return type !== 'button' && type !== 'submit' && type !== 'reset'
}

function enterLive() {
  const node = stageRoot.value
  liveOn.value = true
  if (!node || document.fullscreenElement === node) return
  // Gest kliknięcia musi dojść do requestFullscreen bez await, inaczej przeglądarka go odrzuca.
  void node.requestFullscreen().catch(() => {
    // Kadr 100vw×100vh zostaje, gdy przeglądarka odrzuci pełny ekran.
  })
}

async function exitLive() {
  liveOn.value = false
  heldFullscreen = false
  const node = stageRoot.value
  if (node && document.fullscreenElement === node) {
    try {
      await document.exitFullscreen()
    } catch {
      /* pełny ekran już zdjęty */
    }
  }
}

function toggleLive() {
  if (liveOn.value) void exitLive()
  else enterLive()
}

function onFullscreenChange() {
  const active = document.fullscreenElement === stageRoot.value
  if (active) {
    heldFullscreen = true
    return
  }
  if (!heldFullscreen) return
  heldFullscreen = false
  liveOn.value = false
}

function onTileClick(id: string) {
  if (liveOn.value) return
  clickTile(id)
}

function onKey(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    if (liveOn.value) {
      void exitLive()
      return
    }
    dismiss('close')
    return
  }
  if (event.code !== 'Space' && event.key !== ' ') return
  if (event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return
  if (isFormField(event.target)) return
  event.preventDefault()
  if (event.repeat || spinning.value) return
  void drawNext()
}

onMounted(() => {
  startSession()
  document.body.style.overflow = 'hidden'
  window.addEventListener('keydown', onKey)
  document.addEventListener('fullscreenchange', onFullscreenChange)
  void nextTick(() => panel.value?.focus())
})

onUnmounted(() => {
  document.body.style.overflow = ''
  window.removeEventListener('keydown', onKey)
  document.removeEventListener('fullscreenchange', onFullscreenChange)
  if (document.fullscreenElement === stageRoot.value) {
    void document.exitFullscreen().catch(() => {})
  }
})
</script>

<template>
  <Teleport to="body">
    <div
      ref="stageRoot"
      class="force-dark fixed inset-0 z-[99999] flex items-center justify-center"
      :class="liveOn ? 'live-root' : 'p-3 sm:p-5'"
      role="presentation"
    >
      <div v-show="!liveOn" class="absolute inset-0 bg-black/80" @click="dismiss('backdrop')" />
      <aside v-if="liveOn" class="live-dock" aria-label="Sterowanie transmisją">
        <button
          type="button"
          class="rounded-xl bg-[#9BE22D] px-4 py-3 font-display text-sm font-black uppercase tracking-wide text-[#06090f] disabled:opacity-40"
          :disabled="stepDisabled"
          aria-keyshortcuts="Space"
          @click="drawNext"
        >
          🎯 Losuj kolejnego
        </button>
        <button
          type="button"
          class="rounded-xl border border-[#9BE22D]/50 px-4 py-3 font-display text-sm font-black uppercase tracking-wide text-[#9BE22D] disabled:opacity-40"
          :disabled="autoDisabled"
          @click="toggleAuto"
        >
          {{ autoLabel }}
        </button>
        <p class="text-[10px] font-bold uppercase tracking-widest text-white/45">Spacja — losuj kolejnego</p>
      </aside>
      <div
        ref="panel"
        class="relative flex min-h-0 flex-col overflow-hidden border border-[#9BE22D]/35 bg-[#06090f] text-fg"
        :class="liveOn
          ? 'live-frame'
          : 'h-[min(920px,calc(100vh-1.5rem))] w-full max-w-6xl rounded-3xl shadow-[0_0_48px_rgba(155,226,45,0.12)]'"
        role="dialog"
        aria-modal="true"
        aria-labelledby="group-draw-title"
        tabindex="-1"
        @click.stop
      >
        <header
          class="flex shrink-0 justify-between border-b border-white/10"
          :class="liveOn ? 'flex-col gap-2 px-3 py-2' : 'flex-wrap items-start gap-3 px-4 py-4 sm:px-6'"
        >
          <div class="min-w-0">
            <p class="label text-[#9BE22D]">Amatorska Liga e-Darta</p>
            <h2
              id="group-draw-title"
              class="font-display font-black uppercase italic leading-none text-white"
              :class="liveOn ? 'text-2xl' : 'text-3xl'"
            >
              Maszyna losująca grupy
            </h2>
            <p v-if="liveOn" class="mt-1 text-xs font-bold uppercase tracking-widest text-white/70">
              Dywizja {{ level }}
            </p>
            <p v-else class="mt-1 text-sm text-white/70">
              Dywizja {{ level }}
              <span aria-hidden="true"> · </span>
              {{ players.length }} w dywizji
              <span aria-hidden="true"> · </span>
              grup docelowych: {{ localGroupCount }}
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2" :class="liveOn ? 'w-full justify-end' : ''">
            <span
              v-if="spinning || autoOn"
              class="label inline-flex items-center gap-2 rounded-full border border-[#9BE22D]/40 px-3 py-1 text-[#9BE22D]"
            >
              <span class="h-2 w-2 animate-pulse-dot rounded-full bg-[#9BE22D]" aria-hidden="true" />
              Live
            </span>
            <button
              type="button"
              class="rounded-full border px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest"
              :class="liveOn
                ? 'border-[#9BE22D] bg-[#9BE22D] text-[#06090f]'
                : 'border-white/15 text-white/80 hover:border-[#9BE22D] hover:text-[#9BE22D]'"
              :aria-pressed="liveOn"
              @click="toggleLive"
            >
              📺 Tryb LIVE
            </button>
            <button
              v-if="liveOn"
              type="button"
              class="live-header-draw rounded-full bg-[#9BE22D] px-3 py-1.5 text-[10px] font-black uppercase tracking-widest text-[#06090f] disabled:opacity-40"
              :disabled="stepDisabled"
              aria-keyshortcuts="Space"
              aria-label="Losuj kolejnego"
              @click="drawNext"
            >
              Losuj
            </button>
            <button
              v-if="liveOn && done"
              type="button"
              class="rounded-full bg-[#9BE22D] px-3 py-1.5 text-[10px] font-black uppercase tracking-widest text-[#06090f]"
              @click="apply"
            >
              Przenieś składy
            </button>
            <button
              type="button"
              class="rounded-full border px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest"
              :class="soundOn ? 'border-[#9BE22D]/60 text-[#9BE22D]' : 'border-white/15 text-white/50'"
              :aria-pressed="soundOn"
              @click="toggleSound"
            >
              Dźwięk {{ soundOn ? 'ON' : 'OFF' }}
            </button>
            <button
              type="button"
              class="grid h-10 w-10 place-items-center rounded-full border border-white/15 text-lg text-white hover:border-[#9BE22D] hover:text-[#9BE22D]"
              aria-label="Zamknij"
              @click="dismiss('close')"
            >
              ✕
            </button>
          </div>
        </header>

        <p
          v-if="lockedHint"
          class="shrink-0 bg-[#9BE22D]/15 px-4 py-2 text-center text-xs font-bold uppercase tracking-widest text-[#9BE22D]"
        >
          Losowanie trwa. Zamknij przyciskiem ✕.
        </p>

        <div
          class="flex min-h-0 w-full flex-1 flex-col"
          :class="liveOn ? 'overflow-hidden' : 'overflow-y-auto'"
        >
        <div v-show="!liveOn" class="shrink-0 space-y-2 border-b border-white/10 px-4 py-3 sm:px-6">
          <div class="flex flex-wrap items-end gap-3">
            <div class="flex rounded-full border border-white/10 p-1">
              <button
                type="button"
                class="rounded-full px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest"
                :class="mode === 'pots' ? 'bg-[#9BE22D] text-[#06090f]' : 'text-white/70'"
                :disabled="!canEdit"
                @click="setMode('pots')"
              >
                Koszyki
              </button>
              <button
                type="button"
                class="rounded-full px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest"
                :class="mode === 'open' ? 'bg-[#9BE22D] text-[#06090f]' : 'text-white/70'"
                :disabled="!canEdit"
                @click="setMode('open')"
              >
                1 pula
              </button>
            </div>
            <label class="text-[10px] font-bold uppercase tracking-widest text-white/50">
              Grupy
              <input
                class="ml-2 w-16 rounded-xl border border-white/15 bg-white/5 px-2 py-1.5 text-sm font-bold text-white disabled:opacity-50"
                type="number"
                min="1"
                :max="MAX_GROUPS"
                :value="localGroupCount"
                :disabled="!canEdit"
                @change="onGroupInput"
                @wheel.prevent
              />
            </label>
            <div class="flex flex-wrap gap-1">
              <span
                v-for="group in groups"
                :key="group.letter"
                class="rounded-md border border-white/10 px-2 py-1 font-display text-sm font-bold text-white/80"
              >
                {{ group.letter }}
              </span>
            </div>
          </div>

          <p v-if="draftReady === false" class="text-xs text-white/55">Wczytuję zapisany układ koszyków…</p>
          <p v-else-if="draftStatus === 'saving'" class="text-xs text-white/55">Zapisuję układ…</p>
          <p v-else-if="draftError" class="text-xs font-bold text-red-400">{{ draftError }}</p>
          <p v-else-if="canEdit && draftStatus === 'saved'" class="text-xs text-[#9BE22D]">
            Układ zapisany. Można go zmieniać, dopóki nie wystartuje losowanie.
          </p>
          <p v-else-if="canEdit" class="text-xs text-white/55">
            Całą dywizję albo zaznaczonych dodajesz jednym kliknięciem. Układ zostaje do startu losowania.
          </p>
          <p v-else-if="assignedCount > 0" class="text-xs text-white/55">
            Losowanie wystartowało. Koszyki i pula są zamknięte. „Losuj od nowa” wraca do układu sprzed startu.
          </p>
          <p v-if="!statsReady && pristine && mode === 'pots'" class="text-xs text-white/55">
            Średnie jeszcze się wczytują. Koszyki ułożą się ponownie, dopóki nie ruszysz składu.
          </p>
          <p v-else-if="!statsReady" class="text-xs text-white/55">
            Średnie jeszcze się wczytują. Ręczny układ zostaje.
          </p>
          <p v-if="canEdit && mode === 'pots'" class="text-xs text-white/55">
            Kliknij zawodnika, żeby przenieść go do kolejnego koszyka. Lista na kafelku ustawia koszyk wprost.
          </p>
        </div>

        <div
          class="grid w-full gap-0"
          :class="liveOn
            ? 'min-h-0 flex-1 basis-0 grid-rows-[minmax(0,1.05fr)_minmax(0,0.95fr)] overflow-hidden'
            : 'grid-cols-1 md:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]'"
        >
          <section
            class="flex flex-col border-white/10"
            :class="liveOn ? 'min-h-0 gap-2 overflow-hidden p-3' : 'gap-3 p-4 sm:p-5 md:border-r'"
          >
            <div v-if="!liveOn && draftReady !== false && canEdit" class="shrink-0 space-y-2">
              <DrawRosterPicker :players="addable" :mode="mode" @add="addPlayers" />
              <button
                type="button"
                class="rounded-xl border border-white/15 px-3 py-2 text-[10px] font-bold uppercase tracking-widest text-white"
                @click="resetPots"
              >
                {{ mode === 'pots' ? 'Resetuj koszyki' : 'Resetuj pulę' }}
              </button>
            </div>
            <div v-if="mode === 'pots' && !liveOn" class="flex shrink-0 gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Koszyki">
              <button
                v-for="(pot, index) in pots"
                :key="index"
                type="button"
                role="tab"
                class="shrink-0 rounded-full border px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest"
                :class="index === shownPot
                  ? 'border-[#9BE22D] text-[#9BE22D] shadow-[0_0_18px_rgba(155,226,45,0.35)]'
                  : 'border-white/10 text-white/55'"
                :aria-selected="index === shownPot"
                @click="focusPot(index)"
              >
                Koszyk {{ index + 1 }}
                <span class="tabular-nums">· {{ pot.length }}</span>
              </button>
            </div>
            <p
              v-else-if="mode === 'pots'"
              class="shrink-0 font-display text-sm font-black uppercase tracking-widest text-[#9BE22D]"
            >
              Koszyk {{ shownPot + 1 }}
              <span class="tabular-nums text-white/55">· {{ drumTiles.length }}</span>
            </p>
            <p v-else class="label shrink-0 text-[#9BE22D]">Jedna pula · {{ remainingCount }}</p>

            <p v-if="overflowPot !== null" class="text-xs font-bold text-red-400">
              Koszyk {{ overflowPot + 1 }} ma więcej zawodników niż grup. Przenieś nadmiar, zanim ruszysz bęben.
            </p>
            <p v-if="error" class="text-xs font-bold text-red-400">{{ error }}</p>

            <div :class="liveOn ? 'min-h-0 flex-1 overflow-y-auto' : ''">
            <div
              class="grid gap-2"
              :class="liveOn
                ? ['grid-cols-2', drumTiles.length <= 4 ? 'h-full auto-rows-fr' : '']
                : 'grid-cols-2 sm:grid-cols-3'"
            >
              <div
                v-for="tile in drumTiles"
                :key="tile.id"
                class="rounded-2xl border bg-white/[0.03] text-left transition-shadow"
                :class="[
                  liveOn ? 'px-3 py-2' : 'px-3 py-3',
                  highlightedId === tile.id
                    ? 'border-[#9BE22D] shadow-[0_0_22px_rgba(155,226,45,0.45)]'
                    : 'border-white/10',
                  !liveOn && canEdit && mode === 'pots' && pots.length > 1 ? 'cursor-pointer' : 'cursor-default',
                ]"
                :title="!liveOn && canEdit && mode === 'pots' ? 'Przenieś do kolejnego koszyka' : tile.name"
                @click="onTileClick(tile.id)"
              >
                <p
                  class="font-display uppercase leading-tight text-white"
                  :class="liveOn ? 'line-clamp-2 text-lg font-bold leading-tight' : 'truncate text-lg font-bold'"
                >{{ tile.name }}</p>
                <p
                  class="mt-1 truncate"
                  :class="liveOn ? 'text-xs text-white/60' : 'text-[10px] text-white/55'"
                  :title="tile.averageLabel"
                >
                  śr. {{ formatDrawAverage(tile.average) }}
                </p>
                <p
                  v-show="!liveOn"
                  class="truncate text-[10px] uppercase tracking-wide text-[#9BE22D]/80"
                >{{ tile.divisionLabel }}</p>
                <div v-if="canEdit && !liveOn" class="mt-2 flex items-center gap-1" @click.stop>
                  <select
                    v-if="mode === 'pots'"
                    class="min-w-0 flex-1 rounded-lg border border-white/15 bg-[#121820] px-1.5 py-1 text-[10px] text-white"
                    :value="shownPot"
                    @change="onPotSelect(tile.id, $event)"
                  >
                    <option v-for="(_pot, index) in pots" :key="index" :value="index">K{{ index + 1 }}</option>
                  </select>
                  <button
                    type="button"
                    class="rounded-lg border border-white/15 px-2 py-1 text-[10px] font-bold uppercase tracking-widest text-white/70 hover:text-red-300"
                    @click="removePlayer(tile.id)"
                  >
                    Usuń
                  </button>
                </div>
              </div>
            </div>
            <p v-if="drumTiles.length === 0" class="text-sm text-white/50">
              {{ remainingCount === 0 && assignedCount === 0 ? 'Brak zawodników. Dodaj ich z listy powyżej.' : 'Ten koszyk jest pusty.' }}
            </p>
            </div>

            <div
              class="shrink-0 rounded-2xl border border-[#9BE22D]/30 bg-[#9BE22D]/5"
              :class="liveOn ? 'px-3 py-3' : 'px-4 py-4'"
              aria-live="assertive"
            >
              <p v-if="done" class="label mb-1 text-[#9BE22D]">Losowanie zakończone</p>
              <p
                v-if="banner"
                class="font-display font-black uppercase text-[#9BE22D] text-glow"
                :class="liveOn ? 'text-4xl leading-[1.05]' : 'text-2xl leading-tight sm:text-3xl'"
              >
                Wylosowano: {{ banner.name }} ➔ Grupa {{ banner.letter }}
              </p>
              <p
                v-else
                class="font-display font-black uppercase text-white/35"
                :class="liveOn ? 'text-3xl' : 'text-2xl'"
              >Bęben gotowy</p>
              <p class="mt-2 text-white/55" :class="liveOn ? 'text-sm' : 'text-xs'">{{ nextCue }} · w bębnie {{ remainingCount }}</p>
            </div>
          </section>

          <section
            class="min-h-0"
            :class="liveOn ? 'flex flex-col overflow-hidden p-3 pt-1' : 'overflow-y-auto p-4 sm:p-5'"
            aria-label="Składy grup"
          >
            <h3 v-show="!liveOn" class="font-display text-xl font-black uppercase italic text-white">Składy</h3>
            <div class="grid min-h-0" :class="liveOn ? liveGroupsClass : ['mt-3 gap-3', groups.length > 1 ? 'sm:grid-cols-2' : '']">
              <article
                v-for="(group, index) in groups"
                :key="group.letter"
                class="rounded-2xl border bg-white/[0.03] p-3"
                :class="[
                  liveOn ? 'flex h-full min-h-0 flex-col overflow-hidden' : '',
                  targetGroup === index
                    ? 'border-[#9BE22D] shadow-[0_0_22px_rgba(155,226,45,0.45)]'
                    : 'border-white/10',
                ]"
              >
                <header class="mb-2 flex shrink-0 items-baseline justify-between gap-2">
                  <h4
                    class="font-display font-black uppercase text-white"
                    :class="liveOn ? 'text-2xl' : 'text-lg'"
                  >{{ group.label }}</h4>
                  <span class="tabular-nums text-white/45" :class="liveOn ? 'text-sm' : 'text-xs'">{{ group.players.length }}</span>
                </header>
                <p v-if="group.players.length === 0" class="text-white/40" :class="liveOn ? 'text-sm' : 'text-xs'">Czeka na losowanie</p>
                <TransitionGroup
                  name="draw-slot"
                  tag="ol"
                  class="relative flex flex-col"
                  :class="liveOn ? 'min-h-0 flex-1 gap-2 overflow-y-auto' : 'gap-1.5'"
                >
                  <li
                    v-for="(player, playerIndex) in group.players"
                    :key="player.id"
                    class="flex gap-2 rounded-xl border border-white/10"
                    :class="[liveOn ? 'items-start px-2.5 py-2' : 'items-center px-2 py-1.5', { 'is-fresh': freshId === player.id }]"
                  >
                    <span
                      class="shrink-0 text-center font-display font-bold text-[#9BE22D]"
                      :class="liveOn ? 'w-7 text-lg leading-tight' : 'w-5 text-sm'"
                    >{{ playerIndex + 1 }}</span>
                    <span v-if="liveOn" class="min-w-0 flex-1">
                      <span class="block line-clamp-2 text-xl font-black leading-tight text-white sm:text-2xl">{{ player.name }}</span>
                      <span class="mt-0.5 block text-xs tabular-nums text-white/50">{{ formatDrawAverage(player.average) }}</span>
                    </span>
                    <template v-else>
                      <span class="min-w-0 flex-1 truncate text-sm font-bold text-white">{{ player.name }}</span>
                      <span class="shrink-0 text-[10px] tabular-nums text-white/50">{{ formatDrawAverage(player.average) }}</span>
                    </template>
                  </li>
                </TransitionGroup>
              </article>
            </div>
          </section>
        </div>
        </div>

        <footer v-show="!liveOn" class="shrink-0 space-y-3 border-t border-white/10 px-4 py-4 sm:px-6">
          <div class="flex flex-wrap gap-2">
            <button
              type="button"
              class="rounded-xl bg-[#9BE22D] px-4 py-3 font-display text-sm font-black uppercase tracking-wide text-[#06090f] disabled:opacity-40"
              :disabled="stepDisabled"
              aria-keyshortcuts="Space"
              title="Spacja"
              @click="drawNext"
            >
              🎯 Losuj kolejnego
            </button>
            <button
              type="button"
              class="rounded-xl border border-[#9BE22D]/50 px-4 py-3 font-display text-sm font-black uppercase tracking-wide text-[#9BE22D] disabled:opacity-40"
              :disabled="autoDisabled"
              @click="toggleAuto"
            >
              {{ autoLabel }}
            </button>
            <button
              v-if="canResetDraw"
              type="button"
              class="rounded-xl border border-white/15 px-4 py-3 text-[10px] font-bold uppercase tracking-widest text-white/70"
              @click="resetDraw"
            >
              Losuj od nowa
            </button>
            <button
              type="button"
              class="rounded-xl border border-white/15 px-4 py-3 text-[10px] font-bold uppercase tracking-widest text-white disabled:opacity-40"
              :disabled="assignedCount === 0"
              @click="copyResults"
            >
              {{ copyLabel }}
            </button>
          </div>
          <button
            v-if="done"
            type="button"
            class="w-full rounded-xl bg-[#9BE22D] px-4 py-3.5 font-display text-base font-black uppercase tracking-wide text-[#06090f] shadow-[0_0_22px_rgba(155,226,45,0.45)]"
            @click="apply"
          >
            ✅ Przenieś składy na kolejny sezon
          </button>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.live-root {
  width: 100vw;
  height: 100vh;
  max-width: 100vw;
  max-height: 100vh;
  padding: 0;
  overflow: hidden;
  background: #000;
}
.live-frame {
  width: min(100vw, calc(100vh * 9 / 16));
  height: min(100vh, calc(100vw * 16 / 9));
  max-width: 100vw;
  max-height: 100vh;
  border-radius: 0;
  box-shadow: none;
}
.live-dock {
  display: none;
}
.live-header-draw {
  display: inline-flex;
  align-items: center;
}
@media (min-aspect-ratio: 4/3) {
  .live-dock {
    position: absolute;
    z-index: 2;
    left: 1.25rem;
    bottom: 1.25rem;
    display: flex;
    width: 14rem;
    flex-direction: column;
    gap: 0.5rem;
  }
  .live-header-draw {
    display: none;
  }
}
.draw-slot-enter-active,
.draw-slot-move {
  transition: opacity 0.45s ease, transform 0.45s cubic-bezier(0.16, 1, 0.3, 1);
}
.draw-slot-enter-from {
  opacity: 0;
  transform: translate3d(36px, -8px, 0);
}
.is-fresh {
  animation: draw-flash 0.9s ease;
}
@keyframes draw-flash {
  0% {
    box-shadow: 0 0 22px rgba(155, 226, 45, 0.45);
    background-color: rgba(155, 226, 45, 0.22);
  }
  100% {
    box-shadow: 0 0 0 rgba(155, 226, 45, 0);
    background-color: transparent;
  }
}
</style>
