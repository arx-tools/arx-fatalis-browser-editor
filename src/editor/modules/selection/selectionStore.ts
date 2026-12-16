import { computed, shallowRef, watch, type ComputedRef, type ShallowRef } from 'vue'
import { onKeyboardAction } from '../keyboard/keyboard.ts'
import { entityHoverStore } from './entityHoverStore.ts'
import { textureSelectionStore } from './textureSelectionStore.ts'

/**
 * What a gesture does with the items it touches.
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
 * What a selection item is: the kind of the thing, and its place in the list of its kind.
 *
 * @remarks
 * The faces are the **polygon indices** of the level (the order of `ArxMap.polygons`), not triangles: a quad is one
 * polygon with two triangles, so it counts once here. The lights are the indices of `map.lights`, the entities the
 * indices of the DLF list, and the spawn is the one player of a level (`index` 0, the value of {@link SPAWN_ITEM}).
 * A later kind (a room, an anchor) can join with its own `kind` and its own index.
 */
export type SelectionKind = 'face' | 'entity' | 'light' | 'spawn'

/**
 * One selected item: the kind of the thing and the index of it.
 */
export type SelectionItem = {
  /**
   * The kind of the item, like `face`.
   */
  readonly kind: SelectionKind
  /**
   * The index of the item in the list of its kind; the spawn is always 0.
   */
  readonly index: number
}

/**
 * The one spawn of the player, as a selection item.
 */
export const SPAWN_ITEM: SelectionItem = { index: 0, kind: 'spawn' }

/**
 * The sets of the selection, one per kind.
 */
type SelectionSnapshot = {
  readonly faces: ReadonlySet<number>
  readonly lights: ReadonlySet<number>
  readonly entities: ReadonlySet<number>
  readonly spawn: boolean
}

/**
 * The empty selection: the sets are shared by the snapshots that do not hold a kind, and are never mutated.
 */
const EMPTY_SELECTION: SelectionSnapshot = {
  entities: new Set(),
  faces: new Set(),
  lights: new Set(),
  spawn: false,
}

/**
 * The selection of the editor: the faces, the lights, the entities and the spawn of the player, as one state.
 *
 * @remarks
 * The kinds live in **one** selection: the views, the inspectors and the gestures of the walkable view read and write
 * the same store. The three modes work the same on every kind: `replace` puts the given items in and drops everything
 * else (the other kinds too), `add` adds to the selection and `remove` takes out of it. A `Shift` and a `Ctrl` pick can
 * therefore gather a face, a light and an entity together, and the plain click of the next pick replaces all of them.
 *
 * A kind is only an index in the plain list of the level: an edit that moves a list (a delete, a paste, an insert)
 * makes the indices of that kind stale, and the step that moves it drops the selection of the kind (see
 * `modules/level/edit/editing.ts`). The editor does not protect the lists; it reads the indices fresh.
 */
export type SelectionStore = {
  /**
   * The selected polygons, as a read only set.
   */
  readonly faces: ComputedRef<ReadonlySet<number>>
  /**
   * The selected lights, as a read only set of indices of `map.lights`.
   */
  readonly lights: ComputedRef<ReadonlySet<number>>
  /**
   * The selected entities, as a read only set of indices of the DLF list.
   */
  readonly entities: ComputedRef<ReadonlySet<number>>
  /**
   * Whether the spawn of the player is selected.
   */
  readonly spawn: ComputedRef<boolean>
  /**
   * The selected entity the editor follows, or `undefined` when no entity is selected.
   *
   * @remarks
   * The **focus** of the entity selection: the entity list scrolls to it and shows it, and the entity editor edits it.
   * It is a place inside the selection, not a selection of its own; it survives a pick that leaves it selected and goes
   * with the entity that leaves the selection.
   */
  readonly entityFocus: ShallowRef<number | undefined>
  /**
   * How many items are selected: a quad counts as one face, and the spawn counts as one item.
   */
  readonly count: ComputedRef<number>
  /**
   * Puts a group of items into the selection, or takes them out of it.
   *
   * @param items The items of the gesture.
   * @param mode Whether the group replaces the whole selection, adds to it or is removed from it.
   */
  readonly selectMany: (items: readonly SelectionItem[], mode: SelectionMode) => void
  /**
   * Puts a group of faces into the selection, or takes them out of it.
   *
   * @param faces The polygon indices of the gesture.
   * @param mode Whether the group replaces the whole selection, adds to it or is removed from it.
   */
  readonly selectFaces: (faces: readonly number[], mode: SelectionMode) => void
  /**
   * Puts a group of lights into the selection, or takes them out of it.
   *
   * @param lights The indices of the lights of the gesture.
   * @param mode Whether the group replaces the whole selection, adds to it or is removed from it.
   */
  readonly selectLights: (lights: readonly number[], mode: SelectionMode) => void
  /**
   * Puts a group of entities into the selection, or takes them out of it.
   *
   * @param entities The indices of the entities of the gesture.
   * @param mode Whether the group replaces the whole selection, adds to it or is removed from it.
   */
  readonly selectEntities: (entities: readonly number[], mode: SelectionMode) => void
  /**
   * Empties the whole selection.
   */
  readonly clear: () => void
  /**
   * Empties the selected faces and leaves the other kinds alone.
   */
  readonly clearFaces: () => void
  /**
   * Empties the selected lights and leaves the other kinds alone.
   */
  readonly clearLights: () => void
  /**
   * Empties the selected entities (and the focus of them) and leaves the other kinds alone.
   */
  readonly clearEntities: () => void
}

