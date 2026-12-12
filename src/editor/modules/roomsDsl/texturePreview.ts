import { bitmapOf, loadBitmap } from '../textures/textureCatalog.ts'
import type { TextureEntry } from '../textures/textureEntry.ts'

/**
 * The largest side the preview of a texture shows, in pixels: a texture of the game is a few hundred pixels, and a big
 * one is scaled down to this box (2026-12-12, the owner).
 */
const PREVIEW_SIZE = 512

/**
 * The wait before the preview opens, so a pointer that only crosses the thumbnail does not flash a picture.
 */
const PREVIEW_DELAY = 250

/**
 * The box of the preview of a texture, while it is on the screen.
 */
let preview: HTMLElement | undefined

/**
 * The timeout of the preview, while the pointer stands on a thumbnail.
 */
let timer: ReturnType<typeof setTimeout> | undefined

/**
 * The number of the preview the pointer asked for: a picture that arrives after the pointer left is dropped.
 */
let generation = 0

/**
 * Draws the box of the preview of a texture, when its picture is at hand.
 *
 * @param entry The texture to show.
 * @param anchor The box of the thumbnail the pointer stands on.
 * @param asked The number of the preview that asked for the picture.
 * @param caption The word under the picture, or the name of the texture when it has none.
 */
async function openPreviewOf(
  entry: TextureEntry,
  anchor: DOMRect,
  asked: number,
  caption: string | undefined,
): Promise<void> {
  await loadBitmap(entry)

  const bitmap = bitmapOf(entry).value

  if (bitmap === undefined || asked !== generation) {
    return
  }

  const scale = Math.min(1, PREVIEW_SIZE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')

  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)

  const label = document.createElement('span')
  const box = document.createElement('div')

  label.className = 'name'
  label.textContent = caption ?? entry.name
  box.className = 'rooms-texture-preview'
  box.append(canvas, label)
  document.body.append(box)

  const boxRect = box.getBoundingClientRect()
  const left = Math.max(8, Math.min(anchor.left, globalThis.innerWidth - boxRect.width - 8))
  let top = anchor.bottom + 6

  if (!(anchor.bottom + boxRect.height + 8 <= globalThis.innerHeight)) {
    top = Math.max(8, anchor.top - boxRect.height - 6)
  }

  box.style.left = `${left}px`
  box.style.top = `${top}px`
  preview = box
}

/**
 * Takes the preview of a texture off the screen.
 */
export function hideTexturePreview(): void {
  generation = generation + 1

  if (timer !== undefined) {
    clearTimeout(timer)
    timer = undefined
  }

  preview?.remove()
  preview = undefined
}

/**
 * Shows the picture of a texture beside the thumbnail the pointer stands on.
 *
 * @remarks
 * The inline thumbnail of a face and the tiles of the picker show a texture at a few pixels: the preview shows the
 * picture at its own size (or 512 pixels at most) after a short wait, and it follows the pointer away (2026-12-12, the
 * owner).
 *
 * @param entry The texture to show.
 * @param anchor The box of the thumbnail.
 * @param caption The word under the picture, or the name of the texture when it has none.
 */
export function showTexturePreviewOf(entry: TextureEntry, anchor: DOMRect, caption?: string): void {
  hideTexturePreview()

  const asked = generation

  timer = setTimeout(() => {
    timer = undefined
    void openPreviewOf(entry, anchor, asked, caption)
  }, PREVIEW_DELAY)
}
