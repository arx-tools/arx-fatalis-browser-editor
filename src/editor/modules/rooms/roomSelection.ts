import { watch } from 'vue'
import type { ArxPolygon } from 'arx-convert/types'
import { logicalFacesOf } from '../level/edit/modelFaceView.ts'
import type { ArxMap } from '../../../generator/ArxMap.ts'
import { selectionStore, type SelectionMode } from '../selection/selectionStore.ts'
import { levelStore } from '../level/edit/levelStore.ts'
import { roomRevision } from './roomRevision.ts'
import { selectedRooms, selectRoom, selectRooms } from './roomStore.ts'

/**
 * The faces of a room.
 *
 * @param map The level to read.
 * @param room The id of the room.
 *
 * @returns The indices of the polygons in the room, in the order of the level.
 */
export function facesOfRoom(map: ArxMap, room: number): number[] {
  const faces: number[] = []

  for (let index = 0; index < map.polygons.length; index = index + 1) {
    if (map.polygons[index]?.room === room) {
      faces.push(index)
    }
  }

  return faces
}

/**
 * The rooms the faces of a selection are in.
 *
 * @param map The level to read.
 * @param faces The selected polygons.
 *
 * @returns The ids of their rooms, which is an empty set when nothing is selected.
 */
export function roomsOfFaces(map: ArxMap, faces: ReadonlySet<number>): Set<number> {
  const rooms = new Set<number>()

  for (const face of faces) {
    const room = map.polygons[face]?.room

    if (room !== undefined) {
      rooms.add(room)
    }
  }

  return rooms
}

/**
 * Reads the rooms whose every face is in the selection.
 *
 * @remarks
 * A double click of the view with the room map on selects the whole room of the face, and that selection is not a pick
 * of the room: the room map and the tint still paint only the picked rooms. The row of the list still has to say that
 * the room is fully selected, so it reads the faces the selection holds, in the same large-face view the list counts
 * them. A face without a room is left out: that row is not a room.
 *
 * @param map The level.
 * @param faces The indices of the selected faces.
 * @param showModelFaces Whether the large model faces are the counted faces.
 *
 * @returns The ids of the rooms whose every face is selected.
 */
export function fullySelectedRoomsOf(map: ArxMap, faces: ReadonlySet<number>, showModelFaces = false): Set<number> {
  const total = new Map<number, number>()

  for (const face of logicalFacesOf(map, map.polygons, showModelFaces)) {
    if (face.room < 0) {
      continue
    }

    total.set(face.room, (total.get(face.room) ?? 0) + 1)
  }

  const selectedPolygons: ArxPolygon[] = []

  for (const index of faces) {
    const polygon = map.polygons[index]

    if (polygon !== undefined) {
      selectedPolygons.push(polygon)
    }
  }

  const selected = new Map<number, number>()

  for (const face of logicalFacesOf(map, selectedPolygons, showModelFaces)) {
    if (face.room < 0) {
      continue
    }

    selected.set(face.room, (selected.get(face.room) ?? 0) + 1)
  }

  const rooms = new Set<number>()

  for (const [room, count] of total) {
    if (count > 0 && selected.get(room) === count) {
      rooms.add(room)
    }
  }

  return rooms
}

/**
 * Picks a room: highlights it and selects its faces, or clears both.
 *
 * @remarks
 * The pick and the selection are one thing: a room the author clicks selects its faces, so the faces of the room arrive
 * in the view highlighted by the selection, and the room takes the stronger color of the map. A room without a face
 * keeps the pick without touching the selection, because selecting nothing would take the pick back at once.
 *
 * A `Shift` click adds the faces of the room to the selection and a `Ctrl`/`Meta` click takes them away, the same modes
 * the walkable view uses, and the pick follows the modes: the room is added to, or taken out of, the set the map paints.
 *
 * A pick is **not** what a gesture of the view makes: a click, a rectangle or a double click on the level selects faces,
 * and the rooms of those faces are not picked (2026-12-05, the owner: one face selected must not paint its whole room).
 * The selection inspector says which room the faces are in; the room map and the tint paint only the pick and the
 * hover.
 *
 * @param room The room to pick, or `undefined` to clear the pick and the selection.
 * @param mode Whether the room replaces the selection, adds to it or is taken out of it.
 */
export function pickRoom(room: number | undefined, mode: SelectionMode = 'replace'): void {
  if (room === undefined) {
    selectRoom(undefined)
    selectionStore.clear()

    return
  }

  if (mode === 'replace') {
    selectRoom(room)
  }

  if (mode === 'add' && !selectedRooms.value.has(room)) {
    selectRooms(new Set([...selectedRooms.value, room]))
  }

  if (mode === 'remove' && selectedRooms.value.has(room)) {
    selectRooms(
      new Set(
        [...selectedRooms.value].filter((picked) => {
          return picked !== room
        }),
      ),
    )
  }

  const map = levelStore.map.value

  if (map === undefined) {
    return
  }

  const faces = facesOfRoom(map, room)

  if (faces.length === 0) {
    return
  }

  selectionStore.selectFaces(faces, mode)
}

/**
 * Tells whether a pick is the selection.
 *
 * @remarks
 * A pick of the list (or of the room map) selects the faces of its rooms, so the two are the same set. A gesture of the
 * view selects faces, and that is not a pick: the room map and the tint paint a room the author picked, and a face
 * selection must not paint a room the author did not (2026-12-05, the owner: one face selected painted the whole room).
 *
 * @param map The level to read.
 * @param rooms The picked rooms.
 * @param faces The selected faces.
 *
 * @returns True when the faces are exactly the faces of the rooms.
 */
export function isPickOfSelection(map: ArxMap, rooms: ReadonlySet<number>, faces: ReadonlySet<number>): boolean {
  if (rooms.size === 0) {
    return false
  }

  const pickedFaces = new Set<number>()

  for (const room of rooms) {
    for (const face of facesOfRoom(map, room)) {
      pickedFaces.add(face)
    }
  }

  if (pickedFaces.size !== faces.size) {
    return false
  }

  for (const face of faces) {
    if (!pickedFaces.has(face)) {
      return false
    }
  }

  return true
}

/**
 * Drops the pick when the selection is no longer the faces of the picked rooms.
 *
 * @remarks
 * The other half of {@link pickRoom}: a gesture of the view (a click, a rectangle, a double click) writes the selection,
 * and the pick of the list goes with it, so the room map and the tint paint only what the author picked. A selection
 * that holds the faces of the picked rooms (a `Shift`/`Ctrl` pick of the list, or an edit that keeps them) keeps the
 * pick; anything else clears it.
 *
 * The watch is on the **selection** and not on the level: a room the author picks is a face selection, and the level
 * arriving gives the faces their rooms, which the next selection reads. A write of the rooms counts too: a move takes
 * the selected faces into another room without touching the selection, and the pick goes with the room the faces left
 * (2026-11-15; the pick is not the rooms of the faces, 2026-12-05, the owner).
 */
export function startRoomSelection(): void {
  watch(
    [
      (): ReadonlySet<number> => {
        return selectionStore.faces.value
      },
      roomRevision,
    ],
    ([faces]): void => {
      const map = levelStore.map.value

      if (map === undefined) {
        return
      }

      if (selectedRooms.value.size === 0) {
        return
      }

      if (!isPickOfSelection(map, selectedRooms.value, faces)) {
        selectRooms(new Set())
      }
    },
  )
}