/**
 * Builds a selection store.
 *
 * @returns The store, with an empty selection.
 */
export function createSelectionStore(): SelectionStore {
  const snapshot = shallowRef<SelectionSnapshot>(EMPTY_SELECTION)
  const entityFocus = shallowRef<number | undefined>(undefined)

  const faces = computed(() => {
    return snapshot.value.faces
  })
  const lights = computed(() => {
    return snapshot.value.lights
  })
  const entities = computed(() => {
    return snapshot.value.entities
  })
  const spawn = computed(() => {
    return snapshot.value.spawn
  })
  const count = computed(() => {
    const { entities: selectedEntities, faces: selectedFaces, lights: selectedLights, spawn: hasSpawn } = snapshot.value
    let total = selectedFaces.size + selectedLights.size + selectedEntities.size

    if (hasSpawn) {
      total = total + 1
    }

    return total
  })

  /**
   * Puts a group of indices into a set, or takes them out of it.
   *
   * @param target The set to write, a copy of the snapshot's set.
   * @param group The indices of the gesture.
   * @param mode Whether the group adds or takes away.
   */
  function applyGroup(target: Set<number>, group: readonly number[], mode: SelectionMode): void {
    for (const index of group) {
      if (mode === 'remove') {
        target.delete(index)
      } else {
        target.add(index)
      }
    }
  }

  /**
   * Keeps the entity focus inside the entities of the selection.
   *
   * @param next The entities the selection holds after the gesture.
   * @param mode The mode of the gesture.
   * @param group The entities of the gesture, in the order the author picked them.
   */
  function reconcileEntityFocus(next: ReadonlySet<number>, mode: SelectionMode, group: readonly number[]): void {
    // an add or a replace follows the last entity of the gesture: the author clicked it last
    if ((mode === 'add' || mode === 'replace') && group.length > 0) {
      entityFocus.value = group.at(-1)

      return
    }

    // on a remove the focus stays while it is still selected, and goes to the first of what is left otherwise
    const focused = entityFocus.value

    if (focused !== undefined && next.has(focused)) {
      return
    }

    entityFocus.value = next.values().next().value
  }

  return {
    count,
    entities,
    entityFocus,
    faces,
    lights,
    spawn,
    selectMany: (items: readonly SelectionItem[], mode: SelectionMode): void => {
      const faceGroup: number[] = []
      const lightGroup: number[] = []
      const entityGroup: number[] = []
      let spawnItem = false

      for (const item of items) {
        switch (item.kind) {
          case 'face': {
            faceGroup.push(item.index)

            break
          }

          case 'light': {
            lightGroup.push(item.index)

            break
          }

          case 'entity': {
            entityGroup.push(item.index)

            break
          }

          case 'spawn': {
            spawnItem = true

            break
          }
        }
      }

      if (mode === 'replace') {
        snapshot.value = {
          entities: new Set(entityGroup),
          faces: new Set(faceGroup),
          lights: new Set(lightGroup),
          spawn: spawnItem,
        }
        reconcileEntityFocus(snapshot.value.entities, mode, entityGroup)

        return
      }

      let nextFaces: ReadonlySet<number> = snapshot.value.faces
      let nextLights: ReadonlySet<number> = snapshot.value.lights
      let nextEntities: ReadonlySet<number> = snapshot.value.entities
      let nextSpawn = snapshot.value.spawn

      if (faceGroup.length > 0) {
        const next = new Set(nextFaces)

        applyGroup(next, faceGroup, mode)
        nextFaces = next
      }

      if (lightGroup.length > 0) {
        const next = new Set(nextLights)

        applyGroup(next, lightGroup, mode)
        nextLights = next
      }

      if (entityGroup.length > 0) {
        const next = new Set(nextEntities)

        applyGroup(next, entityGroup, mode)
        nextEntities = next
      }

      if (spawnItem) {
        nextSpawn = mode === 'add'
      }

      snapshot.value = {
        entities: nextEntities,
        faces: nextFaces,
        lights: nextLights,
        spawn: nextSpawn,
      }

      if (entityGroup.length > 0) {
        reconcileEntityFocus(nextEntities, mode, entityGroup)
      }
    },
    selectFaces: (group: readonly number[], mode: SelectionMode): void => {
      if (mode === 'replace') {
        snapshot.value = {
          entities: EMPTY_SELECTION.entities,
          faces: new Set(group),
          lights: EMPTY_SELECTION.lights,
          spawn: false,
        }
        entityFocus.value = undefined

        return
      }

      const next = new Set(snapshot.value.faces)

      applyGroup(next, group, mode)
      snapshot.value = { ...snapshot.value, faces: next }
    },
    selectLights: (group: readonly number[], mode: SelectionMode): void => {
      if (mode === 'replace') {
        snapshot.value = {
          entities: EMPTY_SELECTION.entities,
          faces: EMPTY_SELECTION.faces,
          lights: new Set(group),
          spawn: false,
        }
        entityFocus.value = undefined

        return
      }

      const next = new Set(snapshot.value.lights)

      applyGroup(next, group, mode)
      snapshot.value = { ...snapshot.value, lights: next }
    },
    selectEntities: (group: readonly number[], mode: SelectionMode): void => {
      if (mode === 'replace') {
        snapshot.value = {
          entities: new Set(group),
          faces: EMPTY_SELECTION.faces,
          lights: EMPTY_SELECTION.lights,
          spawn: false,
        }
        reconcileEntityFocus(snapshot.value.entities, mode, group)

        return
      }

      const next = new Set(snapshot.value.entities)

      applyGroup(next, group, mode)
      snapshot.value = { ...snapshot.value, entities: next }
      reconcileEntityFocus(next, mode, group)
    },
    clear: (): void => {
      snapshot.value = EMPTY_SELECTION
      entityFocus.value = undefined
    },
    clearFaces: (): void => {
      snapshot.value = { ...snapshot.value, faces: EMPTY_SELECTION.faces }
    },
    clearLights: (): void => {
      snapshot.value = { ...snapshot.value, lights: EMPTY_SELECTION.lights }
    },
    clearEntities: (): void => {
      snapshot.value = { ...snapshot.value, entities: EMPTY_SELECTION.entities }
      entityFocus.value = undefined
    },
  }
}

/**
 * The selection of the editor: one store, shared by the views, the inspectors and the pick of the crosshair.
 */
export const selectionStore: SelectionStore = createSelectionStore()

/**
 * Binds the selection keys of the editor.
 *
 * @remarks
 * Only the clearing has a key of its own (`C`): the adding and the removing live on the modifiers of a
 * click in the walkable view, because they act on what the crosshair points at. The key clears every kind together:
 * the walkable view has one crosshair, and the author means what it picks. The row of the player is a selection item
 * of the same store, so the key drops that too.
 */
export function startSelection(): void {
  // the pick of a texture is the texture of the faces of the selection: a selection that goes away leaves no pick, or the
  // tile stays yellow with nothing that could clear it (2026-11-25, the owner)
  watch(selectionStore.faces, (faces) => {
    if (faces.size === 0) {
      textureSelectionStore.clear()
    }
  })

  onKeyboardAction('clearSelection', () => {
    selectionStore.clear()
    entityHoverStore.set(undefined)
  })
}
