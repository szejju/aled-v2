/**
 * Kafelek social 1080 px szerokości. Podgląd jest pomniejszony, kopia do schowka idzie w pełnej rozdzielczości.
 */
import type { StoryCard, StoryPoster } from '@/utils/socialRound'

export type CardFormat = 'story' | 'board'

export const CARD_WIDTH = 1080
export const STORY_HEIGHT = 1920
export const BOARD_HEIGHT = 1350
const PREVIEW_WIDTH = 540

const INK = '#06090f'
const LIME = '#9be22d'
const WHITE = '#ffffff'
const MUTED = '#8a96a8'
const DISPLAY = '"Saira Condensed", Impact, sans-serif'
const SANS = '"Chakra Petch", sans-serif'

let logoPromise: Promise<HTMLImageElement | null> | null = null

export function cardHeight(format: CardFormat): number {
  return format === 'story' ? STORY_HEIGHT : BOARD_HEIGHT
}

export function previewHeight(format: CardFormat): number {
  return Math.round((PREVIEW_WIDTH * cardHeight(format)) / CARD_WIDTH)
}

export function previewWidth(): number {
  return PREVIEW_WIDTH
}

export function posterPreviewWidth(): number {
  return 720
}

export function posterPreviewHeight(format: CardFormat): number {
  return Math.round((posterPreviewWidth() * cardHeight(format)) / CARD_WIDTH)
}

export function loadCardLogo(): Promise<HTMLImageElement | null> {
  if (!logoPromise) {
    logoPromise = new Promise((resolve) => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.onerror = () => resolve(null)
      image.src = '/images/aled_logo_v2_nb.png'
    })
  }
  return logoPromise
}

export async function ensureCardFonts(): Promise<void> {
  if (!document.fonts?.load) return
  await Promise.all([
    document.fonts.load(`700 32px ${SANS}`),
    document.fonts.load(`900 96px ${DISPLAY}`),
  ])
}

export function drawStoryCard(
  canvas: HTMLCanvasElement,
  card: StoryCard,
  logo: HTMLImageElement | null,
  logicalHeight: number,
): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const scale = canvas.width / CARD_WIDTH
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.clearRect(0, 0, CARD_WIDTH, logicalHeight)
  paintBackdrop(ctx, logicalHeight)
  drawHeader(ctx, card.kicker, logo)

  if (card.kind === 'match') drawMatch(ctx, card, logicalHeight)
  else drawFeat(ctx, card, logicalHeight)

  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = MUTED
  ctx.font = `600 26px ${SANS}`
  drawTracked(ctx, 'AMATORSKA LIGA E-DARTA', 540, logicalHeight - 64, 4, 'center')
}

export async function copyCardPng(card: StoryCard, format: CardFormat): Promise<'copied' | 'downloaded'> {
  const blob = await renderCardBlob(card, format)
  try {
    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') throw new Error('no-clipboard')
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
    return 'copied'
  } catch {
    downloadBlob(blob, fileName(card))
    return 'downloaded'
  }
}

export async function downloadCardPng(card: StoryCard, format: CardFormat): Promise<void> {
  downloadBlob(await renderCardBlob(card, format), fileName(card))
}

async function renderCardBlob(card: StoryCard, format: CardFormat): Promise<Blob> {
  await ensureCardFonts()
  const logo = await loadCardLogo()
  const height = cardHeight(format)
  const canvas = document.createElement('canvas')
  canvas.width = CARD_WIDTH
  canvas.height = height
  drawStoryCard(canvas, card, logo, height)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('Nie udało się przygotować obrazka.')
  return blob
}

