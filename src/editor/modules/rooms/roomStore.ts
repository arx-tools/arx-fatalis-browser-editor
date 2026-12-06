import { computed, shallowRef, type ComputedRef, type ShallowRef } from 'vue'
import { currentRoom } from './roomUnderCrosshair.ts'

/**
 * The rooms the room inspector picked, and the room map highlights.
 *
 * @remarks
 * A module level singleton, for the same reason as the level and the selection: a dock widget is its own Vue app, so
 * the panel and the 3D view can not pass values down a component tree. The values are the **ids of the rooms**, not
 * their places in the list, so an edit that changes the list does not point at another room.
 *
 * The set is the **pick** of the room list and the room map (`roomSelection.ts`): a pick selects the faces of its rooms,
 * and the set holds the rooms whose faces are exactly the selection. A gesture of the view selects faces, and that is
 * **not** a pick: one face selected must not paint its whole room (2026-12-05, the owner). More than one room can be
 * picked at once (`Shift`).
 */
export const selectedRooms: ShallowRef<ReadonlySet<number>> = shallowRef(new Set())

/**
 * The room the inspector picked, when the pick is exactly one room.
 *
 * @remarks
 * The panel and the plan of a `Merge into...` name one room; the map and the list read the set. The value is
 * `undefined` when nothing is picked, or when the pick is more than one room.
 */
export const selectedRoom: ComputedRef<number | undefined> = computed(() => {
  if (selectedRooms.value.size !== 1) {
    return undefined
  }

  const [only] = selectedRooms.value

  return only
})

/**
 * The room the pointer of the author is on, which the map lights while it is there.
 *
 * @remarks
 * It is a preview of a row, so it is gone as soon as the pointer leaves: beside the selection and the room under the
 * crosshair it is one of the highlights of the list ({@link litRooms}).
 */
export const hoveredRoom: ShallowRef<number | undefined> = shallowRef(undefined)

/**
 * The room whose name is being typed, while the field of its row is open.
 *
 * @remarks
 * The room map paints the room with the half step of its state toward the hover (2026-12-04, the owner), so the author
 * reads which room the name belongs to. The room inspector writes it, and the room map of every view reads it.
 */
export const renamingRoom: ShallowRef<number | undefined> = shallowRef(undefined)

/**
 * The rooms the tint of the level paints over the textures: the hover of the **room inspector**.
 *
 * @remarks
 * The room under the crosshair is not here: the camera walks into a room on every step, and a tint that follows it would
 * paint the art of the level while the author looks at it. The map keeps the crosshair in its hover ({@link hoverRooms}),
 * the tint is the preview of the inspector (TODO 380).
 */
export const inspectorHoverRooms: ComputedRef<ReadonlySet<number>> = computed(() => {
  const room = hoveredRoom.value

  if (room === undefined) {
    return new Set()
  }

  return new Set([room])
})

/**
 * The rooms the room map keeps at full color: the hover of the room inspector and the room under the crosshair.
 *
 * @remarks
 * The picked rooms read with the **stronger** color of the map ({@link selectedRooms}), so a hover and a pick are two
 * steps of the same color and not one (2026-12-04, the owner).
 */
export const hoverRooms: ComputedRef<ReadonlySet<number>> = computed(() => {
  const hovered = new Set<number>()
  const hover = hoveredRoom.value

  if (hover !== undefined) {
    hovered.add(hover)
  }

  const current = currentRoom.value

  if (current !== undefined) {
    hovered.add(current)
  }

  return hovered
})

/**
 * The rooms the room map lights: the picked ones, the hovered one, and the room under the crosshair.
 */
export const litRooms: ComputedRef<ReadonlySet<number>> = computed(() => {
  const lit = new Set(selectedRooms.value)

  const hovered = hoveredRoom.value

  if (hovered !== undefined) {
    lit.add(hovered)
  }

  const current = currentRoom.value

  if (current !== undefined) {
    lit.add(current)
  }

  return lit
})

/**
 * Lights the room the pointer is on, or clears the hover.
 *
 * @param room The room under the pointer, or `undefined` when the pointer left the list.
 */
export function hoverRoom(room: number | undefined): void {
  hoveredRoom.value = room
}

/**
 * Clears the hover: another level has other ids, so it does not survive it.
 */
export function clearRoomHover(): void {
  hoveredRoom.value = undefined
}

/**
 * Picks the rooms to highlight, or clears the pick.
 *
 * @param rooms The rooms to highlight; an empty set highlights none.
 */
export function selectRooms(rooms: ReadonlySet<number>): void {
  selectedRooms.value = rooms
}

/**
 * Picks one room to highlight, or clears the pick.
 *
 * @param room The room to highlight, or `undefined` to highlight none.
 */
export function selectRoom(room: number | undefined): void {
  if (room === undefined) {
    selectRooms(new Set())

    return
  }

  selectRooms(new Set([room]))
}
