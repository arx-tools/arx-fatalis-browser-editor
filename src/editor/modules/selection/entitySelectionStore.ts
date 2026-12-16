import { shallowRef, type ShallowRef } from 'vue'
import { isPlayerSelected } from '../level/entities/playerSpawn.ts'
import type { SelectionMode } from './selectionStore.ts'

/**
 * The entities the editor has selected.
 *
 * @remarks
 * The selection is stored as **indices of the DLF's interactive objects** (the order of `map.dlf.interactiveObjects`),
 * the way the light selection keeps the indices of `map.lights`: an entity has an identifier of its own, but two
 * entities of a level can share it, so the place in the list is what tells them apart. The entity list and the markers
 * of the walkable view share this store, and a pick of a marker writes into it.
 *
 * The **set** of the selection is what the list highlights and what a delete, a copy or the entity gizmo walks; the
 * `entity` is the **focus** of the set, the one the editor shows (2026-12-03, the owner: more entities at once). The
 * spawn of the player is a pick of its own (`isPlayerSelected`), and a Shift or Ctrl pick keeps it beside the entities:
 * the entity gizmo then moves and turns the two together (2026-12-16, the owner).
 */
export type EntitySelectionStore = {
  /**
   * The selected entity, or `undefined` when nothing is selected.
   */
  readonly entity: ShallowRef<number | undefined>
  /**
   * The selected entities, as a read only set.
   */
  readonly entities: ShallowRef<ReadonlySet<number>>
  /**
   * The entity under the crosshair of the view, which the markers draw brighter.
   */
  readonly hover: ShallowRef<number | undefined>
  /**
   * Takes the selection to an entity, or drops it.
   *
   * @param entity The index of the entity in `map.dlf.interactiveObjects`, or `undefined` to drop the selection.
   */
  readonly select: (entity: number | undefined) => void
  /**
   * Puts a group of entities into the selection, or takes them out of it.
   *
   * @param entities The indices of the entities of the gesture.
   * @param mode Whether the group replaces the selection, adds to it or is removed from it.
   */
  readonly selectMany: (entities: readonly number[], mode: SelectionMode) => void
  /**
   * Puts an entity under the crosshair, or takes the hover away.
   *
   * @param entity The index of the entity in `map.dlf.interactiveObjects`, or `undefined` for no hover.
   */
  readonly setHover: (entity: number | undefined) => void
  /**
   * Drops the selection.
   */
  readonly clear: () => void
}

/**
 * Builds an entity selection store.
 *
 * @returns The store, with an empty selection.
 */
export function createEntitySelectionStore(): EntitySelectionStore {
  const store: EntitySelectionStore = {
    entity: shallowRef<number | undefined>(undefined),
    entities: shallowRef<ReadonlySet<number>>(new Set()),
    hover: shallowRef<number | undefined>(undefined),
    select: (entity: number | undefined): void => {
      store.entity.value = entity

      if (entity === undefined) {
        store.entities.value = new Set()
      } else {
        store.entities.value = new Set([entity])
      }

      // a single pick of an entity takes the spawn away, the way a click on the entity list replaces what the crosshair
      // had; the Shift and Ctrl of `selectMany` can keep the spawn beside the entity (2026-12-16, the owner)
      if (entity !== undefined) {
        isPlayerSelected.value = false
      }
    },
    selectMany: (group: readonly number[], mode: SelectionMode): void => {
      if (mode === 'replace') {
        store.entities.value = new Set(group)
        store.entity.value = group.at(-1)

        // a plain pick replaces the selection, the spawn with it; the Shift and Ctrl keep the spawn beside it
        if (group.length > 0) {
          isPlayerSelected.value = false
        }

        return
      }

      const next = new Set(store.entities.value)

      for (const entity of group) {
        if (mode === 'remove') {
          next.delete(entity)
        } else {
          next.add(entity)
        }
      }

      store.entities.value = next

      if (mode === 'add' && group.length > 0) {
        // the focus goes to the last of the group: the author clicked it last, and the editor follows the click
        store.entity.value = group.at(-1)
      }

      // on a remove the focus stays where it was while it is still selected, and goes to the first of what is left otherwise
      const focused = store.entity.value

      if (focused === undefined || !next.has(focused)) {
        store.entity.value = next.values().next().value
      }
    },
    setHover: (entity: number | undefined): void => {
      store.hover.value = entity
    },
    clear: (): void => {
      store.entity.value = undefined
      store.entities.value = new Set()
    },
  }

  return store
}

/**
 * The single store of the entity selection: the list, the markers and the pick all read this one.
 */
export const entitySelectionStore: EntitySelectionStore = createEntitySelectionStore()