function drawHeader(ctx: CanvasRenderingContext2D, kicker: string, logo: HTMLImageElement | null) {
  if (logo) {
    const height = 132
    const width = (height * logo.naturalWidth) / logo.naturalHeight
    ctx.drawImage(logo, 72, 48, width, height)
  } else {
    ctx.fillStyle = LIME
    ctx.font = `900 64px ${DISPLAY}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText('ALED', 72, 114)
  }
  ctx.fillStyle = WHITE
  ctx.font = `800 42px ${DISPLAY}`
  ctx.textBaseline = 'middle'
  drawTracked(ctx, kicker.toLocaleUpperCase('pl'), 1008, 114, 3, 'right')
}

function drawMatch(ctx: CanvasRenderingContext2D, card: StoryCard, height: number) {
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = MUTED
  ctx.font = `600 28px ${SANS}`
  drawTracked(ctx, card.eyebrow.toLocaleUpperCase('pl'), 540, height * 0.24, 3.5, 'center')

  ctx.fillStyle = LIME
  const headlineSize = fitSize(ctx, card.headline, 920, 80, 44, 900, DISPLAY, true)
  ctx.font = `italic 900 ${headlineSize}px ${DISPLAY}`
  ctx.fillText(card.headline, 540, height * 0.31)

  const primaryColor = card.lead === 'primary' ? LIME : WHITE
  const secondaryColor = card.lead === 'secondary' ? LIME : WHITE
  if (card.versus) {
    drawName(ctx, card.primary, 540, height * 0.42, WHITE, 58)
    drawSeasonLine(ctx, card.primaryLines, 540, height * 0.48, 'center', 880)
    drawVersus(ctx, 540, height * 0.58, 112)
    drawName(ctx, card.secondary, 540, height * 0.68, WHITE, 58)
    drawSeasonLine(ctx, card.secondaryLines, 540, height * 0.74, 'center', 880)
    return
  }
  drawName(ctx, card.primary, 540, height * 0.42, primaryColor, 60)
  drawAvg(ctx, card.primaryAvg, height * 0.47)
  drawScore(ctx, card.score1, card.score2, height * 0.575, 148)
  drawAvg(ctx, card.secondaryAvg, height * 0.68)
  drawName(ctx, card.secondary, 540, height * 0.735, secondaryColor, 60)
  if (card.chips.length > 0) drawChips(ctx, card.chips, 540, height * 0.83)
}

export function drawPoster(
  canvas: HTMLCanvasElement,
  poster: StoryPoster,
  logo: HTMLImageElement | null,
  logicalHeight: number,
): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const scale = canvas.width / CARD_WIDTH
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.clearRect(0, 0, CARD_WIDTH, logicalHeight)
  paintBackdrop(ctx, logicalHeight)
  const top = drawPosterHeader(ctx, poster, logo)
  drawPosterRows(ctx, poster, logicalHeight, top)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = MUTED
  ctx.font = `600 24px ${SANS}`
  drawTracked(ctx, 'AMATORSKA LIGA E-DARTA', 540, logicalHeight - 48, 4, 'center')
}

export async function copyPosterPng(poster: StoryPoster, format: CardFormat): Promise<'copied' | 'downloaded'> {
  const blob = await renderPosterBlob(poster, format)
  try {
    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') throw new Error('no-clipboard')
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
    return 'copied'
  } catch {
    downloadBlob(blob, posterFileName(poster))
    return 'downloaded'
  }
}

export async function downloadPosterPng(poster: StoryPoster, format: CardFormat): Promise<void> {
  downloadBlob(await renderPosterBlob(poster, format), posterFileName(poster))
}

async function renderPosterBlob(poster: StoryPoster, format: CardFormat): Promise<Blob> {
  await ensureCardFonts()
  const logo = await loadCardLogo()
  const height = cardHeight(format)
  const canvas = document.createElement('canvas')
  canvas.width = CARD_WIDTH
  canvas.height = height
  drawPoster(canvas, poster, logo, height)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('Nie udało się przygotować obrazka.')
  return blob
}

function posterFileName(poster: StoryPoster): string {
  const kind = poster.fixture ? 'zapowiedz' : 'podsumowanie'
  return `aled-${kind}-${poster.kicker.replace(/\s+/g, '-').toLocaleLowerCase('pl')}.png`
}

function drawFeat(ctx: CanvasRenderingContext2D, card: StoryCard, height: number) {
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = LIME
  ctx.font = `700 32px ${SANS}`
  drawTracked(ctx, card.eyebrow, 540, height * 0.28, 6, 'center')

  ctx.fillStyle = WHITE
  const size = fitSize(ctx, card.primary, 960, card.unit ? 188 : 220, 96, 900, DISPLAY, true)
  ctx.font = `italic 900 ${size}px ${DISPLAY}`
  const numberY = height * (card.unit ? 0.42 : 0.46)
  ctx.fillText(card.primary, 540, numberY)

  if (card.unit) {
    ctx.fillStyle = MUTED
    ctx.font = `600 28px ${SANS}`
    drawTracked(ctx, card.unit.toLocaleUpperCase('pl'), 540, numberY + size * 0.46, 4, 'center')
  }

  const nameY = height * (card.unit ? 0.66 : 0.62)
  drawName(ctx, card.secondary, 540, nameY, WHITE)
  ctx.fillStyle = MUTED
  const contextSize = fitSize(ctx, card.context, 920, 30, 20, 600, SANS, false)
  ctx.font = `600 ${contextSize}px ${SANS}`
  ctx.fillText(card.context, 540, nameY + 78)
}

function drawName(ctx: CanvasRenderingContext2D, name: string, x: number, y: number, color: string, start = 68) {
  const size = fitSize(ctx, name.toLocaleUpperCase('pl'), 940, start, 32, 900, DISPLAY, true)
  ctx.fillStyle = color
  ctx.font = `italic 900 ${size}px ${DISPLAY}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(name.toLocaleUpperCase('pl'), x, y)
}

function drawSeasonLine(
  ctx: CanvasRenderingContext2D,
  lines: string[],
  x: number,
  y: number,
  align: 'left' | 'center' | 'right',
  maxWidth: number,
) {
  if (lines.length === 0) return
  const parts = lines.flatMap((line, index) => {
    const chunk = { text: line, color: index === 0 ? LIME : WHITE }
    return index === 0 ? [chunk] : [{ text: ' · ', color: MUTED }, chunk]
  })
  const sample = parts.map((part) => part.text).join('')
  const size = fitSize(ctx, sample, maxWidth, align === 'center' ? 28 : 18, 12, 600, SANS, false)
  ctx.font = `600 ${size}px ${SANS}`
  ctx.textBaseline = 'middle'
  const widths = parts.map((part) => ctx.measureText(part.text).width)
  const total = widths.reduce((sum, width) => sum + width, 0)
  let cursor = align === 'right' ? x - total : align === 'center' ? x - total / 2 : x
  ctx.textAlign = 'left'
  parts.forEach((part, index) => {
    ctx.fillStyle = part.color
    ctx.fillText(part.text, cursor, y)
    cursor += widths[index] ?? 0
  })
}

function drawAvg(ctx: CanvasRenderingContext2D, avg: string, y: number) {
  if (!avg) return
  ctx.fillStyle = MUTED
  ctx.font = `600 26px ${SANS}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(`śr. ${avg}`, 540, y)
}

function drawVersus(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  ctx.fillStyle = LIME
  ctx.font = `italic 900 ${size}px ${DISPLAY}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('VS', x, y)
}

function drawScore(ctx: CanvasRenderingContext2D, left: number, right: number, y: number, size = 176) {
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  const colonSize = Math.round(size * 0.68)
  const a = String(left)
  const b = String(right)
  ctx.font = `900 ${size}px ${DISPLAY}`
  const aw = ctx.measureText(a).width
  const bw = ctx.measureText(b).width
  ctx.font = `900 ${colonSize}px ${DISPLAY}`
  const cw = ctx.measureText(':').width
  const gap = Math.round(size * 0.16)
  let x = 540 - (aw + gap + cw + gap + bw) / 2
  ctx.font = `900 ${size}px ${DISPLAY}`
  ctx.fillStyle = WHITE
  ctx.fillText(a, x, y)
  x += aw + gap
  ctx.font = `900 ${colonSize}px ${DISPLAY}`
  ctx.fillStyle = LIME
  ctx.fillText(':', x, y + size * 0.04)
  x += cw + gap
  ctx.font = `900 ${size}px ${DISPLAY}`
  ctx.fillStyle = WHITE
  ctx.fillText(b, x, y)
}

function paintBackdrop(ctx: CanvasRenderingContext2D, logicalHeight: number) {
  ctx.fillStyle = INK
  ctx.fillRect(0, 0, CARD_WIDTH, logicalHeight)
  const glow = ctx.createRadialGradient(540, logicalHeight * 0.42, 40, 540, logicalHeight * 0.42, 520)
  glow.addColorStop(0, 'rgba(155, 226, 45, 0.14)')
  glow.addColorStop(1, 'rgba(155, 226, 45, 0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, CARD_WIDTH, logicalHeight)
  ctx.fillStyle = LIME
  ctx.fillRect(0, 0, CARD_WIDTH, 12)
}

function drawPosterHeader(ctx: CanvasRenderingContext2D, poster: StoryPoster, logo: HTMLImageElement | null) {
  const logoHeight = 236
  let logoBottom = 0
  if (logo) {
    const width = (logoHeight * logo.naturalWidth) / logo.naturalHeight
    ctx.drawImage(logo, 1008 - width, 36, width, logoHeight)
    logoBottom = 36 + logoHeight
  }
  const textWidth = logo ? 660 : 900
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = WHITE
  const kickerSize = fitSize(ctx, poster.kicker.toLocaleUpperCase('pl'), textWidth, 78, 48, 900, DISPLAY, true)
  ctx.font = `italic 900 ${kickerSize}px ${DISPLAY}`
  ctx.fillText(poster.kicker.toLocaleUpperCase('pl'), 64, 92)
  ctx.fillStyle = LIME
  const headSize = fitSize(ctx, poster.headline.toLocaleUpperCase('pl'), textWidth, 64, 36, 900, DISPLAY, true)
  ctx.font = `italic 900 ${headSize}px ${DISPLAY}`
  ctx.fillText(poster.headline.toLocaleUpperCase('pl'), 64, 168)
  if (!poster.subtitle) return Math.max(230, logoBottom + 16)
  ctx.fillStyle = WHITE
  const subtitle = poster.subtitle.toLocaleUpperCase('pl')
  const subSize = fitSize(ctx, subtitle, textWidth, 28, 18, 600, SANS, false)
  ctx.font = `600 ${subSize}px ${SANS}`
  ctx.fillText(subtitle, 64, 228)
  return Math.max(280, logoBottom + 16)
}

function drawPosterRows(ctx: CanvasRenderingContext2D, poster: StoryPoster, logicalHeight: number, top: number) {
  const rows = poster.rows
  if (rows.length === 0) return
  const bottom = logicalHeight - 96
  const gap = rows.length > 5 ? 12 : 18
  const slot = (bottom - top - gap * (rows.length - 1)) / rows.length
  rows.forEach((row, index) => {
    const y = top + index * (slot + gap)
    drawPosterRow(ctx, row, y, slot, poster.fixture)
  })
}

function drawPosterRow(
  ctx: CanvasRenderingContext2D,
  row: StoryPoster['rows'][number],
  y: number,
  slot: number,
  fixture: boolean,
) {
  const badgeH = Math.min(36, slot * 0.22)
  const barY = y + badgeH
  const barH = Math.max(48, slot - badgeH)
  ctx.fillStyle = LIME
  ctx.font = `700 ${Math.max(16, Math.round(badgeH * 0.62))}px ${SANS}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText(`[${row.badge}]`, 72, y + badgeH * 0.45)

  roundRect(ctx, 48, barY, 984, barH, 18)
  ctx.fillStyle = '#101820'
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = '#2a3848'
  ctx.stroke()
  ctx.fillStyle = LIME
  ctx.fillRect(48, barY, 8, barH)

  const compact = barH < 118
  const season = fixture && (row.leftLines.length > 0 || row.rightLines.length > 0)
  const nameY = season
    ? barY + barH * 0.38
    : barY + (fixture || compact ? barH / 2 : barH * 0.4)
  const avgY = barY + barH * 0.72
  const leftColor = row.lead === 'primary' ? LIME : WHITE
  const rightColor = row.lead === 'secondary' ? LIME : WHITE
  const nameSize = fitSize(ctx, row.left.toLocaleUpperCase('pl'), 340, compact ? 32 : season ? 40 : 44, 20, 900, DISPLAY, true)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = leftColor
  ctx.font = `italic 900 ${nameSize}px ${DISPLAY}`
  ctx.fillText(row.left.toLocaleUpperCase('pl'), 80, nameY)
  ctx.fillStyle = rightColor
  const rightSize = fitSize(ctx, row.right.toLocaleUpperCase('pl'), 340, compact ? 32 : season ? 40 : 44, 20, 900, DISPLAY, true)
  ctx.font = `italic 900 ${rightSize}px ${DISPLAY}`
  ctx.textAlign = 'right'
  ctx.fillText(row.right.toLocaleUpperCase('pl'), 1000, nameY)

  if (season) {
    const lineY = nameY + Math.max(nameSize, rightSize) * 0.62 + 10
    drawSeasonLine(ctx, row.leftLines, 80, lineY, 'left', 360)
    drawSeasonLine(ctx, row.rightLines, 1000, lineY, 'right', 360)
    drawVersus(ctx, 540, barY + barH / 2, compact ? 28 : 42)
    return
  }

  if (!fixture && !compact && (row.leftAvg || row.rightAvg)) {
    ctx.fillStyle = MUTED
    ctx.font = `600 22px ${SANS}`
    ctx.textAlign = 'left'
    if (row.leftAvg) ctx.fillText(`śr. ${row.leftAvg}`, 80, avgY)
    ctx.textAlign = 'right'
    if (row.rightAvg) ctx.fillText(`śr. ${row.rightAvg}`, 1000, avgY)
  }

  if (fixture) {
    drawVersus(ctx, 540, barY + barH / 2, compact ? 28 : 44)
    return
  }
  const scoreSize = compact ? 42 : 64
  drawScore(ctx, row.score1, row.score2, barY + barH / 2, scoreSize)
}

function drawChips(ctx: CanvasRenderingContext2D, chips: string[], center: number, y: number) {
  ctx.font = `600 26px ${SANS}`
  const padX = 22
  const chipH = 54
  const gap = 14
  const widths = chips.map((chip) => ctx.measureText(chip).width + padX * 2)
  const total = widths.reduce((sum, width) => sum + width, 0) + gap * (chips.length - 1)
  if (total > 960) return
  let x = center - total / 2
  chips.forEach((chip, index) => {
    const width = widths[index] ?? 0
    roundRect(ctx, x, y - chipH / 2, width, chipH, chipH / 2)
    ctx.fillStyle = '#131b28'
    ctx.fill()
    ctx.lineWidth = 2
    ctx.strokeStyle = '#243044'
    ctx.stroke()
    ctx.fillStyle = WHITE
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(chip, x + width / 2, y)
    x += width + gap
  })
}

function drawTracked(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  tracking: number,
  align: 'left' | 'center' | 'right',
) {
  const chars = [...text]
  const widths = chars.map((char) => ctx.measureText(char).width)
  const total = widths.reduce((sum, width) => sum + width, 0) + tracking * Math.max(0, chars.length - 1)
  let cursor = align === 'right' ? x - total : align === 'center' ? x - total / 2 : x
  const previous = ctx.textAlign
  ctx.textAlign = 'left'
  chars.forEach((char, index) => {
    ctx.fillText(char, cursor, y)
    cursor += (widths[index] ?? 0) + tracking
  })
  ctx.textAlign = previous
}

function fitSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  start: number,
  min: number,
  weight: number,
  family: string,
  italic: boolean,
): number {
  let size = start
  while (size > min) {
    ctx.font = `${italic ? 'italic ' : ''}${weight} ${size}px ${family}`
    if (ctx.measureText(text).width <= maxWidth) return size
    size -= 2
  }
  ctx.font = `${italic ? 'italic ' : ''}${weight} ${min}px ${family}`
  return min
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  ctx.beginPath()
  ctx.roundRect(x, y, width, height, radius)
}

function fileName(card: StoryCard): string {
  const slug = card.caption
    .toLocaleLowerCase('pl')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48)
  return `aled-${slug || card.id}.png`
}

function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
