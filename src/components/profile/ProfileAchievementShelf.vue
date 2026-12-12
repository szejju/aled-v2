<script setup lang="ts">
/**
 * Skrót gabloty w profilu. Te same progi i etykiety co pełna gablota na /zawodnicy,
 * ułożone w wiersze i chipy, żeby zmieściły się w prawej kolumnie.
 */
import { computed } from 'vue'
import {
  ACHIEVEMENT_COLORS,
  EPIC_MOMENT_DEFINITIONS,
  MILESTONE_DEFINITIONS,
  TIER_LABEL,
  hasEpicMoment,
  milestoneTrack,
  parseTrophyId,
  readMilestone,
  readStoredPlayerAchievements,
  type MilestoneTrack,
  type PlayerAchievements,
  type Tier,
  type TrophyKind,
  type TrophyMetal,
} from '@/utils/achievementsCatalog'
import { decodeTrophy, tierLabel, type Tier as LegacyTier } from '@/utils/achievements'

const props = defineProps<{
  achievements: PlayerAchievements
}>()

const TROPHY_LIMIT = 4

const shelf = computed(() => readStoredPlayerAchievements(props.achievements))

const milestones = computed(() =>
  MILESTONE_DEFINITIONS.map((definition) => ({
    definition,
    track: milestoneTrack(definition, readMilestone(shelf.value, definition.key).count),
  })),
)

const epics = computed(() =>
  EPIC_MOMENT_DEFINITIONS.filter((definition) => hasEpicMoment(shelf.value.epic_moments, definition.id)),
)

const TIER_COLOR: Record<Tier, string> = {
  bronze: ACHIEVEMENT_COLORS.trophyBronze,
  silver: ACHIEVEMENT_COLORS.trophySilver,
  gold: ACHIEVEMENT_COLORS.trophyGold,
  diamond: '#9AD7FF',
}

const METAL_COLOR: Record<TrophyMetal, string> = {
  gold: ACHIEVEMENT_COLORS.trophyGold,
  silver: ACHIEVEMENT_COLORS.trophySilver,
  bronze: ACHIEVEMENT_COLORS.trophyBronze,
}

const METAL_LABEL: Record<TrophyMetal, string> = {
  gold: 'Złoto',
  silver: 'Srebro',
  bronze: 'Brąz',
}

const LEAGUE_CUP_COLOR: Partial<Record<TrophyKind, string>> = {
  cup_mvg: '#22d3ee',
  cup_taylor: '#c084fc',
  cup_littler: '#67e8f9',
  cup_humphries: '#d8b4fe',
  cup_smith: '#38bdf8',
}

const LEGACY_COLOR: Record<LegacyTier, string> = {
  bronze: ACHIEVEMENT_COLORS.trophyBronze,
  silver: ACHIEVEMENT_COLORS.trophySilver,
  gold: ACHIEVEMENT_COLORS.trophyGold,
  platinum: '#c084fc',
}

interface TrophyChip {
  key: string
  icon: string
  label: string
  metal: string
  accent: string
  season: number
  index: number
}

const trophies = computed(() => {
  const faces = shelf.value.trophies.flatMap((id, index) => {
    const face = presentTrophy(id, index)
    return face ? [face] : []
  })
  return faces.sort((left, right) => right.season - left.season || right.index - left.index)
})

const visibleTrophies = computed(() => trophies.value.slice(0, TROPHY_LIMIT))
const hiddenTrophies = computed(() => Math.max(0, trophies.value.length - TROPHY_LIMIT))

const isEmpty = computed(() =>
  milestones.value.every((item) => item.track.count === 0)
  && epics.value.length === 0
  && trophies.value.length === 0,
)

function progressText(track: MilestoneTrack): string {
  if (track.nextThreshold === null) return String(track.count)
  return `${track.count} / ${track.nextThreshold}`
}

function progressMax(track: MilestoneTrack): number {
  return track.nextThreshold ?? Math.max(track.count, 1)
}

function tierInk(tier: Tier | null): string {
  return tier ? TIER_COLOR[tier] : '#8a96a8'
}

