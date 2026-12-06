/**
 * Stan maszyny losującej: koszyki, skaner i przydział do grup.
 * Timery są czyszczone przy zamknięciu, żeby modal nie losował w tle.
 */
import { computed, onUnmounted, ref, watch } from 'vue'
import { useDrawAudio } from '@/composables/useDrawAudio'
import {
  addToPots,
  buildStagedDraw,
  clampGroups,
  compareDrawNames,
  cyclePot,
  discordPost,
  emptyGroups,
  frameDelays,
  groupDrawDraftKey,
  groupLetter,
  layoutFromDraft,
  moveToPot,
  peekOpenDraw,
  peekPotDraw,
  potTooFull,
  removeFromPots,
  scanFrames,
  seedPots,
  type DrawEntrant,
  type DrawGroup,
  type GroupDrawDraft,
  type GroupDrawMode,
  type OpenPick,
  type PotPick,
  type StagedDraw,
} from '@/utils/groupDraw'

export type DrawMode = GroupDrawMode

interface SessionProps {
  level: string
  groupCount: number
  players: DrawEntrant[]
  extras: DrawEntrant[]
  statsReady: boolean
  draft?: GroupDrawDraft | null
  draftReady?: boolean
  persist?: boolean
}

interface LayoutSnapshot {
  mode: DrawMode
  groupCount: number
  pots: DrawEntrant[][]
  pool: DrawEntrant[]
}

const AUTO_CYCLE_MS = 1300
const LANDING_HOLD_MS = 280

function cloneEntrant(player: DrawEntrant): DrawEntrant {
  return { ...player }
}

function clonePots(pots: DrawEntrant[][]): DrawEntrant[][] {
  return pots.map((pot) => pot.map(cloneEntrant))
}

function signature(players: DrawEntrant[]): string {
  return players.map((player) => `${player.id}:${player.average ?? ''}:${player.name}`).join('|')
}

