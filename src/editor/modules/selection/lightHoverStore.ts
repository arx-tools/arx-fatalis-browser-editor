import { shallowRef, type ShallowRef } from 'vue'

/**
 * The light the crosshair of the walkable view is on.
 *
 * @remarks
 * The views are the only ones that can read the ray, and a widget is not a view: this store is the one value between
 * them. The walkable view writes the light it picks on every frame it draws, the ring of the overlay reads it (a white
 * ring, like the one of the pick), and the pick of a marker wins over the face behind it.
 *
 * The value is an index of `map.lights`, exactly like the selection, so an edit that moves the lights around leaves it
 * stale: the next frame of the view writes a fresh one, and a widget reads it as a hint.
 */
export type LightHoverStore = {
  /**
   * The light under the crosshair, or `undefined` when the ray hits no marker.
   */
  readonly light: ShallowRef<number | undefined>
  /**
   * The light whose row the pointer of the inspector is on, or `undefined` when it is on no row.
   */
  readonly inspector: ShallowRef<number | undefined>
  /**
   * Reports the light the crosshair is on.
   *
   * @param light The light, or `undefined` for none.
   */
  readonly set: (light: number | undefined) => void
  /**
   * Reports the light whose row the pointer of the inspector is on.
   *
   * @param light The light, or `undefined` for no row.
   */
  readonly setInspector: (light: number | undefined) => void
}

/**
 * Builds the store of the light hover.
 *
 * @returns The store, with no light under the crosshair.
 */
export function createLightHoverStore(): LightHoverStore {
  const light = shallowRef<number | undefined>(undefined)
  const inspector = shallowRef<number | undefined>(undefined)

  return {
    inspector,
    light,
    set: (next: number | undefined): void => {
      // a shallow ref compares its value: a frame that finds the same light writes the same number, and nothing
      // watching the store wakes up (the walkable view picks on every frame it draws)
      light.value = next
    },
    setInspector: (next: number | undefined): void => {
      inspector.value = next
    },
  }
}

/**
 * The light the view or the inspector lights, with the inspector winning while its pointer is on a row.
 *
 * @param store The hover store to read.
 *
 * @returns The light to outline, or `undefined` when neither side hovers one.
 */
export function hoveredLightOf(store: LightHoverStore): number | undefined {
  return store.inspector.value ?? store.light.value
}

/**
 * The light under the crosshair of the walkable view, and the light of the hovered row of the Light Inspector.
 */
export const lightHoverStore = createLightHoverStore()
