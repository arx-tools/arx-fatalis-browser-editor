import { shallowRef, type ShallowRef } from 'vue'

/**
 * The entity the crosshair of the walkable view is on.
 *
 * @remarks
 * The views are the only ones that can read the ray, and a widget is not a view: this store is the one value between
 * them. The walkable view writes the entity it picks on every frame it draws, and the outline of the models reads it (a
 * white line, like the one of a light marker), the way the light hover works.
 *
 * The value is an index of the DLF list, exactly like the entity selection, so an edit that moves the list leaves it
 * stale: the next frame of the view writes a fresh one, and a widget reads it as a hint.
 */
export type EntityHoverStore = {
  /**
   * The entity under the crosshair, or `undefined` when the ray hits no model.
   */
  readonly entity: ShallowRef<number | undefined>
  /**
   * Reports the entity the crosshair is on.
   *
   * @param entity The entity, or `undefined` for none.
   */
  readonly set: (entity: number | undefined) => void
}

/**
 * Builds the store of the entity hover.
 *
 * @returns The store, with no entity under the crosshair.
 */
export function createEntityHoverStore(): EntityHoverStore {
  const entity = shallowRef<number | undefined>(undefined)

  return {
    entity,
    set: (next: number | undefined): void => {
      // a shallow ref compares its value: a frame that finds the same entity writes the same number, and nothing
      // watching the store wakes up (the walkable view picks on every frame it draws)
      entity.value = next
    },
  }
}

/**
 * The entity under the crosshair of the walkable view.
 */
export const entityHoverStore = createEntityHoverStore()