export function useGroupDrawSession(
  props: SessionProps,
  hooks: {
    onApply: (payload: StagedDraw) => void
    onDraft?: (payload: GroupDrawDraft) => void
  },
) {
  const audio = useDrawAudio()
  const mode = ref<DrawMode>('pots')
  const localGroupCount = ref(2)
  const pots = ref<DrawEntrant[][]>([[]])
  const pool = ref<DrawEntrant[]>([])
  const groups = ref<DrawGroup[]>(emptyGroups(2))
  const drawnFromPot = ref<number[]>([])
  const focusedPot = ref(0)
  const layoutSnapshot = ref<LayoutSnapshot | null>(null)
  const banner = ref<{ name: string; letter: string } | null>(null)
  const error = ref('')
  const copyState = ref<'idle' | 'ok' | 'err'>('idle')
  const lockedHint = ref(false)
  const spinning = ref(false)
  const autoOn = ref(false)
  const highlightedId = ref('')
  const freshId = ref('')
  const targetGroup = ref<number | null>(null)
  const drumLockTiles = ref<DrawEntrant[] | null>(null)
  const drumLockPot = ref<number | null>(null)
  const pristine = ref(true)

  let scanGen = 0
  let scanTimer: number | null = null
  let scanResolve: ((value: boolean) => void) | null = null
  let autoTimer: number | null = null
  let freshTimer: number | null = null
  let freshToken = 0
  let copyTimer: number | null = null
  let lockTimer: number | null = null
  let lastSig = ''
  let ownDraftKey = ''
  let draftTimer: number | null = null
  let reducedMotion = false

  const draftsReady = computed(() => props.draftReady !== false)
  const assignedCount = computed(() => groups.value.reduce((sum, group) => sum + group.players.length, 0))
  const remainingCount = computed(() => (
    mode.value === 'open'
      ? pool.value.length
      : pots.value.reduce((sum, pot) => sum + pot.length, 0)
  ))
  const canEdit = computed(() => draftsReady.value && !spinning.value && !autoOn.value && assignedCount.value === 0)
  const done = computed(() => assignedCount.value > 0 && remainingCount.value === 0 && !spinning.value)
  const entrants = computed(() => (mode.value === 'open' ? pool.value : pots.value.flat()))
  const overflowPot = computed(() => (
    mode.value === 'pots' ? potTooFull(pots.value, groups.value.length) : null
  ))
  const shownPot = computed(() => {
    if (drumLockPot.value !== null) return drumLockPot.value
    if (!canEdit.value) {
      const index = pots.value.findIndex((pot) => pot.length > 0)
      return index < 0 ? 0 : index
    }
    return Math.min(focusedPot.value, Math.max(0, pots.value.length - 1))
  })
  const drumTiles = computed(() => {
    if (drumLockTiles.value) return drumLockTiles.value
    if (mode.value === 'open') return pool.value
    return pots.value[shownPot.value] ?? []
  })
  const entrantCatalog = computed(() => {
    const merged = new Map<string, DrawEntrant>()
    for (const player of [...props.players, ...props.extras]) merged.set(player.id, cloneEntrant(player))
    return merged
  })
  const addable = computed(() => {
    const taken = new Set(entrants.value.map((player) => player.id))
    const merged = new Map<string, DrawEntrant>()
    for (const player of [...props.players, ...props.extras]) {
      if (!taken.has(player.id)) merged.set(player.id, cloneEntrant(player))
    }
    return [...merged.values()].sort(compareDrawNames)
  })
  const stepDisabled = computed(() => (
    !draftsReady.value
    || spinning.value
    || autoOn.value
    || done.value
    || remainingCount.value === 0
    || overflowPot.value !== null
  ))
  const autoDisabled = computed(() => {
    if (autoOn.value) return false
    return spinning.value || done.value || remainingCount.value === 0 || overflowPot.value !== null
  })
  const canResetDraw = computed(() => (
    assignedCount.value > 0 && !spinning.value && !autoOn.value && layoutSnapshot.value !== null
  ))
  const autoLabel = computed(() => (autoOn.value ? '⏸ Pauza' : '⚡ Auto-losowanie'))
  const copyLabel = computed(() => {
    if (copyState.value === 'ok') return 'Skopiowano'
    if (copyState.value === 'err') return 'Nie udało się skopiować'
    return '📋 Kopiuj wyniki (Discord / FB)'
  })
  const nextCue = computed(() => {
    if (done.value) return 'Wszystkie składy są pełne.'
    if (remainingCount.value === 0) return 'Dodaj zawodników, żeby uruchomić bęben.'
    if (mode.value === 'open') return 'Jedna pula — los do najkrótszej grupy.'
    const potIndex = pots.value.findIndex((pot) => pot.length > 0)
    if (potIndex < 0) return ''
    const letter = groupLetter(drawnFromPot.value[potIndex] ?? 0)
    return `Następny: Koszyk ${potIndex + 1} ➔ Grupa ${letter}`
  })

  function clearAuto() {
    if (autoTimer !== null) {
      window.clearTimeout(autoTimer)
      autoTimer = null
    }
  }

  function stopMachine() {
    scanGen += 1
    autoOn.value = false
    spinning.value = false
    clearAuto()
    if (scanTimer !== null) {
      window.clearTimeout(scanTimer)
      scanTimer = null
    }
    if (scanResolve) {
      const resolve = scanResolve
      scanResolve = null
      resolve(false)
    }
    if (freshTimer !== null) {
      window.clearTimeout(freshTimer)
      freshTimer = null
    }
    if (copyTimer !== null) {
      window.clearTimeout(copyTimer)
      copyTimer = null
    }
    if (lockTimer !== null) {
      window.clearTimeout(lockTimer)
      lockTimer = null
    }
    if (draftTimer !== null) {
      window.clearTimeout(draftTimer)
      draftTimer = null
    }
    drumLockTiles.value = null
    drumLockPot.value = null
  }

  function wait(ms: number, gen: number): Promise<boolean> {
    return new Promise((resolve) => {
      scanResolve = resolve
      scanTimer = window.setTimeout(() => {
        scanTimer = null
        scanResolve = null
        resolve(gen === scanGen)
      }, ms)
    })
  }

  function markDirty() {
    pristine.value = false
  }

  function captureDraft(): GroupDrawDraft {
    return {
      mode: mode.value,
      groupCount: localGroupCount.value,
      pots: pots.value.map((pot) => pot.map((player) => player.id)),
      pool: pool.value.map((player) => player.id),
    }
  }

  function emitDraftNow() {
    if (!hooks.onDraft || props.persist === false || !canEdit.value) return
    if (!props.statsReady && pristine.value) return
    const draft = captureDraft()
    const key = groupDrawDraftKey(draft)
    if (key === ownDraftKey) return
    ownDraftKey = key
    hooks.onDraft(draft)
  }

  function publishDraft() {
    if (draftTimer !== null) window.clearTimeout(draftTimer)
    draftTimer = window.setTimeout(() => {
      draftTimer = null
      emitDraftNow()
    }, 400)
  }

  function flushDraft() {
    if (draftTimer !== null) {
      window.clearTimeout(draftTimer)
      draftTimer = null
    }
    emitDraftNow()
  }

  function paintEntrants() {
    const catalog = entrantCatalog.value
    const paint = (player: DrawEntrant) => catalog.get(player.id) ?? cloneEntrant(player)
    pots.value = pots.value.map((pot) => pot.map(paint))
    pool.value = pool.value.map(paint)
    lastSig = signature(props.players)
  }

  function startSession() {
    if (!draftsReady.value) return
    stopMachine()
    const people = props.players.map(cloneEntrant)
    const count = clampGroups(props.groupCount)
    const saved = props.draft ? layoutFromDraft(props.draft, entrantCatalog.value) : null
    const incomingKey = props.draft ? groupDrawDraftKey(props.draft) : ''
    if (saved) {
      mode.value = saved.mode
      localGroupCount.value = saved.groupCount
      pots.value = saved.pots
      pool.value = saved.pool
      groups.value = emptyGroups(saved.groupCount)
      pristine.value = false
    } else {
      mode.value = 'pots'
      localGroupCount.value = count
      pots.value = seedPots(people, count)
      pool.value = [...people].sort(compareDrawNames)
      groups.value = emptyGroups(count)
      pristine.value = true
    }
    drawnFromPot.value = []
    focusedPot.value = 0
    layoutSnapshot.value = null
    banner.value = null
    error.value = ''
    copyState.value = 'idle'
    lockedHint.value = false
    highlightedId.value = ''
    freshId.value = ''
    targetGroup.value = null
    lastSig = signature(props.players)
    reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (saved) {
      ownDraftKey = incomingKey
      publishDraft()
    } else if (props.statsReady) {
      publishDraft()
    }
  }

  function rememberLayout() {
    if (layoutSnapshot.value) return
    layoutSnapshot.value = {
      mode: mode.value,
      groupCount: localGroupCount.value,
      pots: clonePots(pots.value),
      pool: pool.value.map(cloneEntrant),
    }
  }

  function setMode(next: DrawMode) {
    if (!canEdit.value || next === mode.value) return
    markDirty()
    const people = entrants.value.map(cloneEntrant)
    mode.value = next
    groups.value = emptyGroups(localGroupCount.value)
    drawnFromPot.value = []
    error.value = ''
    if (next === 'pots') {
      pots.value = seedPots(people, localGroupCount.value)
      pool.value = []
      focusedPot.value = 0
    } else {
      pool.value = [...people].sort(compareDrawNames)
      pots.value = []
    }
    publishDraft()
  }

  function setGroupCount(value: number) {
    if (!canEdit.value) return
    const next = clampGroups(value)
    if (next === localGroupCount.value && groups.value.length === next) return
    markDirty()
    const people = entrants.value.map(cloneEntrant)
    localGroupCount.value = next
    groups.value = emptyGroups(next)
    drawnFromPot.value = []
    focusedPot.value = 0
    error.value = ''
    if (mode.value === 'pots') pots.value = seedPots(people, next)
    publishDraft()
  }

  function onGroupInput(event: Event) {
    const value = Number((event.target as HTMLInputElement).value)
    setGroupCount(value)
  }

  function focusPot(index: number) {
    if (!canEdit.value) return
    focusedPot.value = index
  }

  function clickTile(playerId: string) {
    if (!canEdit.value || mode.value !== 'pots' || pots.value.length < 2) return
    markDirty()
    const from = pots.value.findIndex((pot) => pot.some((player) => player.id === playerId))
    pots.value = cyclePot(pots.value, playerId)
    if (from >= 0) focusedPot.value = (from + 1) % pots.value.length
    publishDraft()
  }

  function onPotSelect(playerId: string, event: Event) {
    const value = Number((event.target as HTMLSelectElement).value)
    if (!canEdit.value || mode.value !== 'pots' || !Number.isInteger(value)) return
    markDirty()
    pots.value = moveToPot(pots.value, playerId, value)
    focusedPot.value = value
    publishDraft()
  }

  function removePlayer(playerId: string) {
    if (!canEdit.value) return
    markDirty()
    if (mode.value === 'open') pool.value = pool.value.filter((player) => player.id !== playerId)
    else pots.value = removeFromPots(pots.value, playerId)
    publishDraft()
  }

  function addPlayers(ids: string[]) {
    if (!canEdit.value || ids.length === 0) return
    const wanted = new Set(ids)
    const picked = addable.value.filter((player) => wanted.has(player.id)).map(cloneEntrant)
    if (picked.length === 0) return
    markDirty()
    if (mode.value === 'open') {
      pool.value = [...pool.value, ...picked].sort(compareDrawNames)
      publishDraft()
      return
    }
    if (pots.value.every((pot) => pot.length === 0)) {
      pots.value = seedPots(picked, groups.value.length)
      focusedPot.value = 0
      publishDraft()
      return
    }
    let next = pots.value
    for (const player of picked) next = addToPots(next, player, groups.value.length)
    pots.value = next
    focusedPot.value = Math.max(0, next.length - 1)
    publishDraft()
  }

  function resetPots() {
    if (!canEdit.value || mode.value !== 'pots') return
    markDirty()
    pots.value = seedPots(pots.value.flat().map(cloneEntrant), localGroupCount.value)
    focusedPot.value = 0
    error.value = ''
    publishDraft()
  }

  function resetDraw() {
    if (spinning.value || autoOn.value) return
    const snap = layoutSnapshot.value
    if (!snap) return
    mode.value = snap.mode
    localGroupCount.value = snap.groupCount
    pots.value = clonePots(snap.pots)
    pool.value = snap.pool.map(cloneEntrant)
    groups.value = emptyGroups(snap.groupCount)
    drawnFromPot.value = []
    layoutSnapshot.value = null
    banner.value = null
    highlightedId.value = ''
    freshId.value = ''
    targetGroup.value = null
    error.value = ''
    focusedPot.value = 0
    publishDraft()
  }

  function commitPick(pick: PotPick | OpenPick) {
    const { groupIndex, player } = pick
    groups.value = groups.value.map((group, index) => (
      index === groupIndex ? { ...group, players: [...group.players, player] } : group
    ))
    if (pick.kind === 'pot') {
      pots.value = pots.value.map((pot, index) => (
        index === pick.potIndex ? pot.filter((item) => item.id !== player.id) : pot
      ))
      const counts = drawnFromPot.value.slice()
      counts[pick.potIndex] = (counts[pick.potIndex] ?? 0) + 1
      drawnFromPot.value = counts
    } else {
      pool.value = pool.value.filter((item) => item.id !== player.id)
    }
    const letter = groups.value[groupIndex]?.letter ?? groupLetter(groupIndex)
    banner.value = { name: player.name, letter }
    freshId.value = player.id
    highlightedId.value = ''
    drumLockTiles.value = null
    drumLockPot.value = null
    const token = ++freshToken
    if (freshTimer !== null) window.clearTimeout(freshTimer)
    freshTimer = window.setTimeout(() => {
      freshTimer = null
      if (token !== freshToken) return
      if (freshId.value === player.id) freshId.value = ''
      if (targetGroup.value === groupIndex) targetGroup.value = null
    }, 900)
  }

  function scheduleAuto(cycleStarted: number) {
    clearAuto()
    const wait = Math.max(180, AUTO_CYCLE_MS - (performance.now() - cycleStarted))
    autoTimer = window.setTimeout(() => {
      autoTimer = null
      if (autoOn.value && !spinning.value) void drawNext()
    }, wait)
  }

  async function drawNext() {
    if (spinning.value || done.value || remainingCount.value === 0) return
    if (overflowPot.value !== null) {
      error.value = `Koszyk ${overflowPot.value + 1} ma więcej zawodników niż grup. Przenieś nadmiar przed startem.`
      autoOn.value = false
      return
    }
    error.value = ''
    flushDraft()
    const pick = mode.value === 'pots'
      ? peekPotDraw(pots.value, groups.value.length, drawnFromPot.value)
      : peekOpenDraw(pool.value, groups.value)
    if (!pick) {
      error.value = 'Nie da się wylosować kolejnej osoby bez dwóch zawodników z tego samego koszyka w jednej grupie.'
      autoOn.value = false
      return
    }

    rememberLayout()
    const source = pick.kind === 'pot' ? (pots.value[pick.potIndex] ?? []) : pool.value
    const tiles = source.map(cloneEntrant)
    const winnerIndex = Math.max(0, tiles.findIndex((player) => player.id === pick.player.id))
    const gen = scanGen
    spinning.value = true
    freshToken += 1
    freshId.value = ''
    targetGroup.value = pick.groupIndex
    drumLockTiles.value = tiles
    drumLockPot.value = pick.kind === 'pot' ? pick.potIndex : null
    const frames = reducedMotion ? [winnerIndex] : scanFrames(tiles.length, winnerIndex)
    const delays = frameDelays(frames.length)
    const cycleStarted = performance.now()

    try {
      for (let step = 0; step < frames.length; step += 1) {
        if (gen !== scanGen) return
        const index = frames[step] ?? 0
        highlightedId.value = tiles[index]?.id ?? ''
        const last = step === frames.length - 1
        if (!last) {
          audio.click()
          const keepGoing = await wait(delays[step] ?? 16, gen)
          if (!keepGoing || gen !== scanGen) return
        }
      }
      if (!reducedMotion) {
        const held = await wait(LANDING_HOLD_MS, gen)
        if (!held || gen !== scanGen) return
      }
      if (gen !== scanGen) return
      commitPick(pick)
      const finished = remainingCount.value === 0
      if (finished) {
        autoOn.value = false
        clearAuto()
        audio.fanfare()
      } else {
        audio.chord()
        if (autoOn.value) scheduleAuto(cycleStarted)
      }
    } finally {
      if (gen === scanGen) spinning.value = false
    }
  }

  function toggleAuto() {
    if (autoOn.value) {
      autoOn.value = false
      clearAuto()
      return
    }
    if (autoDisabled.value) return
    autoOn.value = true
    if (!spinning.value) void drawNext()
  }

  async function copyResults() {
    if (assignedCount.value === 0) return
    try {
      await navigator.clipboard.writeText(discordPost(props.level, groups.value))
      copyState.value = 'ok'
    } catch {
      copyState.value = 'err'
    }
    if (copyTimer !== null) window.clearTimeout(copyTimer)
    copyTimer = window.setTimeout(() => {
      copyTimer = null
      copyState.value = 'idle'
    }, 2000)
  }

  function apply() {
    if (!done.value) return
    hooks.onApply(buildStagedDraw(props.level, groups.value))
  }

  function flashLock() {
    lockedHint.value = true
    if (lockTimer !== null) window.clearTimeout(lockTimer)
    lockTimer = window.setTimeout(() => {
      lockTimer = null
      lockedHint.value = false
    }, 1800)
  }

  function tryDismiss(via: 'backdrop' | 'close'): boolean {
    if (spinning.value || autoOn.value) {
      if (via === 'backdrop') {
        flashLock()
        return false
      }
      if (!window.confirm('Losowanie trwa. Zamknąć maszynę? Ten przebieg przepada, a zapisany układ koszyków zostaje.')) return false
      stopMachine()
      return true
    }
    if (assignedCount.value > 0) {
      if (!window.confirm('Zamknąć bez przeniesienia wylosowanych grup na kolejny sezon?')) return false
    }
    flushDraft()
    stopMachine()
    return true
  }

  watch(() => signature(props.players), (sig) => {
    if (sig === lastSig || !draftsReady.value || !canEdit.value) return
    if (!pristine.value || props.draft) {
      paintEntrants()
      return
    }
    startSession()
  })

  watch(() => props.groupCount, (count) => {
    const next = clampGroups(count)
    if (!draftsReady.value || !pristine.value || !canEdit.value || props.draft) return
    if (next === localGroupCount.value && groups.value.length === next) return
    startSession()
  })

  watch(() => props.draftReady, (ready, previous) => {
    if (ready === false || previous !== false) return
    if (assignedCount.value > 0 || spinning.value || autoOn.value) return
    startSession()
  })

  watch(() => props.statsReady, (ready) => {
    if (!ready || !draftsReady.value || !canEdit.value || !pristine.value || props.draft) return
    publishDraft()
  })

  onUnmounted(() => {
    flushDraft()
    stopMachine()
  })

  return {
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
    soundOn: audio.enabled,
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
    toggleSound: audio.toggle,
    copyResults,
    apply,
    tryDismiss,
  }
}
