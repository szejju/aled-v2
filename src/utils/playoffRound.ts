/**
 * Nazwy rund barażowych. Stare zapisy po angielsku czytamy tak samo jak polskie.
 */

export type PlayoffStage = 'semifinal' | 'final'

const SEMIFINALS = new Set([
  'semifinal',
  'semifinał',
  'polfinal',
  'polfinał',
  'półfinał',
  'półfinały',
  'polfinaly',
])

const FINALS = new Set(['final', 'finał', 'finaly', 'finały'])

export function playoffStage(round: unknown): PlayoffStage | null {
  const key = String(round ?? '')
    .trim()
    .toLocaleLowerCase('pl')
    .replace(/[\s_-]+/g, '')
  if (!key) return null
  if (SEMIFINALS.has(key)) return 'semifinal'
  if (FINALS.has(key)) return 'final'
  return null
}

export function playoffRoundTitle(round: unknown): string | null {
  const stage = playoffStage(round)
  if (stage === 'semifinal') return 'Półfinał'
  if (stage === 'final') return 'Finał'
  return null
}
