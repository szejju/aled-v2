<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  type SeasonStatKey,
  type SeasonStatPoint,
} from '@/utils/seasonStatSeries'

const props = defineProps<{
  stat: SeasonStatKey
  points: SeasonStatPoint[]
  title?: string
  /** Sam wykres, bez własnej ramki i nagłówka. Nagłówek jest na kaflu. */
  bare?: boolean
}>()

const emit = defineEmits<{
  hover: [point: { round: number; label: string } | null]
}>()

const hovered = ref<number | null>(null)

const titles: Record<SeasonStatKey, string> = {
  dpi: 'Power Ranking',
  realAvg: 'Średnia',
  doublesPct: 'Checkout %',
  max180: 'Licznik 180',
  checkouts100: 'Checkouty 100+',
  fastLegs: 'Szybkie legi',
}

const INTEGER_STATS = new Set<SeasonStatKey>(['max180', 'checkouts100', 'fastLegs'])

const heading = computed(() => props.title ?? titles[props.stat])

function formatValue(value: number): string {
  if (props.stat === 'doublesPct') return `${value.toFixed(2)}%`
  if (INTEGER_STATS.has(props.stat)) return String(Math.round(value))
  return value.toFixed(2)
}

const plot = computed(() => {
  const points = props.points
  if (points.length === 0) return null

  const width = 360
  const height = 148
  const left = 58
  const right = 10
  const top = 28
  const bottom = 26
  const values = points.map((point) => point[props.stat])
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min
  const pad = span === 0 ? Math.max(Math.abs(max) * 0.08, 1) : span * 0.2
  const yMin = min - pad
  const yMax = max + pad
  const innerW = width - left - right
  const innerH = height - top - bottom

  const coords = points.map((point, index) => {
    const value = point[props.stat]
    const x = points.length === 1
      ? left + innerW / 2
      : left + (index / (points.length - 1)) * innerW
    const y = top + (1 - (value - yMin) / (yMax - yMin)) * innerH
    return { x, y, round: point.round, value }
  })

  const line = coords.map((coord) => `${coord.x},${coord.y}`).join(' ')
  const baseline = top + innerH
  const first = coords[0]
  const last = coords[coords.length - 1]
  const area = first && last
    ? `${first.x},${baseline} ${line} ${last.x},${baseline}`
    : ''

  const topCoord = coords.reduce((best, coord) => (coord.value > best.value ? coord : best), coords[0]!)
  const bottomCoord = coords.reduce((best, coord) => (coord.value < best.value ? coord : best), coords[0]!)
  const showMin = Math.abs(topCoord.y - bottomCoord.y) > 18

  return { width, height, coords, line, area, baseline, left, topCoord, bottomCoord, showMin }
})

const active = computed(() => {
  const index = hovered.value
  const coord = index === null ? undefined : plot.value?.coords[index]
  if (!coord || index === null) return null
  const text = formatValue(coord.value)
  const boxW = Math.max(44, text.length * 7 + 14)
  const boxH = 16
  let x = coord.x - boxW / 2
  const width = plot.value?.width ?? 360
  if (x < 4) x = 4
  if (x + boxW > width - 4) x = width - 4 - boxW
  const above = coord.y - boxH - 8
  const y = above >= 2 ? above : coord.y + 8
  return { index, x, y, boxW, boxH, text, round: coord.round }
})

function showPoint(index: number) {
  hovered.value = index
  const coord = plot.value?.coords[index]
  emit('hover', coord ? { round: coord.round, label: formatValue(coord.value) } : null)
}

function hidePoint() {
  hovered.value = null
  emit('hover', null)
}

const summary = computed(() => {
  const name = heading.value
  const steps = props.points
    .map((point) => `kolejka ${point.round || '—'} ${formatValue(point[props.stat])}`)
    .join(', ')
  return `${name} po kolejnych kolejkach: ${steps}.`
})
</script>

<template>
  <component
    :is="bare ? 'div' : 'section'"
    :class="bare ? '' : 'rounded-2xl bg-surface-2 p-4'"
    :aria-label="`Przebieg sezonu: ${heading}`"
  >
    <div v-if="!bare" class="flex items-end justify-between gap-3">
      <h3 class="label text-muted">Przebieg sezonu</h3>
      <p class="label text-muted">{{ heading }}</p>
    </div>

    <svg
      v-if="plot"
      :class="bare ? 'w-full' : 'mt-3 w-full'"
      :viewBox="`0 0 ${plot.width} ${plot.height}`"
      role="img"
      :aria-label="summary"
      @mouseleave="hidePoint"
    >
      <polygon
        v-if="plot.coords.length > 1"
        :points="plot.area"
        fill="currentColor"
        class="text-lime"
        opacity="0.16"
      />
      <polyline
        v-if="plot.coords.length > 1"
        :points="plot.line"
        fill="none"
        stroke="currentColor"
        class="text-lime"
        stroke-width="2"
        stroke-linejoin="round"
        stroke-linecap="round"
      />
      <g
        v-for="(coord, index) in plot.coords"
        :key="`${coord.round}-${index}`"
        class="cursor-pointer"
        @mouseenter="showPoint(index)"
      >
        <circle :cx="coord.x" :cy="coord.y" r="12" fill="transparent" />
        <circle
          :cx="coord.x"
          :cy="coord.y"
          :r="hovered === index ? 5.5 : index === plot.coords.length - 1 ? 4.5 : 3"
          fill="currentColor"
          class="pointer-events-none text-lime"
        >
          <title>Kolejka {{ coord.round || '—' }}: {{ formatValue(coord.value) }}</title>
        </circle>
      </g>
      <g v-if="active" class="pointer-events-none">
        <rect
          :x="active.x"
          :y="active.y"
          :width="active.boxW"
          :height="active.boxH"
          rx="4"
          fill="currentColor"
          class="text-lime"
          opacity="0.2"
        />
        <text
          :x="active.x + active.boxW / 2"
          :y="active.y + 12"
          text-anchor="middle"
          fill="currentColor"
          class="text-[11px] font-display font-black text-lime"
        >
          {{ active.text }}
        </text>
      </g>
      <text
        :x="plot.left - 8"
        :y="plot.topCoord.y + 3"
        text-anchor="end"
        fill="currentColor"
        class="text-[10px] font-sans text-muted"
      >
        {{ formatValue(plot.topCoord.value) }}
      </text>
      <text
        v-if="plot.showMin"
        :x="plot.left - 8"
        :y="plot.bottomCoord.y + 3"
        text-anchor="end"
        fill="currentColor"
        class="text-[10px] font-sans text-muted"
      >
        {{ formatValue(plot.bottomCoord.value) }}
      </text>
      <text
        v-for="(coord, index) in plot.coords"
        :key="`label-${coord.round}-${index}`"
        :x="coord.x"
        :y="plot.height - 6"
        text-anchor="middle"
        fill="currentColor"
        class="pointer-events-none text-[10px] font-sans"
        :class="hovered === index ? 'text-lime' : 'text-muted'"
      >
        {{ coord.round || '—' }}
      </text>
    </svg>
    <p class="sr-only">{{ summary }}</p>
  </component>
</template>