function presentTrophy(id: string, index: number): TrophyChip | null {
  const parsed = parseTrophyId(id)
  if (parsed) {
    const accent = parsed.scope === 'league' && parsed.kind !== 'historical_place'
      ? (LEAGUE_CUP_COLOR[parsed.kind] ?? '#22d3ee')
      : METAL_COLOR[parsed.metal]
    const division = parsed.division
      ? ` D${parsed.division}${parsed.group ?? ''}`
      : ''
    const name = parsed.division ? `${parsed.label}${division}` : parsed.label
    return {
      key: `${parsed.id}-${index}`,
      icon: parsed.icon,
      label: `${name} · S${parsed.season}`,
      metal: METAL_LABEL[parsed.metal],
      accent,
      season: parsed.season,
      index,
    }
  }

  const legacy = decodeTrophy(id)
  if (!legacy) return null
  return {
    key: `${legacy.id}-${index}`,
    icon: legacy.icon,
    label: legacy.label,
    metal: tierLabel[legacy.tier],
    accent: LEGACY_COLOR[legacy.tier],
    season: 0,
    index,
  }
}
</script>

<template>
  <p v-if="isEmpty" class="text-sm text-muted">
    Gablota jeszcze nic nie ma.
  </p>

  <div v-else class="flex flex-col gap-5">
    <section>
      <h4 class="mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-muted">Kamienie milowe</h4>
      <ul class="m-0 flex list-none flex-col gap-2 p-0">
        <li
          v-for="item in milestones"
          :key="item.definition.key"
          class="flex items-center gap-2.5"
          :class="item.track.count === 0 ? 'opacity-50' : ''"
        >
          <span class="w-6 shrink-0 text-center text-base leading-none" aria-hidden="true">{{ item.definition.icon }}</span>
          <div class="min-w-0 flex-1">
            <div class="flex items-baseline justify-between gap-2">
              <p class="truncate font-display text-xs font-black uppercase tracking-wide text-fg">
                {{ item.definition.label }}
              </p>
              <span
                class="shrink-0 text-[10px] font-bold uppercase tracking-[0.12em]"
                :style="{ color: tierInk(item.track.currentTier) }"
              >
                {{ item.track.currentTier ? TIER_LABEL[item.track.currentTier] : 'Zablokowane' }}
              </span>
            </div>
            <div class="mt-1 flex items-center gap-2">
              <div
                class="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-white/10"
                role="progressbar"
                :aria-valuenow="item.track.count"
                aria-valuemin="0"
                :aria-valuemax="progressMax(item.track)"
                :aria-label="`${item.definition.label}: ${progressText(item.track)}`"
              >
                <div
                  class="h-full rounded-full"
                  :style="{
                    width: `${Math.round(item.track.ratio * 100)}%`,
                    backgroundColor: ACHIEVEMENT_COLORS.lime,
                  }"
                />
              </div>
              <span class="shrink-0 font-display text-xs font-black tabular-nums text-lime">
                {{ progressText(item.track) }}
              </span>
            </div>
          </div>
        </li>
      </ul>
    </section>

    <section>
      <div class="mb-2 flex items-baseline justify-between gap-2">
        <h4 class="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">Epickie momenty</h4>
        <span class="font-display text-xs font-black tabular-nums text-lime">
          {{ epics.length }} z {{ EPIC_MOMENT_DEFINITIONS.length }}
        </span>
      </div>
      <ul v-if="epics.length" class="m-0 flex list-none flex-wrap gap-1.5 p-0">
        <li v-for="epic in epics" :key="epic.id">
          <span
            class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold text-lime"
            :style="{
              borderColor: 'rgb(155 226 45 / 0.45)',
              backgroundColor: 'rgb(155 226 45 / 0.1)',
            }"
          >
            <span aria-hidden="true">{{ epic.icon }}</span>
            {{ epic.label }}
          </span>
        </li>
      </ul>
    </section>

    <section>
      <h4 class="mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-muted">Puchary</h4>
      <p v-if="trophies.length === 0" class="text-sm text-muted">
        Brak pucharów w gablocie.
      </p>
      <ul v-else class="m-0 flex list-none flex-wrap gap-1.5 p-0">
        <li v-for="trophy in visibleTrophies" :key="trophy.key">
          <span
            class="inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold"
            :style="{
              color: trophy.accent,
              borderColor: `color-mix(in srgb, ${trophy.accent} 55%, transparent)`,
              backgroundColor: `color-mix(in srgb, ${trophy.accent} 12%, transparent)`,
            }"
          >
            <span aria-hidden="true">{{ trophy.icon }}</span>
            <span class="truncate">{{ trophy.label }}</span>
            <span class="shrink-0 uppercase tracking-[0.08em] opacity-80">{{ trophy.metal }}</span>
          </span>
        </li>
        <li v-if="hiddenTrophies > 0">
          <span
            class="inline-flex items-center rounded-full border border-line px-2.5 py-1 font-display text-[11px] font-black tabular-nums text-muted"
            :aria-label="`Jeszcze ${hiddenTrophies}`"
          >
            +{{ hiddenTrophies }}
          </span>
        </li>
      </ul>
    </section>
  </div>
</template>
