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
   * The entity whose row the pointer of the Entity List is on, or `undefined` when it is on no row.
   */
  readonly inspector: ShallowRef<number | undefined>
  /**
   * Reports the entity the crosshair is on.
   *
   * @param entity The entity, or `undefined` for none.
   */
  readonly set: (entity: number | undefined) => void
  /**
   * Reports the entity whose row the pointer of the Entity List is on.
   *
   * @param entity The entity, or `undefined` for no row.
   */
  readonly setInspector: (entity: number | undefined) => void
}

/**
 * Builds the store of the entity hover.
 *
 * @returns The store, with no entity under the crosshair.
 */
export function createEntityHoverStore(): EntityHoverStore {
  const entity = shallowRef<number | undefined>(undefined)
  const inspector = shallowRef<number | undefined>(undefined)

  return {
    entity,
    inspector,
    set: (next: number | undefined): void => {
      // a shallow ref compares its value: a frame that finds the same entity writes the same number, and nothing
      // watching the store wakes up (the walkable view picks on every frame it draws)
      entity.value = next
    },
    setInspector: (next: number | undefined): void => {
      inspector.value = next
    },
  }
}

/**
 * The entity the view or the Entity List lights, with the list winning while its pointer is on a row.
 *
 * @param store The hover store to read.
 *
 * @returns The entity to outline, or `undefined` when neither side hovers one.
 */
export function hoveredEntityOf(store: EntityHoverStore): number | undefined {
  return store.inspector.value ?? store.entity.value
}

/**
 * The entity under the crosshair of the walkable view, and the entity of the hovered row of the Entity List.
 */
export const entityHoverStore = createEntityHoverStore()
