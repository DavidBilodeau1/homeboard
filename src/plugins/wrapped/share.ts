/** The recap card as a story-sized picture, for the phone's share sheet. */

const WIDTH = 1080
const HEIGHT = 1920
const FONT = 'Nunito, system-ui, sans-serif'

export interface ShareCard {
  year: number
  title: string
  highlights: { value: string; label: string }[]
  /** a line under the numbers, such as the top calendar entry */
  footer?: string
}

function draw(card: ShareCard): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const ctx = canvas.getContext('2d')!
  const background = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT)
  background.addColorStop(0, '#3b1d8f')
  background.addColorStop(0.55, '#c0267a')
  background.addColorStop(1, '#ff7a45')
  ctx.fillStyle = background
  ctx.fillRect(0, 0, WIDTH, HEIGHT)

  ctx.fillStyle = 'rgba(255,255,255,0.12)'
  ctx.beginPath()
  ctx.arc(WIDTH * 0.85, HEIGHT * 0.12, 260, 0, Math.PI * 2)
  ctx.arc(WIDTH * 0.1, HEIGHT * 0.9, 320, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = '#fff'
  ctx.textBaseline = 'alphabetic'
  ctx.font = `800 54px ${FONT}`
  ctx.fillText(card.title, 90, 210)
  ctx.font = `900 300px ${FONT}`
  ctx.fillText(String(card.year), 70, 500)

  let y = 760
  for (const { value, label } of card.highlights.slice(0, 4)) {
    ctx.font = `900 150px ${FONT}`
    ctx.fillText(value, 90, y)
    ctx.font = `700 52px ${FONT}`
    ctx.fillStyle = 'rgba(255,255,255,0.85)'
    ctx.fillText(label, 94, y + 70)
    ctx.fillStyle = '#fff'
    y += 260
  }
  if (card.footer) {
    ctx.font = `800 50px ${FONT}`
    ctx.fillText(card.footer, 90, HEIGHT - 130, WIDTH - 180)
  }
  return canvas
}

/** Opens the share sheet with the card, or downloads it where sharing files isn't supported. */
export async function shareCard(card: ShareCard): Promise<void> {
  await document.fonts?.ready
  const blob = await new Promise<Blob | null>((resolve) => draw(card).toBlob(resolve, 'image/png'))
  if (!blob) return
  const file = new File([blob], `homeboard-wrapped-${card.year}.png`, { type: 'image/png' })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: `${card.title} ${card.year}` })
    } catch {
      // closing the share sheet rejects: nothing to do
    }
    return
  }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = file.name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
