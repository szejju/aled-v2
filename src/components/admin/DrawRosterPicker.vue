<script setup lang="ts">
/**
 * Hurtowe dokładanie do bębna: cała lista, jedna obecna dywizja albo zaznaczeni.
 */
import { computed, ref, watch } from 'vue'
import { compareDrawNames, type DrawEntrant } from '@/utils/groupDraw'

const props = defineProps<{
  players: DrawEntrant[]
  mode: 'pots' | 'open'
}>()

const emit = defineEmits<{
  add: [ids: string[]]
}>()

const query = ref('')
const picked = ref<Set<string>>(new Set())

const filtered = computed(() => {
  const needle = query.value.trim().toLocaleLowerCase('pl')
  if (!needle) return props.players
  return props.players.filter((player) => {
    const name = player.name.toLocaleLowerCase('pl')
    const division = player.divisionLabel.toLocaleLowerCase('pl')
    return name.includes(needle) || division.includes(needle)
  })
})

const groups = computed(() => {
  const buckets = new Map<string, DrawEntrant[]>()
  for (const player of filtered.value) {
    const label = player.divisionLabel.trim() || 'Bez dywizji'
    const list = buckets.get(label) ?? []
    list.push(player)
    buckets.set(label, list)
  }
  return [...buckets.entries()]
    .sort(([left], [right]) => left.localeCompare(right, 'pl'))
    .map(([label, players]) => ({
      label,
      players: [...players].sort(compareDrawNames),
    }))
})

const allIds = computed(() => props.players.map((player) => player.id))
const visibleIds = computed(() => filtered.value.map((player) => player.id))
const destination = computed(() => (props.mode === 'open' ? 'puli' : 'koszyków'))
const searchActive = computed(() => query.value.trim() !== '' && visibleIds.value.length !== allIds.value.length)

watch(() => props.players, (players) => {
  const alive = new Set(players.map((player) => player.id))
  const next = new Set([...picked.value].filter((id) => alive.has(id)))
  if (next.size !== picked.value.size) picked.value = next
})

function toggle(id: string) {
  const next = new Set(picked.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  picked.value = next
}

function groupIds(players: DrawEntrant[]): string[] {
  return players.map((player) => player.id)
}

function groupChecked(ids: string[]): boolean {
  return ids.length > 0 && ids.every((id) => picked.value.has(id))
}

function toggleGroup(ids: string[]) {
  const next = new Set(picked.value)
  if (groupChecked(ids)) {
    for (const id of ids) next.delete(id)
  } else {
    for (const id of ids) next.add(id)
  }
  picked.value = next
}

function add(ids: string[]) {
  if (ids.length === 0) return
  emit('add', ids)
  const drop = new Set(ids)
  picked.value = new Set([...picked.value].filter((id) => !drop.has(id)))
}
</script>

<template>
  <div class="space-y-2">
    <div class="flex flex-wrap items-center gap-2">
      <button
        type="button"
        class="rounded-xl bg-[#9BE22D] px-3 py-2 text-[10px] font-bold uppercase tracking-widest text-[#06090f] disabled:opacity-40"
        :disabled="allIds.length === 0"
        @click="add(allIds)"
      >
        Dodaj wszystkich do {{ destination }} ({{ allIds.length }})
      </button>
      <button
        v-if="searchActive"
        type="button"
        class="rounded-xl border border-white/15 px-3 py-2 text-[10px] font-bold uppercase tracking-widest text-white disabled:opacity-40"
        :disabled="visibleIds.length === 0"
        @click="add(visibleIds)"
      >
        Dodaj widocznych ({{ visibleIds.length }})
      </button>
      <button
        type="button"
        class="rounded-xl border border-white/15 px-3 py-2 text-[10px] font-bold uppercase tracking-widest text-white disabled:opacity-40"
        :disabled="picked.size === 0"
        @click="add([...picked])"
      >
        Dodaj zaznaczonych ({{ picked.size }})
      </button>
    </div>

    <p v-if="players.length === 0" class="text-xs text-white/55">
      Wszyscy dostępni zawodnicy są już w bębnie.
    </p>

    <div v-else class="rounded-xl border border-white/10 bg-black/20">
      <label class="block border-b border-white/10 px-3 py-2">
        <span class="sr-only">Szukaj zawodnika</span>
        <input
          v-model="query"
          type="search"
          placeholder="Szukaj po nazwisku albo dywizji…"
          class="w-full bg-transparent text-sm text-white outline-none placeholder:text-white/35"
        />
      </label>
      <div class="max-h-[min(28rem,65vh)] overflow-y-auto">
        <p v-if="groups.length === 0" class="px-3 py-3 text-xs text-white/55">Nikt nie pasuje do szukanej frazy.</p>
        <section v-for="group in groups" :key="group.label" class="border-b border-white/10 last:border-b-0">
          <header class="sticky top-0 z-10 flex items-center gap-2 bg-[#121820] px-3 py-2">
            <label class="flex min-w-0 flex-1 items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-[#9BE22D]">
              <input
                type="checkbox"
                class="accent-[#9BE22D]"
                :checked="groupChecked(groupIds(group.players))"
                @change="toggleGroup(groupIds(group.players))"
              />
              <span class="truncate">{{ group.label }} · {{ group.players.length }}</span>
            </label>
            <button
              type="button"
              class="shrink-0 rounded-lg border border-[#9BE22D]/40 px-2 py-1 text-[10px] font-bold uppercase tracking-widest text-[#9BE22D]"
              @click="add(groupIds(group.players))"
            >
              Dodaj tych
            </button>
          </header>
          <label
            v-for="player in group.players"
            :key="player.id"
            class="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm text-white hover:bg-white/[0.04]"
          >
            <input
              type="checkbox"
              class="accent-[#9BE22D]"
              :checked="picked.has(player.id)"
              @change="toggle(player.id)"
            />
            <span class="min-w-0 flex-1 truncate">{{ player.name }}</span>
          </label>
        </section>
      </div>
    </div>
  </div>
</template>
