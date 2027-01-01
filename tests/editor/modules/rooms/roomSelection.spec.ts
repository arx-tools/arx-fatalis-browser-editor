import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import {
  facesOfRoom,
  fullySelectedRoomsOf,
  isPickOfSelection,
  pickRoom,
  roomsOfFaces,
} from '../../../../src/editor/modules/rooms/roomSelection.ts'
import { selectedRooms, selectRooms } from '../../../../src/editor/modules/rooms/roomStore.ts'
import { createBlankLevelFiles, FLAT_PRESET } from '../../../../src/editor/modules/level/blankLevel.ts'
import { levelStore } from '../../../../src/editor/modules/level/edit/levelStore.ts'
import { selectionStore } from '../../../../src/editor/modules/selection/selectionStore.ts'
import { ArxMap } from '../../../../src/generator/ArxMap.ts'
import { Settings } from '../../../../src/generator/Settings.ts'

/**
 * Builds the blank level of the editor.
 *
 * @remarks
 * Every polygon of it is in room 1 (the generator puts a new level into that room), so a test that wants two rooms
 * moves some faces of the list.
 *
 * @returns The level, ready to be read.
 */
function mapOf(): ArxMap {
  const files = createBlankLevelFiles(FLAT_PRESET)

  return new ArxMap(files.dlf, files.fts, files.llf, { settings: new Settings({ seed: '1' }) })
}

/**
 * Builds a level of two rooms: the first three faces are in room 2, the rest stay in room 1.
 *
 * @returns The level, ready to be read.
 */
function twoRoomMap(): ArxMap {
  const map = mapOf()

  for (const index of [0, 1, 2]) {
    const polygon = map.polygons[index]

    if (polygon !== undefined) {
      polygon.room = 2
    }
  }

  return map
}

void describe('facesOfRoom', () => {
  void it('gives every face of the room, in the order of the level', () => {
    const map = mapOf()
    const faces = facesOfRoom(map, 1)

    assert.equal(faces.length, map.polygons.length)
    assert.deepEqual(
      faces,
      map.polygons.map((_polygon, index) => {
        return index
      }),
    )
  })

  void it('gives nothing for a room without a face', () => {
    assert.deepEqual(facesOfRoom(mapOf(), 7), [])
  })

  void it('follows an edit that moves a face out of the room', () => {
    const map = mapOf()
    const moved = map.polygons[3]

    if (moved !== undefined) {
      moved.room = 2
    }

    assert.equal(facesOfRoom(map, 1).length, map.polygons.length - 1)
    assert.deepEqual(facesOfRoom(map, 2), [3])
  })
})

void describe('roomsOfFaces', () => {
  void it('gives the rooms the selected faces are in', () => {
    const map = mapOf()

    assert.deepEqual(roomsOfFaces(map, new Set([0, 1, 2])), new Set([1]))
  })

  void it('gives every room of a selection that spans them', () => {
    const map = mapOf()

    if (map.polygons[0] !== undefined) {
      map.polygons[0].room = 5
    }

    assert.deepEqual(roomsOfFaces(map, new Set([0, 1, 2])), new Set([5, 1]))
  })

  void it('gives no room for an empty selection', () => {
    assert.deepEqual(roomsOfFaces(mapOf(), new Set()), new Set())
  })

  void it('skips a face the level does not have', () => {
    assert.deepEqual(roomsOfFaces(mapOf(), new Set([99_999])), new Set())
  })
})

