<script setup lang="ts">
/**
 * Zapis do Dywizji 0 i umawianie meczów z własnego profilu.
 * Sekcja stoi w miejscu meczów ligowych i znika, gdy zawodnik gra w Głównej Lidze.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import MatchDecisionModal from '@/components/profile/MatchDecisionModal.vue'
import MatchDetailsModal from '@/components/schedule/MatchDetailsModal.vue'
import MatchResultModal from '@/components/schedule/MatchResultModal.vue'
import ProfileMatches, { type MatchEntry, type MatchStatusType } from '@/components/profile/ProfileMatches.vue'
import { useToast } from '@/composables/useToast'
import {
  createDivisionZeroMatch,
  getDivisionZeroSchedule,
  getPlayersList,
  joinDivisionZero,
  respondToMatchDate,
  type ScheduleMatch,
} from '@/services/api'
import Time24Input from '@/components/ui/Time24Input.vue'
import { isDivisionZero, isPlayableDivision } from '@/utils/divisions'
import { errorText } from '@/utils/errorText'
import { localProposalInstant } from '@/utils/roundWindow'

const props = defineProps<{
  playerId: string
  division?: string
  firstName?: string
  lastName?: string
  verifyAvg?: string
  verifyCam?: string
}>()

const emit = defineEmits<{
  (e: 'joined'): void
}>()

const { showToast } = useToast()

const member = computed(() => isDivisionZero(props.division))
const visible = computed(() => !isPlayableDivision(props.division))
const avgOk = computed(() => props.verifyAvg === 'verified')
const camOk = computed(() => props.verifyCam === 'verified')
const ready = computed(() => avgOk.value && camOk.value)

const missingLabel = computed(() => {
  if (!avgOk.value && !camOk.value) return 'Najpierw zweryfikuj średnią i kamerę.'
  if (!avgOk.value) return 'Najpierw zweryfikuj średnią.'
  if (!camOk.value) return 'Najpierw zweryfikuj kamerę.'
  return ''
})

const joining = ref(false)
const arranging = ref(false)
const loading = ref(false)
const opponents = ref<Array<{ id: string; name: string }>>([])
const matches = ref<MatchEntry[]>([])
const details = ref<Record<string, ScheduleMatch>>({})

const helpPinned = ref(false)
const helpHover = ref(false)
const helpRoot = ref<HTMLElement | null>(null)
const showHelp = computed(() => helpPinned.value || helpHover.value)
let helpTimer: ReturnType<typeof setTimeout> | null = null

function openHelp() {
  if (helpTimer) clearTimeout(helpTimer)
  helpHover.value = true
}

function scheduleHelpClose() {
  if (helpTimer) clearTimeout(helpTimer)
  helpTimer = setTimeout(() => {
    helpHover.value = false
  }, 140)
}

function toggleHelp() {
  helpPinned.value = !helpPinned.value
}

function onHelpPointerDown(event: PointerEvent) {
  if (!helpPinned.value) return
  const root = helpRoot.value
  if (root && event.target instanceof Node && root.contains(event.target)) return
  helpPinned.value = false
}

function onHelpKey(event: KeyboardEvent) {
  if (event.key === 'Escape') helpPinned.value = false
}

onMounted(() => {
  document.addEventListener('pointerdown', onHelpPointerDown)
  document.addEventListener('keydown', onHelpKey)
})

onBeforeUnmount(() => {
  if (helpTimer) clearTimeout(helpTimer)
  document.removeEventListener('pointerdown', onHelpPointerDown)
  document.removeEventListener('keydown', onHelpKey)
})

const arrangeOpen = ref(false)
const opponentId = ref('')
const date = ref('')
const time = ref('20:00')
const creating = ref(false)

const decisionOpen = ref(false)
const decisionMatchId = ref('')
const decisionOpponent = ref('')
const decisionDate = ref('')
const decisionTime = ref('')
const deciding = ref(false)

const resultOpen = ref(false)
const resultMatch = ref<ScheduleMatch | null>(null)
const selectedDetail = ref<Record<string, unknown> | null>(null)

function shotLabel(status: string | undefined, name: string): string {
  if (status === 'verified') return ''
  if (status === 'pending') return `${name} czeka na sędziego.`
  if (status === 'rejected') return `${name} została odrzucona. Wgraj ją ponownie.`
  return `${name} nie jest jeszcze zweryfikowana.`
}

const gateNotes = computed(() =>
  [shotLabel(props.verifyAvg, 'Średnia'), shotLabel(props.verifyCam, 'Kamera')].filter(Boolean),
)

function listedStatus(match: ScheduleMatch, mine: boolean): MatchStatusType {
  const status = (match.status ?? '').toLowerCase()
  if (match.hasScore || status === 'played' || status === 'approved') return 'completed'
  if (status === 'pending_result' || status === 'pending_approval') return 'pending_result'
  if (status === 'accepted') return 'scheduled'
  if (status === 'proposed') return mine ? 'proposed' : 'waiting_decision'
  return 'unscheduled'
}

async function loadBoard() {
  if (!member.value || !props.playerId) return
  loading.value = true
  try {
    const [schedule, roster] = await Promise.all([
      getDivisionZeroSchedule({}),
      getPlayersList({}),
    ])
    const rows = schedule.schedule?.flatMap((round) => round.matches) ?? []
    const mine = rows.filter((match) => match.p1Id === props.playerId || match.p2Id === props.playerId)
    const nextDetails: Record<string, ScheduleMatch> = {}
    matches.value = mine.map((match) => {
      nextDetails[match.id] = match
      const home = match.p1Id === props.playerId
      const proposer = match.proposerId === props.playerId || match.proposedBy === props.playerId
      return {
        id: String(match.id),
        opponent: home ? (match.p2Name || 'Rywal') : (match.p1Name || 'Rywal'),
        date: match.displayDate ?? undefined,
        time: match.displayTime ?? undefined,
        proposedTimestamp: typeof match.proposedTimestamp === 'number' ? match.proposedTimestamp : undefined,
        status: listedStatus(match, proposer),
        score1: match.hasScore ? match.score1 ?? null : null,
        score2: match.hasScore ? match.score2 ?? null : null,
        isHome: home,
        isProposer: proposer,
      }
    })
    details.value = nextDetails
    opponents.value = (roster.players ?? [])
      .filter((player) => player.id !== props.playerId && isDivisionZero(player.div) && player.isDisqualified !== true)
      .map((player) => ({
        id: player.id,
        name: `${player.lastName ?? ''} ${player.firstName ?? ''}`.trim() || player.id,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pl'))
  } catch (error: unknown) {
    showToast(errorText(error, 'Nie udało się pobrać Dywizji 0.'), 'error')
  } finally {
    loading.value = false
  }
}

watch(() => [member.value, props.playerId] as const, () => { void loadBoard() }, { immediate: true })

async function join() {
  if (joining.value || !ready.value) return
  joining.value = true
  try {
    const result = await joinDivisionZero({})
    showToast(result.message, 'success')
    emit('joined')
  } catch (error: unknown) {
    showToast(errorText(error, 'Nie udało się zapisać do Dywizji 0.'), 'error')
  } finally {
    joining.value = false
  }
}

function openArrange() {
  opponentId.value = ''
  date.value = ''
  time.value = '20:00'
  arrangeOpen.value = true
}

async function createMatch() {
  const stamp = localProposalInstant(date.value, time.value)
  if (!opponentId.value || stamp == null) {
    showToast('Wybierz rywala, datę i godzinę.', 'error')
    return
  }
  if (stamp <= Date.now()) {
    showToast('Termin musi być w przyszłości.', 'error')
    return
  }
  creating.value = true
  try {
    const result = await createDivisionZeroMatch({
      opponentId: opponentId.value,
      date: date.value,
      time: time.value,
      timestamp: stamp,
    })
    arrangeOpen.value = false
    showToast(result.message, 'success')
    await loadBoard()
  } catch (error: unknown) {
    showToast(errorText(error, 'Nie udało się umówić meczu.'), 'error')
  } finally {
    creating.value = false
  }
}

function onDecide(match: MatchEntry) {
  decisionMatchId.value = match.id
  decisionOpponent.value = match.opponent
  decisionDate.value = match.date ?? ''
  decisionTime.value = match.time ?? ''
  decisionOpen.value = true
}

async function submitDecision(data: {
  matchId: string
  action: 'accept' | 'reject' | 'counter'
  date?: string
  time?: string
  timestamp?: number
  isException?: boolean
  exceptionReason?: string
}) {
  deciding.value = true
  try {
    const result = await respondToMatchDate({ ...data, isCup: false, isDivisionZero: true })
    decisionOpen.value = false
    showToast(result.message, 'success')
    await loadBoard()
  } catch (error: unknown) {
    showToast(errorText(error, 'Nie udało się zapisać decyzji.'), 'error')
  } finally {
    deciding.value = false
  }
}

function onResult(match: MatchEntry) {
  resultMatch.value = details.value[match.id] ?? null
  resultOpen.value = true
}

function onDetails(match: MatchEntry) {
  const raw = details.value[match.id]
  selectedDetail.value = raw ? { ...raw } : null
}
</script>

<template>
  <section v-if="visible" class="w-full space-y-4" aria-labelledby="division-zero-title">
    <div ref="helpRoot" class="relative">
      <div class="flex items-center gap-2">
        <h3 id="division-zero-title" class="flex items-center gap-2 font-display text-lg font-extrabold uppercase tracking-tight text-fg">
          <span class="h-2.5 w-2.5 shrink-0 rounded-full bg-sky-400" />
          Dywizja 0
        </h3>
        <button
          v-if="member"
          type="button"
          class="grid size-5 shrink-0 place-items-center rounded-full border border-line font-sans text-[11px] font-bold normal-case leading-none text-muted transition hover:border-fg/40 hover:text-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-fg/30"
          :aria-expanded="showHelp"
          aria-controls="division-zero-help"
          aria-label="Jak działa Dywizja 0"
          @click="toggleHelp"
          @mouseenter="openHelp"
          @mouseleave="scheduleHelpClose"
          @focus="openHelp"
          @blur="scheduleHelpClose"
        >
          i
        </button>
      </div>
      <div
        v-if="member"
        class="absolute left-0 top-full z-20 w-full pt-2 transition"
        :class="showHelp ? 'visible opacity-100' : 'invisible pointer-events-none opacity-0'"
        @mouseenter="openHelp"
        @mouseleave="scheduleHelpClose"
      >
        <p id="division-zero-help" role="tooltip" class="rounded-2xl border border-line bg-surface px-3 py-2.5 text-xs font-normal normal-case leading-relaxed tracking-normal text-muted shadow-lg">
          Umawiasz termin, rywal go akceptuje, potem zgłaszasz protokół tak jak w lidze.
          Z jednym rywalem może być otwarte tylko jedno spotkanie.
        </p>
      </div>
    </div>

    <template v-if="!member">
      <div class="bento rounded-2xl p-5">
        <p class="text-sm leading-relaxed text-muted">
          Dobrowolne zaplecze tego sezonu. Grasz tyle meczów, ile chcesz, z innymi zawodnikami Dywizji 0.
          Wyniki zostają poza tabelą Głównej Ligi, Power Ranking i Gablotą Osiągnięć.
        </p>
        <p v-if="!ready" class="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          {{ missingLabel }}
        </p>
        <ul v-if="gateNotes.length" class="mt-3 space-y-1 text-xs text-muted">
          <li v-for="note in gateNotes" :key="note">{{ note }}</li>
        </ul>
      </div>
      <button
        type="button"
        class="w-full rounded-2xl bg-sky-500 px-5 py-3 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-sky-400 disabled:opacity-50"
        :disabled="!ready || joining"
        @click="join"
      >
        {{ joining ? 'Zapisuję...' : 'Zapisz się do Dywizji 0' }}
      </button>
    </template>

    <template v-else>
      <button
        type="button"
        class="w-full rounded-2xl bg-sky-500 px-5 py-3 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-sky-400"
        @click="openArrange"
      >
        Umów mecz
      </button>
      <ProfileMatches
        heading="Twoje mecze"
        empty-text="Brak umówionych spotkań"
        :matches="matches"
        :loading="loading"
        @decide="onDecide"
        @result="onResult"
        @details="onDetails"
        @info="(message) => showToast(message, 'info')"
      />
    </template>

    <div
      v-if="arrangeOpen"
      class="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="arrange-title"
      @click.self="arrangeOpen = false"
    >
      <div class="w-full max-w-md rounded-3xl border border-line bg-surface p-6">
        <h2 id="arrange-title" class="font-display text-2xl font-black uppercase italic">Umów mecz</h2>
        <label class="mt-5 block">
          <span class="label text-muted">Rywal</span>
          <select v-model="opponentId" class="mt-2 w-full rounded-xl border border-line bg-surface-2 px-4 py-3 text-sm text-fg">
            <option value="">Wybierz zawodnika</option>
            <option v-for="player in opponents" :key="player.id" :value="player.id">{{ player.name }}</option>
          </select>
        </label>
        <label class="mt-4 block">
          <span class="label text-muted">Data</span>
          <input v-model="date" type="date" class="mt-2 w-full rounded-xl border border-line bg-surface-2 px-4 py-3 text-sm text-fg" />
        </label>
        <div class="mt-4">
          <span class="label text-muted">Godzina</span>
          <Time24Input v-model="time" class="mt-2" />
        </div>
        <div class="mt-6 flex gap-2">
          <button type="button" class="flex-1 rounded-xl border border-line px-4 py-3 text-xs font-bold uppercase" @click="arrangeOpen = false">Anuluj</button>
          <button type="button" class="flex-1 rounded-xl bg-sky-500 px-4 py-3 text-xs font-bold uppercase text-white disabled:opacity-50" :disabled="creating || arranging" @click="createMatch">
            {{ creating ? 'Wysyłam...' : 'Wyślij propozycję' }}
          </button>
        </div>
      </div>
    </div>

    <MatchDecisionModal
      v-if="decisionOpen"
      :open="decisionOpen"
      :match-id="decisionMatchId"
      :opponent="decisionOpponent"
      :proposed-date="decisionDate"
      :proposed-time="decisionTime"
      :is-cup="false"
      free-date
      :submitting="deciding"
      @close="decisionOpen = false"
      @decide="submitDecision"
    />

    <MatchResultModal
      v-model="resultOpen"
      :match-id="String(resultMatch?.id ?? '')"
      :is-cup="false"
      is-division-zero
      :p1-name="resultMatch?.p1Name ?? ''"
      :p2-name="resultMatch?.p2Name ?? ''"
      :p1-id="resultMatch?.p1Id"
      :p2-id="resultMatch?.p2Id"
      @submitted="loadBoard"
    />

    <MatchDetailsModal v-if="selectedDetail" :match="selectedDetail" @close="selectedDetail = null" />
  </section>
</template>
