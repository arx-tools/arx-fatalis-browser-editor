import { shallowRef } from 'vue'
import type { ArxPolygon } from 'arx-convert/types'
import { persistedRef } from '../persistedRef/persistedRef.ts'

/**
 * Whether the `.rooms Editor` shows the level element of the lines of the caret in the views.
 *
 * @remarks
 * The switch is off by default: the mark is a reading aid of the source, and an author who types does not want the purple
 * faces of a line they pass (2026-12-08, the owner). The choice is a preference of the browser, like the marks of the
 * whitespace: the editor remembers it for the level of the next visit.
 */
export const isScriptPreviewOn = persistedRef<boolean>({
  key: 'roomsScriptPreview',
  defaultValue: false,
  persistInLocalStorage: true,
})

/**
 * The level element the lines of the caret of the `.rooms Editor` made.
 *
 * @remarks
 * The polygons are the faces a line of the source **made**: the box of a `room add` before any cut or union took parts of
 * it, the box of a `room remove`, or the two of them for two lines. The lights are the indices of the `with light` lines
 * in the lights of the level. The views draw the polygons in a pastel lilac, as if they were picked, and ring the lights
 * with the same color, so the author reads which lines build what (TODO 426).
 */
export type ScriptPreview = {
  /**
   * The faces of the lines, in the coordinates of the level.
   */
  readonly polygons: readonly ArxPolygon[]
  /**
   * The indices of the lights of the lines, in the order of the level.
   */
  readonly lights: readonly number[]
}

/**
 * The preview the views draw, and the editor writes.
 */
export const scriptPreview = shallowRef<ScriptPreview>({ polygons: [], lights: [] })

/**
 * Puts a preview on the views, or takes the mark off them.
 *
 * @param preview The faces and the lights of the lines of the caret, or empty lists.
 */
export function setScriptPreview(preview: ScriptPreview): void {
  scriptPreview.value = preview
}

/**
 * Takes the mark off the views.
 */
export function clearScriptPreview(): void {
  if (scriptPreview.value.polygons.length === 0 && scriptPreview.value.lights.length === 0) {
    return
  }

  scriptPreview.value = { polygons: [], lights: [] }
}
