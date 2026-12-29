import type { ArxVector3 } from 'arx-convert/types'
import { shallowRef, type ShallowRef } from 'vue'

/**
 * The polygon the crosshair of the walkable view is on.
 *
 * @remarks
 * The views are the only ones that can read the ray, and a widget is not a view: this store is the one value
 * between them. The walkable view writes the polygon it picks on every frame it draws, and the widgets that
 * describe a face (the polygon inspector) read it.
 *
 * The value is a polygon index of {@link ../level/levelStore}, exactly like the selection, so an edit that
 * moves the indices around leaves it stale — it is read as a hint, and a widget has to drop an index the level
 * no longer has.
 */
export type CrosshairStore = {
  /**
   * The polygon under the crosshair, or `undefined` when the ray hits nothing.
   */
  readonly polygon: ShallowRef<number | undefined>
  /**
   * The point of the level the crosshair is on, in the game's coordinates, or `undefined` when the ray hits nothing.
   *
   * @remarks
   * The point is the exact intersection of the crosshair with the terrain. The light and entity creation read it, so
   * the new object stands under the crosshair and not in the middle of the face.
   */
  readonly point: ShallowRef<ArxVector3 | undefined>
  /**
   * Reports the polygon the crosshair is on, and the point where the ray met it.
   *
   * @param polygon The polygon, or `undefined` for nothing.
   * @param point The point of the ray hit, in the game's coordinates.
   */
  readonly set: (polygon: number | undefined, point?: ArxVector3) => void
}

/**
 * Builds the store of the crosshair.
 *
 * @returns The store, with nothing under the crosshair.
 */
export function createCrosshairStore(): CrosshairStore {
  const polygon = shallowRef<number | undefined>(undefined)
  const point = shallowRef<ArxVector3 | undefined>(undefined)

  return {
    polygon,
    point,
    set: (next: number | undefined, nextPoint?: ArxVector3): void => {
      // a shallow ref compares its value: a frame that finds the same face writes the same number, and nothing
      // watching the store wakes up (the walkable view picks on every frame it draws)
      polygon.value = next

      if (next === undefined || nextPoint === undefined) {
        point.value = undefined
      } else {
        point.value = { ...nextPoint }
      }
    },
  }
}

/**
 * The polygon under the crosshair of the walkable view.
 */
export const crosshairStore = createCrosshairStore()