void describe('fullySelectedRoomsOf', () => {
  void it('reads the room when every face of it is in the selection', () => {
    const map = mapOf()
    const all = new Set(
      map.polygons.map((_polygon, index) => {
        return index
      }),
    )

    assert.deepEqual(fullySelectedRoomsOf(map, all), new Set([1]))
  })

  void it('does not read a room from a part of its faces', () => {
    const map = mapOf()

    assert.deepEqual(fullySelectedRoomsOf(map, new Set([0, 1])), new Set())
  })

  void it('reads each room whole in a selection across rooms', () => {
    const map = twoRoomMap()
    const roomTwo = new Set(facesOfRoom(map, 2))
    const both = new Set([...roomTwo, ...facesOfRoom(map, 1)])

    assert.deepEqual(fullySelectedRoomsOf(map, roomTwo), new Set([2]))
    assert.deepEqual(fullySelectedRoomsOf(map, both), new Set([1, 2]))
  })

  void it('leaves the faces without a room out', () => {
    const map = mapOf()

    if (map.polygons[0] !== undefined) {
      map.polygons[0].room = -1
    }

    const all = new Set(
      map.polygons.map((_polygon, index) => {
        return index
      }),
    )

    assert.deepEqual(fullySelectedRoomsOf(map, all), new Set([1]))
    assert.deepEqual(fullySelectedRoomsOf(map, new Set([0])), new Set())
  })

  void it('counts an unsplit model face as the whole face in the large face view', () => {
    const files = createBlankLevelFiles(FLAT_PRESET)
    const map = new ArxMap(files.dlf, files.fts, files.llf, { settings: new Settings({ seed: '1' }) })

    map.setModelPolygons(files.modelPolygons)

    assert.deepEqual(fullySelectedRoomsOf(map, new Set([0]), true), new Set([1]))
    assert.deepEqual(fullySelectedRoomsOf(map, new Set([0])), new Set())
  })
})

void describe('isPickOfSelection', () => {
  void it('holds when the selection is exactly the faces of the picked rooms', () => {
    const map = twoRoomMap()
    const faces = new Set(facesOfRoom(map, 2))

    assert.equal(isPickOfSelection(map, new Set([2]), faces), true)
  })

  void it('holds for a pick of more rooms', () => {
    const map = twoRoomMap()
    const faces = new Set([...facesOfRoom(map, 1), ...facesOfRoom(map, 2)])

    assert.equal(isPickOfSelection(map, new Set([1, 2]), faces), true)
  })

  void it('does not hold when the selection has a face the rooms do not', () => {
    const map = twoRoomMap()
    const faces = new Set([...facesOfRoom(map, 2), 10])

    assert.equal(isPickOfSelection(map, new Set([2]), faces), false)
  })

  void it('does not hold when a face of the room is not selected', () => {
    const map = twoRoomMap()

    // a face of the room is out of the selection: one face selected in a room is not the pick of the room
    assert.equal(isPickOfSelection(map, new Set([2]), new Set([0, 1])), false)
  })

  void it('does not hold for a pick of another room', () => {
    const map = twoRoomMap()
    const faces = new Set(facesOfRoom(map, 2))

    assert.equal(isPickOfSelection(map, new Set([1]), faces), false)
  })

  void it('does not hold when nothing is picked', () => {
    assert.equal(isPickOfSelection(mapOf(), new Set(), new Set()), false)
  })
})

void describe('pickRoom', () => {
  afterEach(() => {
    pickRoom(undefined)
    levelStore.map.value = undefined
  })

  void it('replaces the selection with the faces of the room', () => {
    levelStore.map.value = twoRoomMap()
    selectionStore.selectFaces([10], 'replace')

    pickRoom(2)

    assert.deepEqual(selectionStore.faces.value, new Set([0, 1, 2]))
    assert.deepEqual(selectedRooms.value, new Set([2]))
  })

  void it('adds the faces of the room to the selection', () => {
    levelStore.map.value = twoRoomMap()
    selectionStore.selectFaces([10], 'replace')

    pickRoom(2, 'add')

    assert.deepEqual(selectionStore.faces.value, new Set([10, 0, 1, 2]))
    assert.deepEqual(selectedRooms.value, new Set([2]))
  })

  void it('takes the faces of the room out of the selection', () => {
    levelStore.map.value = twoRoomMap()
    selectionStore.selectFaces([10, 0, 1, 2], 'replace')
    selectRooms(new Set([2]))

    pickRoom(2, 'remove')

    assert.deepEqual(selectionStore.faces.value, new Set([10]))
    assert.deepEqual(selectedRooms.value, new Set())
  })
})
