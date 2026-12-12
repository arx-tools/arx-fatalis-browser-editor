import { computed, shallowRef, watch, type ComputedRef, type ShallowRef } from 'vue'
import { onKeyboardAction } from '../keyboard/keyboard.ts'
import { isPlayerSelected } from '../level/entities/playerSpawn.ts'
import { entitySelectionStore } from './entitySelectionStore.ts'
import { lightSelectionStore } from './lightSelectionStore.ts'
import { textureSelectionStore } from './textureSelectionStore.ts'

/**
 * What a gesture does with the polygons it touches.
 *
 * @remarks
 * A plain click starts a new selection, `Shift` adds to it and `Ctrl` (or `Meta`) takes away from it, the
 * same reading the archived editor had. The drag of the walkable view and the double click of the texture
 * fill follow the same three modes.
 */
export type SelectionMode = 'add' | 'remove' | 'replace'

/**
 * The modifiers of a mouse event, as far as the selection cares about them.
 */
export type SelectionModifiers = {
  /**
   * Whether `Shift` is held down: the click adds to the selection.
   */
  readonly shiftKey: boolean
  /**
   * Whether `Ctrl` is held down: the click takes away from the selection.
   */
  readonly ctrlKey: boolean
  /**
   * Whether `Meta` is held down: on the apple keyboards this is the `Ctrl` of the others.
   */
  readonly metaKey: boolean
}

/**
 * Reads the mode of a click from its modifiers.
 *
 * @param event The mouse event of the click.
 *
 * @returns The mode the click asks for.
 */
export function selectionModeOf(event: SelectionModifiers): SelectionMode {
  if (event.ctrlKey || event.metaKey) {
    return 'remove'
  }

  if (event.shiftKey) {
    return 'add'
  }

  return 'replace'
}

/**
 * The modifiers the keyboard holds down, as the walkable view reads them.
 */
export type HeldModifiers = {
  /**
   * Whether `Ctrl` is held down.
   */
  readonly ctrl: boolean
  /**
   * Whether `Meta` is held down.
   */
  readonly meta: boolean
  /**
   * Whether `Shift` is held down.
   */
  readonly shift: boolean
}

/**
 * Reads the mode the keys ask for, when the view has them.
 *
 * @remarks
 * The walkable view colors the phantom outline of the crosshair with the mode of the next click, and it reads the keys
 * from the keyboard module (under a pointer lock the browser sends no event for a key change of a moving pointer).
 *
 * A field that types takes the keys away: while the `.rooms` editor (or any other input of the editor) has the focus,
 * the control key is a key of the text, and the outline keeps the color of a plain click instead of turning red
 * (2026-12-12, the owner: the Ctrl turned the phantom red while the source was typed in).
 *
 * @param typing Whether a text field of the editor has the focus.
 * @param held The modifiers that are held down.
 *
 * @returns The mode the next click would have.
 */
export function heldModeOf(typing: boolean, held: HeldModifiers): SelectionMode {
  if (typing) {
    return 'replace'
  }

  if (held.ctrl || held.meta) {
    return 'remove'
  }

  if (held.shift) {
    return 'add'
  }

  return 'replace'
}

/**
 * The polygons the editor has selected.
 *
 * @remarks
 * The selection is stored as **polygon indices** of the level (the order of `ArxMap.polygons`), not as
 * triangles: a quad is one polygon with two triangles, so it counts once here, and a later gesture can mix
 * quads and triangles without the caller knowing which is which.
 */
export type SelectionStore = {
  /**
   * The selected polygons, as a read only set.
   */
  readonly polygons: ShallowRef<ReadonlySet<number>>
  /**
   * How many polygons are selected: a quad counts as one.
   */
  readonly count: ComputedRef<number>
  /**
   * Drops the selection and keeps the given polygon.
   *
   * @param polygon The polygon the click landed on.
   */
  readonly selectOnly: (polygon: number) => void
  /**
   * Puts a polygon into the selection, if it is not there yet.
   *
   * @param polygon The polygon to add.
   */
  readonly add: (polygon: number) => void
  /**
   * Takes a polygon out of the selection, if it is there.
   *
   * @param polygon The polygon to remove.
   */
  readonly remove: (polygon: number) => void
  /**
   * Puts a group of polygons into the selection, or takes them out of it.
   *
   * @param polygons The polygons of the gesture.
   * @param mode Whether the group replaces the selection, adds to it or is removed from it.
   */
  readonly selectMany: (polygons: readonly number[], mode: SelectionMode) => void
  /**
   * Empties the selection.
   */
  readonly clear: () => void
}

/**
 * Builds a selection store.
 *
 * @returns The store, with an empty selection.
 */
export function createSelectionStore(): SelectionStore {
  const polygons = shallowRef<ReadonlySet<number>>(new Set())

  return {
    polygons,
    count: computed(() => {
      return polygons.value.size
    }),
    selectOnly: (polygon: number): void => {
      polygons.value = new Set([polygon])
    },
    add: (polygon: number): void => {
      const next = new Set(polygons.value)
      next.add(polygon)
      polygons.value = next
    },
    remove: (polygon: number): void => {
      const next = new Set(polygons.value)
      next.delete(polygon)
      polygons.value = next
    },
    selectMany: (group: readonly number[], mode: SelectionMode): void => {
      if (mode === 'replace') {
        polygons.value = new Set(group)

        return
      }

      const next = new Set(polygons.value)

      for (const polygon of group) {
        if (mode === 'remove') {
          next.delete(polygon)
        } else {
          next.add(polygon)
        }
      }

      polygons.value = next
    },
    clear: (): void => {
      polygons.value = new Set()
    },
  }
}

/**
 * The selection of the editor: one store, shared by the views and the statistics widget.
 */
export const selectionStore = createSelectionStore()

/**
 * Binds the selection keys of the editor.
 *
 * @remarks
 * Only the clearing has a key of its own (`C`): the adding and the removing live on the modifiers of a
 * click in the walkable view, because they act on what the crosshair points at. The key clears the faces,
 * the lights and the entities together: the walkable view has one crosshair, and the author means what it picks.
 * The row of the player is a pick of the same list (it is the spawn, not an entity of the DLF), so the key drops
 * that too: with the row in the list, a pick left on the spawn reads as a selection the key does not see
 * (2026-11-25, the owner).
 */
export function startSelection(): void {
  // the pick of a texture is the texture of the faces of the selection: a selection that goes away leaves no pick, or the
  // tile stays yellow with nothing that could clear it (2026-11-25, the owner)
  watch(selectionStore.polygons, (polygons) => {
    if (polygons.size === 0) {
      textureSelectionStore.clear()
    }
  })

  onKeyboardAction('clearSelection', () => {
    selectionStore.clear()
    lightSelectionStore.clear()
    entitySelectionStore.clear()
    entitySelectionStore.setHover(undefined)
    isPlayerSelected.value = false
  })
}
