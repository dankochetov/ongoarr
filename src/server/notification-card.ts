import { readFile } from 'node:fs/promises'
import type { Renderer } from '@takumi-rs/core'
import { escapeHtml } from './notification-content'
import type { CardContent } from './notification-content'

const CARD_WIDTH = 1200
const CARD_HEIGHT = 630

const JPEG_QUALITY = 88
const FONT_SUBSETS = ['latin', 'latin-ext', 'cyrillic'] as const
const FONT_WEIGHTS = [400, 600, 700] as const

type CardImages = { poster: Uint8Array | null; backdrop: Uint8Array | null }

/** Draws the card as a JPEG. It throws when the drawing library cannot load or draw. */
export type DrawCard = (card: CardContent, images: CardImages) => Promise<Uint8Array>

/** The size follows the length, so that the status fits in one line. */
function getStatusFontSize(status: string): number {
  return Math.min(116, Math.floor(690 / (status.length * 0.56)))
}

/** The size follows the length, so that a long title still fits in the panel. */
function getPanelFontSize(title: string): number {
  return Math.max(24, Math.min(56, Math.floor(Math.sqrt(120_000 / Math.max(title.length, 1)))))
}

function buildPoster(card: CardContent, hasPoster: boolean): string {
  const box = 'width:361px;height:542px;border-radius:20px;flex:none'
  if (hasPoster) return `<img src="poster" style="object-fit:cover;${box};box-shadow:0 12px 40px rgb(0 0 0/.6)">`
  const title = card.title ?? ''
  return `<div style="${box};box-sizing:border-box;padding:32px;background:#1b1f25;color:#7d8794;display:flex;align-items:center;justify-content:center;text-align:center;overflow:hidden;font-weight:600;font-size:${getPanelFontSize(title)}px;line-height:1.2">${escapeHtml(title)}</div>`
}

function buildCardHtml(card: CardContent, hasPoster: boolean, hasBackdrop: boolean): string {
  const { color } = card
  const background = hasBackdrop
    ? "linear-gradient(160deg,rgb(11 13 16/0.68),rgb(11 13 16/0.9)),url('backdrop') center/cover"
    : `linear-gradient(160deg,${color}38,${color}0d)`
  const secondLine =
    card.secondLine === null ? '' : `<div style="margin-top:14px;font-weight:600;font-size:44px;line-height:1.2;color:#c9ced6;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${escapeHtml(card.secondLine)}</div>`
  const title =
    card.title === null
      ? ''
      : `<div style="margin-top:auto;font-weight:400;font-size:44px;line-height:1.22;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${escapeHtml(card.title)}</div>`
  return `<div style="position:relative;display:flex;overflow:hidden;width:${CARD_WIDTH}px;height:${CARD_HEIGHT}px;background:#13161b;color:#eceef1;font-family:Onest">
  <div style="position:absolute;inset:0;background:${background}"></div>
  <div style="position:relative;display:flex;gap:48px;padding:44px;width:100%">
    ${buildPoster(card, hasPoster)}
    <div style="display:flex;flex-direction:column;min-width:0;flex:1;padding:8px 0">
      <div style="font-weight:700;font-size:${getStatusFontSize(card.status)}px;line-height:1.05;color:${color};white-space:nowrap">${escapeHtml(card.status)}</div>
      ${secondLine}
      ${title}
    </div>
  </div>
</div>`
}

let rendererReady: Promise<Renderer> | null = null

/**
 * The native module loads on the first card, not at the start of the server. When it fails to load, the server
 * still runs and the next card tries again.
 */
function getRenderer(): Promise<Renderer> {
  rendererReady ??= (async () => {
    const { Renderer } = await import('@takumi-rs/core')
    const renderer = new Renderer()
    const fontDir = new URL('../../node_modules/@fontsource/onest/files/', import.meta.url)
    for (const subset of FONT_SUBSETS) {
      for (const weight of FONT_WEIGHTS) {
        const data = await readFile(new URL(`onest-${subset}-${weight}-normal.woff2`, fontDir))
        await renderer.registerFont({ name: 'Onest', weight, data })
      }
    }
    return renderer
  })().catch((error: unknown) => {
    rendererReady = null
    throw error
  })
  return rendererReady
}

export const drawCard: DrawCard = async (card, { poster, backdrop }) => {
  const renderer = await getRenderer()
  // Takumi keeps decoded images by their src, so the images are not kept: the next card has other images under the same src.
  const images = [
    ...(poster === null ? [] : [{ src: 'poster', data: poster, cache: 'none' as const }]),
    ...(backdrop === null ? [] : [{ src: 'backdrop', data: backdrop, cache: 'none' as const }]),
  ]
  return renderer.render(buildCardHtml(card, poster !== null, backdrop !== null), {
    width: CARD_WIDTH,
    height: CARD_HEIGHT,
    format: 'jpeg',
    quality: JPEG_QUALITY,
    images,
  })
}
