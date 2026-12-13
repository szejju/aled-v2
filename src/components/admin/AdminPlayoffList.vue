<script setup lang="ts">
/**
 * Lista meczów barażowych z terminarza ligi.
 * Usunięcie idzie przez Cloud Function i dotyczy tylko rekordu barażowego.
 */
import { computed, ref } from 'vue'
import { deletePlayoffMatchAdmin } from '@/services/api'
import { useToast } from '@/composables/useToast'
import { errorText } from '@/utils/errorText'
import { playoffRoundTitle, playoffStage } from '@/utils/playoffRound'
import { asRecord } from '@/utils/rtdb'
import AdminSectionCard from './shared/AdminSectionCard.vue'

const props = defineProps<{
  schedule: unknown
  ready: boolean
  error: string
}>()

interface PlayoffRow {
  id: string
  div: string
  roundTitle: string
  p1Name: string
  p2Name: string
  statusLabel: string
  hasResult: boolean
  stageRank: number
}

const { showToast } = useToast()
const pendingId = ref('')
const deletingId = ref('')

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback
}

function isPlayoffRow(row: Record<string, unknown>): boolean {
  if (row.isPlayoff === true) return true
  return typeof row.div === 'string' && /BARAŻ|BARAZ/i.test(row.div)
}

function hasResult(row: Record<string, unknown>): boolean {
  return typeof row.score1 === 'number' && typeof row.score2 === 'number'
}

function statusLabel(row: Record<string, unknown>): string {
  if (hasResult(row) || row.isWalkover === true || row.isDoubleWO === true) return 'Rozegrany'
  const status = text(row.status).toLowerCase()
  if (status === 'accepted' || status === 'scheduled') return 'Termin ustalony'
  if (status === 'proposed') return 'Termin w negocjacji'
  if (status === 'pending_exception') return 'Wyjątek'
  if (status === 'pending_result') return 'Czeka na zatwierdzenie'
  return 'Do rozegrania'
}

function stageRank(round: unknown): number {
  const stage = playoffStage(round)
  if (stage === 'semifinal') return 0
  if (stage === 'final') return 1
  return 2
}

function scheduleEntries(value: unknown): Array<{ id: string; row: Record<string, unknown> }> {
  if (Array.isArray(value)) {
    return value.flatMap((row, index) => {
      const record = asRecord(row)
      return record ? [{ id: String(index), row: record }] : []
    })
  }
  const record = asRecord(value)
  if (!record) return []
  return Object.entries(record).flatMap(([id, row]) => {
    const parsed = asRecord(row)
    return parsed ? [{ id, row: parsed }] : []
  })
}

const rows = computed<PlayoffRow[]>(() => {
  const list = scheduleEntries(props.schedule).flatMap(({ id, row }) => {
    if (!isPlayoffRow(row)) return []
    const div = text(row.div, 'Baraż')
    const p1Name = text(row.p1Name, text(row.p1Id, '—'))
    const p2Name = text(row.p2Name, text(row.p2Id, '—'))
    return [{
      id,
      div,
      roundTitle: playoffRoundTitle(row.round) ?? text(row.round, 'Runda'),
      p1Name,
      p2Name,
      statusLabel: statusLabel(row),
      hasResult: hasResult(row),
      stageRank: stageRank(row.round),
    }]
  })
  return list.sort((a, b) =>
    a.div.localeCompare(b.div, 'pl')
    || a.stageRank - b.stageRank
    || a.p1Name.localeCompare(b.p1Name, 'pl'),
  )
})

function askRemove(id: string) {
  if (deletingId.value) return
  pendingId.value = id
}

function cancelRemove() {
  if (deletingId.value) return
  pendingId.value = ''
}

async function confirmRemove(row: PlayoffRow) {
  if (deletingId.value) return
  deletingId.value = row.id
  try {
    const result = await deletePlayoffMatchAdmin({ matchId: row.id })
    pendingId.value = ''
    showToast(result.message || 'Mecz barażowy usunięty.', 'success')
  } catch (err: unknown) {
    showToast(errorText(err, 'Nie udało się usunąć meczu barażowego.'), 'error')
  } finally {
    deletingId.value = ''
  }
}
</script>

<template>
  <AdminSectionCard title="Mecze barażowe" dot-color="bg-orange-500">
    <p class="text-xs text-muted mb-4">
      Lista par z generatora. Usuń mecz, gdy para powstała przez pomyłkę. Skasowanie półfinału nie usuwa już utworzonego finału.
    </p>

    <p v-if="error" class="text-sm font-bold text-red-400">{{ error }}</p>
    <p v-else-if="!ready" class="text-sm text-muted">Wczytuję mecze barażowe.</p>
    <p v-else-if="rows.length === 0" class="text-sm text-muted">Brak meczów barażowych.</p>

    <ul v-else class="divide-y divide-line rounded-2xl border border-line">
      <li v-for="row in rows" :key="row.id" class="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div class="min-w-0">
          <p class="text-[10px] font-bold uppercase tracking-widest text-orange-400">{{ row.div }} · {{ row.roundTitle }}</p>
          <p class="mt-1 truncate font-display text-sm font-extrabold uppercase text-fg">{{ row.p1Name }} <span class="text-muted">vs</span> {{ row.p2Name }}</p>
          <p class="mt-1 text-xs text-muted">{{ row.statusLabel }}</p>
        </div>
        <div class="flex shrink-0 flex-col items-start gap-2 sm:items-end">
          <p v-if="pendingId === row.id && row.hasResult" class="max-w-xs text-xs text-red-400">Wynik tego meczu zniknie razem z parą.</p>
          <div class="flex items-center gap-2">
          <template v-if="pendingId === row.id">
            <button
              type="button"
              :disabled="deletingId === row.id"
              class="rounded-xl bg-red-600 px-3 py-2 text-[10px] font-bold uppercase tracking-widest text-white hover:bg-red-500 disabled:opacity-50"
              @click="confirmRemove(row)"
            >
              {{ deletingId === row.id ? 'Usuwam...' : (row.hasResult ? 'Usuń z wynikiem' : 'Potwierdź') }}
            </button>
            <button
              type="button"
              :disabled="deletingId === row.id"
              class="rounded-xl border border-line px-3 py-2 text-[10px] font-bold uppercase tracking-widest text-muted hover:text-fg disabled:opacity-50"
              @click="cancelRemove"
            >
              Anuluj
            </button>
          </template>
          <button
            v-else
            type="button"
            class="rounded-xl border border-red-500/40 px-3 py-2 text-[10px] font-bold uppercase tracking-widest text-red-400 hover:bg-red-500/10"
            @click="askRemove(row.id)"
          >
            Usuń
          </button>
          </div>
        </div>
      </li>
    </ul>
  </AdminSectionCard>
</template>
