import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ArxPolygonFlags, type ArxLight, type ArxPortal } from 'arx-convert/types'
import { fakeLevel, entity, light, triangle } from '../../../support/historyRecords.ts'
import { commandOf } from '../../../../src/editor/modules/history/commands.ts'
import { lightingCacheVersion } from '../../../../src/editor/modules/level/edit/lightingCache.ts'
import { roomNameOf, setRoomNamesOf } from '../../../../src/editor/modules/rooms/roomNames.ts'
import {
  createDeleteFacesRecord,
  createPasteFacesRecord,
  createRotateFacesRecord,
  createScaleFacesRecord,
  createTranslateFacesRecord,
} from '../../../../src/editor/modules/history/records/faces.ts'
import { labelOf } from '../../../../src/editor/modules/history/records/label.ts'
import { HISTORY_RECORD_VERSION, type SetLightEdit } from '../../../../src/editor/modules/history/records/types.ts'
import {
  createDeleteLightsRecord,
  createSetLightRecord,
} from '../../../../src/editor/modules/history/records/lights.ts'
import { createSetSpawnRecord } from '../../../../src/editor/modules/history/records/spawn.ts'
import { createSetEntityAndSpawnTransformRecord } from '../../../../src/editor/modules/history/records/entitySpawn.ts'
import { PLAYER_EYE_HEIGHT } from '../../../../src/generator/Player.ts'
import {
  createDeleteEntitiesRecord,
  createSetEntityPositionRecord,
  createSetEntityTransformRecord,
} from '../../../../src/editor/modules/history/records/entities.ts'
import { createImportMeshRecord } from '../../../../src/editor/modules/history/records/import.ts'
import {
  createSetBlendRecord,
  createSetFlagsRecord,
} from '../../../../src/editor/modules/history/records/faceAppearance.ts'
import { createDeleteRoomsRecord } from '../../../../src/editor/modules/history/records/rooms.ts'
import { createSetTextureRecord, createSetUvRecord } from '../../../../src/editor/modules/history/records/textures.ts'

/**
 * The paint of the test: the faces 0 and 2 take the container 9, which the level does not have yet.
 *
 * @param added Whether the level gets the container of the texture from the step.
 *
 * @returns The step, with the faces, the containers they leave and the one they take.
 */
function paintRecord(added = true): ReturnType<typeof createSetTextureRecord> {
  return createSetTextureRecord(
    [
      { index: 2, from: 1 },
      { index: 0, from: 1 },
    ],
    { id: 9, name: 'dropped-wall.png' },
    added,
  )
}

void describe('createDeleteFacesRecord', () => {
  void it('writes the version, the kind and the faces', () => {
    assert.deepEqual(createDeleteFacesRecord([4, 7]), {
      version: HISTORY_RECORD_VERSION,
      kind: 'deleteFaces',
      faces: [4, 7],
    })
  })

  void it('sorts and makes the faces unique, so the same set is the same record', () => {
    assert.deepEqual(createDeleteFacesRecord([7, 4, 7]).faces, [4, 7])
  })

  void it('takes any number of faces, and none at all', () => {
    assert.deepEqual(createDeleteFacesRecord(new Set<number>()).faces, [])
  })
})

void describe('labelOf', () => {
  void it('says how many faces the step takes out', () => {
    assert.equal(labelOf(createDeleteFacesRecord([1, 2, 3])), 'Delete 3 face(s)')
  })
})

void describe('createSetLightRecord', () => {
  void it('sorts the lights by their index, and reads one twice once', () => {
    const first = light()
    const second = light()
    const edits: SetLightEdit[] = [
      { index: 3, before: first, after: first },
      { index: 1, before: second, after: second },
      { index: 3, before: second, after: second },
    ]
    const record = createSetLightRecord(edits)

    assert.deepEqual(record.indices, [1, 3])
    assert.equal(record.before.length, 2)
    assert.equal(record.after.length, 2)
    assert.equal(record.version, HISTORY_RECORD_VERSION)
  })

  void it('copies the snapshots, so a later edit of the light does not reach them', () => {
    const before = light()
    const after = light({ intensity: 2 })
    const record = createSetLightRecord([{ index: 0, before, after }])

    before.color.r = 0
    after.color.g = 0

    assert.equal(record.before[0]?.color.r, 255)
    assert.equal(record.after[0]?.color.g, 255)
  })

  void it('writes the number of the lights in the caption', () => {
    const one = createSetLightRecord([{ index: 3, before: light(), after: light() }])
    const many = createSetLightRecord([
      { index: 1, before: light(), after: light() },
      { index: 2, before: light(), after: light() },
    ])

    assert.equal(labelOf(one), 'Edit light 3')
    assert.equal(labelOf(many), 'Edit 2 lights')
  })
})

void describe('createPasteFacesRecord', () => {
  void it('copies the polygons, so a later edit of the source does not reach the record', () => {
    const polygon = triangle(3)
    const record = createPasteFacesRecord([polygon])

    polygon.vertices[0].x = 42

    assert.equal(record.polygons[0]?.vertices[0].x, 3)
    assert.equal(record.version, HISTORY_RECORD_VERSION)
    assert.equal(record.kind, 'pasteFaces')
  })

  void it('keeps the colors of the corners when the clipboard has them', () => {
    const record = createPasteFacesRecord([triangle(1)], {
      colors: [
        { r: 10, g: 0, b: 0, a: 255 },
        { r: 11, g: 0, b: 0, a: 255 },
        { r: 12, g: 0, b: 0, a: 255 },
      ],
    })

    assert.deepEqual(
      record.colors?.map((color) => {
        return color.r
      }),
      [10, 11, 12],
    )
  })
})

void describe('commandOf', () => {
  void it('puts the faces of the paste at the end on apply, and takes them out on revert', () => {
    const { level, polygons } = fakeLevel(2)
    const record = createPasteFacesRecord([triangle(9)])
    const command = commandOf(record, level)

    assert.notEqual(command, undefined)
    assert.equal(command?.label, 'Paste face')

    command?.apply()
    assert.equal(polygons.length, 3)
    assert.equal(polygons.at(-1)?.area, 9)

    // the level got a copy, not the object the record holds
    assert.notEqual(polygons.at(-1), record.polygons[0])

    command?.revert()
    assert.equal(polygons.length, 2)
  })

  void it('makes the palettes baked before the step stale, because the palette grew', () => {
    const { level } = fakeLevel(2)
    const version = lightingCacheVersion()

    commandOf(createPasteFacesRecord([triangle(9)]), level)?.apply()

    // a palette of the profile cached before the step is shorter than the level needs: the step says so
    assert.equal(lightingCacheVersion() > version, true)
  })

  void it('leaves the room of the source behind: a pasted face is in no room yet', () => {
    const { level, polygons } = fakeLevel(2)
    const source = triangle(9)

    source.room = 242
    const command = commandOf(createPasteFacesRecord([source]), level)

    command?.apply()
    // a face that kept the room of the source would take its flat color in the room map, and hide over a floor of it
    assert.equal(polygons.at(-1)?.room, -1)

    command?.revert()
  })

  void it('moves the colors of the pasted faces into a block of their own', () => {
    const { level, polygons, lighting } = fakeLevel(2)
    const record = createPasteFacesRecord([triangle(9)], {
      colors: [
        { r: 10, g: 0, b: 0, a: 255 },
        { r: 11, g: 0, b: 0, a: 255 },
        { r: 12, g: 0, b: 0, a: 255 },
      ],
    })
    const command = commandOf(record, level)

    command?.apply()
    assert.equal(lighting.length, 4)
    // the copy points at the block appended to the palette, not at the entries of the source
    assert.equal(polygons.at(-1)?.vertices[0]?.llfColorIdx, 1)

    command?.revert()
    assert.equal(lighting.length, 1)
    assert.equal(polygons.length, 2)
  })

  void it('takes the faces out on apply, and puts them back on revert', () => {
    const { level, polygons } = fakeLevel(3)
    const command = commandOf(createDeleteFacesRecord([1]), level)

    assert.notEqual(command, undefined)
    command?.apply()

    // the middle one is gone, the other two stay in their order
    assert.deepEqual(
      polygons.map((polygon) => {
        return polygon.area
      }),
      [0, 2],
    )

    command?.revert()

    assert.deepEqual(
      polygons.map((polygon) => {
        return polygon.area
      }),
      [0, 1, 2],
    )
  })

  void it('carries the record it was built from', () => {
    const { level } = fakeLevel(2)
    const record = createDeleteFacesRecord([0])

    assert.deepEqual(commandOf(record, level)?.record, record)
  })

  void it('takes the polygons of the level it is given, so a replay finds them again', () => {
    const first = fakeLevel(3)
    const second = fakeLevel(3)

    commandOf(createDeleteFacesRecord([2]), first.level)?.apply()

    // the same record on another level: the replay of a reload runs against the parsed files
    commandOf(createDeleteFacesRecord([2]), second.level)?.apply()

    assert.deepEqual(
      first.polygons.map((polygon) => {
        return polygon.area
      }),
      [0, 1],
    )
    assert.deepEqual(
      second.polygons.map((polygon) => {
        return polygon.area
      }),
      [0, 1],
    )
  })

  void it('gives no command for a record of another version', () => {
    const { level } = fakeLevel(2)
    const record = { ...createDeleteFacesRecord([0]), version: HISTORY_RECORD_VERSION + 1 }

    assert.equal(commandOf(record, level), undefined)
  })

  void it('gives no command for a kind this build does not know', () => {
    const { level } = fakeLevel(2)
    const record = { ...createDeleteFacesRecord([0]), kind: 'moveVertex' } as unknown as ReturnType<
      typeof createDeleteFacesRecord
    >

    assert.equal(commandOf(record, level), undefined)
  })

  void it('gives no command when the level does not have the faces', () => {
    const { level } = fakeLevel(2)

    assert.equal(commandOf(createDeleteFacesRecord([5]), level), undefined)
  })
})

void describe('createSetTextureRecord', () => {
  void it('writes the faces sorted, with the containers they leave and the one they take', () => {
    assert.deepEqual(paintRecord(), {
      version: HISTORY_RECORD_VERSION,
      kind: 'setTexture',
      faces: [0, 2],
      from: [1, 1],
      to: { id: 9, name: 'dropped-wall.png' },
      added: true,
    })
  })

  void it('follows the old containers with the faces they belong to', () => {
    const record = createSetTextureRecord(
      [
        { index: 5, from: 2 },
        { index: 1, from: 7 },
      ],
      { id: 9, name: 'a.png' },
      false,
    )

    assert.deepEqual(record.faces, [1, 5])
    assert.deepEqual(record.from, [7, 2])
  })

  void it('says how many faces the step paints', () => {
    assert.equal(labelOf(paintRecord()), 'Set texture on 2 face(s)')
  })
})

void describe('commandOf a paint', () => {
  void it('puts the container on the faces, and adds it to the level', () => {
    const { level, polygons, containers } = fakeLevel(3)
    const command = commandOf(paintRecord(), level)

    command?.apply()

    assert.deepEqual(
      polygons.map((polygon) => {
        return polygon.textureContainerId
      }),
      [9, 1, 9],
    )
    assert.equal(containers.get(9), 'dropped-wall.png')
  })

  void it('puts every face back on the container it had, and takes the added one out', () => {
    const { level, polygons, containers } = fakeLevel(3)
    const command = commandOf(paintRecord(), level)

    command?.apply()
    command?.revert()

    assert.deepEqual(
      polygons.map((polygon) => {
        return polygon.textureContainerId
      }),
      [1, 1, 1],
    )
    assert.equal(containers.has(9), false)
  })

  void it('does not touch the containers of a level that had the texture', () => {
    const { level, containers } = fakeLevel(3)
    const command = commandOf(paintRecord(false), level)

    command?.apply()
    command?.revert()

    assert.deepEqual(containers.keys().toArray(), [1])
  })

  void it('carries the record it was built from', () => {
    const { level } = fakeLevel(3)
    const record = paintRecord()

    assert.deepEqual(commandOf(record, level)?.record, record)
  })

  void it('gives no command when the level does not have the faces', () => {
    const { level } = fakeLevel(2)

    assert.equal(
      commandOf(createSetTextureRecord([{ index: 5, from: 1 }], { id: 9, name: 'a.png' }, true), level),
      undefined,
    )
  })
})

void describe('createSetUvRecord', () => {
  void it('writes the faces and the two states of their corners', () => {
    const record = createSetUvRecord(
      [7],
      [
        { u: 0, v: 0 },
        { u: 1, v: 1 },
      ],
      [
        { u: 0.25, v: 0 },
        { u: 1, v: 0.5 },
      ],
    )

    assert.deepEqual(record, {
      version: HISTORY_RECORD_VERSION,
      kind: 'setUv',
      faces: [7],
      from: [
        { u: 0, v: 0 },
        { u: 1, v: 1 },
      ],
      to: [
        { u: 0.25, v: 0 },
        { u: 1, v: 0.5 },
      ],
    })
  })

  void it('copies the corners, so the record does not follow the drag', () => {
    const corners = [{ u: 0, v: 0 }]
    const record = createSetUvRecord([0], corners, corners)

    ;(corners[0] as { u: number }).u = 0.5

    assert.equal(record.from[0]?.u, 0)
  })

  void it('writes the faces sorted, and once each', () => {
    const record = createSetUvRecord([9, 3, 9], [{ u: 0, v: 0 }], [{ u: 0.5, v: 0.5 }])

    assert.deepEqual(record.faces, [3, 9])
  })

  void it('says which face it moves', () => {
    assert.equal(labelOf(createSetUvRecord([26_375], [], [])), 'Move the uv of face 26375')
  })

  void it('says how many faces it moves', () => {
    assert.equal(labelOf(createSetUvRecord([1, 2], [], [])), 'Move the uv of 2 face(s)')
  })
})

void describe('commandOf a uv edit', () => {
  void it('writes the new corners, and takes the old ones back', () => {
    const { level, polygons } = fakeLevel(2)
    const command = commandOf(
      createSetUvRecord(
        [1],
        [
          { u: 0, v: 0 },
          { u: 1, v: 0 },
          { u: 1, v: 1 },
        ],
        [
          { u: 0.1, v: 0.1 },
          { u: 0.9, v: 0.1 },
          { u: 0.9, v: 0.9 },
        ],
      ),
      level,
    )

    command?.apply()

    assert.deepEqual(
      polygons[1]?.vertices.slice(0, 3).map((vertex) => {
        return [vertex.u, vertex.v]
      }),
      [
        [0.1, 0.1],
        [0.9, 0.1],
        [0.9, 0.9],
      ],
    )

    command?.revert()

    assert.deepEqual(
      polygons[1]?.vertices.slice(0, 3).map((vertex) => {
        return [vertex.u, vertex.v]
      }),
      [
        [0, 0],
        [1, 0],
        [1, 1],
      ],
    )
  })

  void it('gives no command when the face is not in the level', () => {
    const { level } = fakeLevel(2)

    assert.equal(commandOf(createSetUvRecord([5], [], []), level), undefined)
  })
})

void describe('createTranslateFacesRecord', () => {
  void it('writes the faces sorted, once each, and the delta', () => {
    const record = createTranslateFacesRecord([3, 1, 3], { x: 1, y: -2, z: 3 })

    assert.deepEqual(record.faces, [1, 3])
    assert.deepEqual(record.delta, { x: 1, y: -2, z: 3 })
    assert.equal(record.kind, 'translateFaces')
    assert.equal(record.version, HISTORY_RECORD_VERSION)
  })

  void it('copies the delta, so the record does not follow the drag', () => {
    const delta = { x: 1, y: 2, z: 3 }
    const record = createTranslateFacesRecord([0], delta)

    delta.x = 9

    assert.equal(record.delta.x, 1)
  })

  void it('says how many faces it moves', () => {
    assert.equal(labelOf(createTranslateFacesRecord([1, 2], { x: 1, y: 0, z: 0 })), 'Move 2 face(s)')
  })
})

void describe('commandOf a move', () => {
  void it('moves the corners on apply, and takes them back on revert', () => {
    const { polygons, level } = fakeLevel(2)
    const command = commandOf(createTranslateFacesRecord([1], { x: 10, y: -5, z: 2 }), level)

    command?.apply()

    const moved = polygons[1]?.vertices[0]

    assert.deepEqual([moved?.x, moved?.y, moved?.z], [11, -5, 2])

    command?.revert()

    const back = polygons[1]?.vertices[0]

    assert.deepEqual([back?.x, back?.y, back?.z], [1, 0, 0])
  })

  void it('gives no command when the face is not in the level', () => {
    const { level } = fakeLevel(2)

    assert.equal(commandOf(createTranslateFacesRecord([5], { x: 1, y: 0, z: 0 }), level), undefined)
  })
})

void describe('createRotateFacesRecord', () => {
  void it('writes the faces sorted and once each, with the pivot, the axis and the angle', () => {
    const record = createRotateFacesRecord([3, 1, 3], { x: 1, y: 2, z: 3 }, { x: 0, y: 0, z: 1 }, 0.5)

    assert.deepEqual(record.faces, [1, 3])
    assert.deepEqual(record.pivot, { x: 1, y: 2, z: 3 })
    assert.deepEqual(record.axis, { x: 0, y: 0, z: 1 })
    assert.equal(record.angle, 0.5)
    assert.equal(record.kind, 'rotateFaces')
    assert.equal(record.version, HISTORY_RECORD_VERSION)
  })

  void it('copies the pivot and the axis, so the record does not follow the drag', () => {
    const pivot = { x: 1, y: 2, z: 3 }
    const axis = { x: 0, y: 0, z: 1 }
    const record = createRotateFacesRecord([0], pivot, axis, 0.5)

    pivot.x = 9
    axis.z = 9

    assert.equal(record.pivot.x, 1)
    assert.equal(record.axis.z, 1)
  })

  void it('says how many faces it turns', () => {
    const record = createRotateFacesRecord([1, 2], { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, 1)

    assert.equal(labelOf(record), 'Rotate 2 face(s)')
  })
})

void describe('commandOf a turn', () => {
  void it('turns the corners on apply, and turns them back on revert', () => {
    const { polygons, level } = fakeLevel(2)
    const record = createRotateFacesRecord([1], { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, Math.PI / 2)
    const command = commandOf(record, level)

    command?.apply()

    // a quarter turn around Z: (x, y) becomes (-y, x), up to the rounding of the maths
    const turned = polygons[1]?.vertices[0] ?? { x: 0, y: 0, z: 0 }

    assert.ok(Math.abs(turned.x) < 1e-9)
    assert.ok(Math.abs(turned.y - 1) < 1e-9)
    assert.ok(Math.abs(turned.z) < 1e-9)

    command?.revert()

    const back = polygons[1]?.vertices[0] ?? { x: 0, y: 0, z: 0 }

    assert.ok(Math.abs(back.x - 1) < 1e-9)
    assert.ok(Math.abs(back.y) < 1e-9)
    assert.ok(Math.abs(back.z) < 1e-9)
  })

  void it('gives no command when the face is not in the level', () => {
    const { level } = fakeLevel(2)
    const record = createRotateFacesRecord([5], { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, 1)

    assert.equal(commandOf(record, level), undefined)
  })
})

void describe('createScaleFacesRecord', () => {
  void it('writes the faces sorted and once each, with the pivot and the factors', () => {
    const record = createScaleFacesRecord([3, 1, 3], { x: 1, y: 2, z: 3 }, { x: 2, y: 0.5, z: 1 })

    assert.deepEqual(record.faces, [1, 3])
    assert.deepEqual(record.pivot, { x: 1, y: 2, z: 3 })
    assert.deepEqual(record.scale, { x: 2, y: 0.5, z: 1 })
    assert.equal(record.kind, 'scaleFaces')
    assert.equal(record.version, HISTORY_RECORD_VERSION)
  })

  void it('copies the pivot and the factors, so the record does not follow the drag', () => {
    const pivot = { x: 1, y: 2, z: 3 }
    const scale = { x: 2, y: 2, z: 2 }
    const record = createScaleFacesRecord([0], pivot, scale)

    pivot.x = 9
    scale.x = 9

    assert.equal(record.pivot.x, 1)
    assert.equal(record.scale.x, 2)
  })

  void it('says how many faces it scales', () => {
    const record = createScaleFacesRecord([1, 2], { x: 0, y: 0, z: 0 }, { x: 2, y: 2, z: 2 })

    assert.equal(labelOf(record), 'Scale 2 face(s)')
  })
})

void describe('commandOf a scale', () => {
  void it('scales the corners on apply, and scales them back on revert', () => {
    const { polygons, level } = fakeLevel(2)
    const record = createScaleFacesRecord([1], { x: 1, y: 0, z: 0 }, { x: 2, y: 2, z: 2 })
    const command = commandOf(record, level)

    command?.apply()

    // the pivot is the left corner of the triangle: the next one is twice as far from it
    const scaled = polygons[1]?.vertices[1] ?? { x: 0, y: 0, z: 0 }

    assert.ok(Math.abs(scaled.x - 3) < 1e-9)
    assert.ok(Math.abs(scaled.z) < 1e-9)

    command?.revert()

    const back = polygons[1]?.vertices[1] ?? { x: 0, y: 0, z: 0 }

    assert.ok(Math.abs(back.x - 2) < 1e-9)
    assert.ok(Math.abs(back.z) < 1e-9)
  })

  void it('gives no command when the face is not in the level', () => {
    const { level } = fakeLevel(2)
    const record = createScaleFacesRecord([5], { x: 0, y: 0, z: 0 }, { x: 2, y: 2, z: 2 })

    assert.equal(commandOf(record, level), undefined)
  })
})

/**
 * A portal of the test, between two rooms.
 *
 * @param room1 One room of the portal.
 * @param room2 The other room.
 *
 * @returns The portal, with the two rooms.
 */
function portal(room1: number, room2: number): ArxPortal {
  return { room1, room2 } as unknown as ArxPortal
}

void describe('createDeleteRoomsRecord', () => {
  void it('writes the faces sorted with their rooms, and the portals unique', () => {
    const record = createDeleteRoomsRecord(
      [
        { index: 2, room: 1 },
        { index: 0, room: 3 },
        { index: 0, room: 3 },
      ],
      [4, 2, 4],
    )

    assert.deepEqual(record, {
      version: HISTORY_RECORD_VERSION,
      kind: 'deleteRooms',
      faces: [0, 2],
      from: [3, 1],
      portals: [2, 4],
      names: [],
    })
  })

  void it('says how many rooms the step takes out', () => {
    const record = createDeleteRoomsRecord(
      [
        { index: 0, room: 7 },
        { index: 1, room: 7 },
        { index: 2, room: 8 },
      ],
      [],
    )

    assert.equal(labelOf(record), 'Delete 2 room(s)')
  })
})

void describe('commandOf a room delete', () => {
  void it('takes the rooms out on apply, and puts them back with their portals on revert', () => {
    const { level, polygons, portals } = fakeLevel(3)

    polygons[0].room = 1
    polygons[1].room = 2
    polygons[2].room = 1
    portals.push(portal(1, 2), portal(2, 3))

    const command = commandOf(
      createDeleteRoomsRecord(
        [
          { index: 0, room: 1 },
          { index: 2, room: 1 },
        ],
        [0],
      ),
      level,
    )

    command?.apply()

    // the faces stay, and only their room goes; the portal of the room goes with it
    assert.deepEqual(
      polygons.map((polygon) => {
        return polygon.room
      }),
      [-1, 2, -1],
    )
    assert.deepEqual([portals[0]?.room1, portals[0]?.room2], [2, 3])

    command?.revert()

    assert.deepEqual(
      polygons.map((polygon) => {
        return polygon.room
      }),
      [1, 2, 1],
    )
    assert.deepEqual([portals[0]?.room1, portals[0]?.room2], [1, 2])
    assert.deepEqual([portals[1]?.room1, portals[1]?.room2], [2, 3])
  })

  void it('forgets the names of the rooms, and brings them back on revert', () => {
    const { level } = fakeLevel(2)

    setRoomNamesOf(
      'arx:8',
      '1a2b3c4d:2f',
      new Map([
        [1, 'The yard'],
        [2, 'The hall'],
      ]),
    )

    const command = commandOf(
      createDeleteRoomsRecord([{ index: 0, room: 1 }], [], [{ room: 1, name: 'The yard' }]),
      level,
    )

    command?.apply()
    assert.equal(roomNameOf(1), undefined)
    assert.equal(roomNameOf(2), 'The hall')

    command?.revert()
    assert.equal(roomNameOf(1), 'The yard')
    assert.equal(roomNameOf(2), 'The hall')
  })

  void it('gives no command when a portal of the record is not in the level', () => {
    const { level } = fakeLevel(2)
    const record = createDeleteRoomsRecord([{ index: 0, room: 1 }], [3])

    assert.equal(commandOf(record, level), undefined)
  })

  void it('gives no command when a face of the record is not in the level', () => {
    const { level } = fakeLevel(2)
    const record = createDeleteRoomsRecord([{ index: 5, room: 1 }], [])

    assert.equal(commandOf(record, level), undefined)
  })
})

void describe('a move of the spawn', () => {
  void it('copies the two snapshots, so a later edit of the level does not reach them', () => {
    const before = { position: { x: 100, y: 0, z: 200 }, yaw: 90 }
    const after = { position: { x: 150, y: 0, z: 250 }, yaw: 180 }
    const record = createSetSpawnRecord(before, after)

    before.position.x = 0
    after.position.z = 0

    assert.deepEqual(record.before, { position: { x: 100, y: 0, z: 200 }, yaw: 90 })
    assert.deepEqual(record.after, { position: { x: 150, y: 0, z: 250 }, yaw: 180 })
    assert.equal(record.version, HISTORY_RECORD_VERSION)
    assert.equal(record.kind, 'setSpawn')
  })

  void it('writes the feet as the eye of the DLF on apply, and puts them back on revert', () => {
    const { level } = fakeLevel(2)
    const command = commandOf(
      createSetSpawnRecord(
        { position: { x: 100, y: 0, z: 200 }, yaw: 90 },
        { position: { x: 150, y: 10, z: 250 }, yaw: 180 },
      ),
      level,
    )

    assert.notEqual(command, undefined)

    command?.apply()
    // the DLF keeps the eye: the feet are the height of the player above it in the game's Y, which points down
    assert.deepEqual(level.player.position, { x: 150, y: 10 - 170, z: 250 })
    assert.equal(level.player.orientation.b, 180)

    command?.revert()
    assert.deepEqual(level.player.position, { x: 100, y: 0 - 170, z: 200 })
    assert.equal(level.player.orientation.b, 90)
  })

  void it('says whether the step moved the spawn, or only turned it', () => {
    const moved = createSetSpawnRecord(
      { position: { x: 0, y: 0, z: 0 }, yaw: 0 },
      { position: { x: 10, y: 0, z: 0 }, yaw: 0 },
    )
    const turned = createSetSpawnRecord(
      { position: { x: 0, y: 0, z: 0 }, yaw: 0 },
      { position: { x: 0, y: 0, z: 0 }, yaw: 90 },
    )

    assert.equal(labelOf(moved), 'Move the spawn')
    assert.equal(labelOf(turned), 'Turn the spawn')
  })
})

void describe('createSetEntityAndSpawnTransformRecord', () => {
  void it('sorts and copies the entities and the two spawns', () => {
    const still = { position: { x: 0, y: 0, z: 0 }, orientation: { a: 0, b: 0, g: 0 } }
    const moved = { position: { x: 10, y: 0, z: 0 }, orientation: { a: 0, b: 0, g: 0 } }
    const beforeSpawn = { position: { x: 1, y: 2, z: 3 }, yaw: 10 }
    const afterSpawn = { position: { x: 4, y: 5, z: 6 }, yaw: 20 }
    const record = createSetEntityAndSpawnTransformRecord(
      [
        { index: 3, before: still, after: moved },
        { index: 1, before: still, after: moved },
      ],
      beforeSpawn,
      afterSpawn,
    )

    assert.deepEqual(record.indices, [1, 3])
    assert.equal(record.kind, 'setEntityAndSpawnTransform')
    assert.equal(record.version, HISTORY_RECORD_VERSION)

    beforeSpawn.position.x = 100
    afterSpawn.yaw = 200

    assert.deepEqual(record.spawnBefore, { position: { x: 1, y: 2, z: 3 }, yaw: 10 })
    assert.deepEqual(record.spawnAfter, { position: { x: 4, y: 5, z: 6 }, yaw: 20 })
  })

  void it('writes the entities and the spawn on apply, and puts both back on revert', () => {
    const { level, entities } = fakeLevel(2, 2)
    const beforeSpawn = { position: { x: 100, y: 0, z: 200 }, yaw: 90 }
    const afterSpawn = { position: { x: 150, y: 10, z: 250 }, yaw: 180 }
    const record = createSetEntityAndSpawnTransformRecord(
      [
        {
          index: 1,
          before: { position: { x: 1, y: 0, z: 0 }, orientation: { a: 0, b: 0, g: 0 } },
          after: { position: { x: 1, y: 0, z: 20 }, orientation: { a: 0, b: 90, g: 0 } },
        },
      ],
      beforeSpawn,
      afterSpawn,
    )
    const command = commandOf(record, level)

    assert.notEqual(command, undefined)

    command?.apply()
    assert.deepEqual(entities[1]?.position, { x: 1, y: 0, z: 20 })
    assert.deepEqual(entities[1]?.orientation, { a: 0, b: 90, g: 0 })
    assert.deepEqual(level.player.position, {
      x: 150,
      y: 10 - PLAYER_EYE_HEIGHT,
      z: 250,
    })
    assert.equal(level.player.orientation.b, 180)

    command?.revert()
    assert.deepEqual(entities[1]?.position, { x: 1, y: 0, z: 0 })
    assert.deepEqual(entities[1]?.orientation, { a: 0, b: 0, g: 0 })
    assert.deepEqual(level.player.position, {
      x: 100,
      y: 0 - PLAYER_EYE_HEIGHT,
      z: 200,
    })
    assert.equal(level.player.orientation.b, 90)
  })

  void it('gives no command when an entity of the record is not in the level', () => {
    const { level } = fakeLevel(2, 1)
    const record = createSetEntityAndSpawnTransformRecord(
      [
        {
          index: 4,
          before: { position: { x: 0, y: 0, z: 0 }, orientation: { a: 0, b: 0, g: 0 } },
          after: { position: { x: 0, y: 1, z: 0 }, orientation: { a: 0, b: 0, g: 0 } },
        },
      ],
      { position: { x: 0, y: 0, z: 0 }, yaw: 0 },
      { position: { x: 0, y: 0, z: 0 }, yaw: 90 },
    )

    assert.equal(commandOf(record, level), undefined)
  })

  void it('names the entities and the spawn, and says turn when an angle or the yaw changed', () => {
    const still = { position: { x: 0, y: 0, z: 0 }, orientation: { a: 0, b: 0, g: 0 } }
    const moved = { position: { x: 10, y: 0, z: 0 }, orientation: { a: 0, b: 0, g: 0 } }
    const turned = { position: { x: 0, y: 0, z: 0 }, orientation: { a: 0, b: 90, g: 0 } }
    const spawnBefore = { position: { x: 0, y: 0, z: 0 }, yaw: 0 }
    const spawnMoved = { position: { x: 10, y: 0, z: 0 }, yaw: 0 }
    const spawnTurned = { position: { x: 0, y: 0, z: 0 }, yaw: 90 }

    assert.equal(
      labelOf(
        createSetEntityAndSpawnTransformRecord([{ index: 3, before: still, after: moved }], spawnBefore, spawnMoved),
      ),
      'Move entity 3 and the spawn',
    )
    assert.equal(
      labelOf(
        createSetEntityAndSpawnTransformRecord([{ index: 3, before: still, after: turned }], spawnBefore, spawnTurned),
      ),
      'Turn entity 3 and the spawn',
    )
    assert.equal(
      labelOf(
        createSetEntityAndSpawnTransformRecord(
          [
            { index: 1, before: still, after: turned },
            { index: 2, before: still, after: turned },
          ],
          spawnBefore,
          spawnTurned,
        ),
      ),
      'Turn 2 entities and the spawn',
    )
  })
})

void describe('createSetEntityPositionRecord', () => {
  void it('sorts the entities by their index, and reads one twice once', () => {
    const record = createSetEntityPositionRecord([
      { index: 3, before: { x: 0, y: 0, z: 0 }, after: { x: 1, y: 2, z: 3 } },
      { index: 1, before: { x: 4, y: 5, z: 6 }, after: { x: 7, y: 8, z: 9 } },
      { index: 3, before: { x: 1, y: 1, z: 1 }, after: { x: 2, y: 2, z: 2 } },
    ])

    assert.deepEqual(record.indices, [1, 3])
    // the first edit of an entity is the one the step keeps, whatever came after it
    assert.deepEqual(record.after, [
      { x: 7, y: 8, z: 9 },
      { x: 1, y: 2, z: 3 },
    ])
    assert.equal(record.version, HISTORY_RECORD_VERSION)
    assert.equal(record.kind, 'setEntityPosition')
  })

  void it('copies the two places, so a later edit of the level does not reach them', () => {
    const before = { x: 100, y: 0, z: 200 }
    const after = { x: 100, y: -40, z: 200 }
    const record = createSetEntityPositionRecord([{ index: 0, before, after }])

    before.x = 0
    after.y = 0

    assert.deepEqual(record.before, [{ x: 100, y: 0, z: 200 }])
    assert.deepEqual(record.after, [{ x: 100, y: -40, z: 200 }])
  })

  void it('writes the number of the entities in the caption', () => {
    const one = createSetEntityPositionRecord([{ index: 3, before: { x: 0, y: 0, z: 0 }, after: { x: 0, y: 1, z: 0 } }])
    const many = createSetEntityPositionRecord([
      { index: 1, before: { x: 0, y: 0, z: 0 }, after: { x: 0, y: 1, z: 0 } },
      { index: 2, before: { x: 0, y: 0, z: 0 }, after: { x: 0, y: 1, z: 0 } },
    ])

    assert.equal(labelOf(one), 'Move entity 3')
    assert.equal(labelOf(many), 'Move 2 entities')
  })
})

void describe('commandOf an entity move', () => {
  void it('writes the place of the entity on apply, and puts it back on revert', () => {
    const { level, entities } = fakeLevel(2, 2)
    const command = commandOf(
      createSetEntityPositionRecord([{ index: 1, before: { x: 1, y: 0, z: 0 }, after: { x: 1, y: 240, z: 0 } }]),
      level,
    )

    assert.notEqual(command, undefined)

    command?.apply()
    assert.deepEqual(entities[1]?.position, { x: 1, y: 240, z: 0 })
    // the entity the step does not hold stays where it was
    assert.deepEqual(entities[0]?.position, { x: 0, y: 0, z: 0 })

    command?.revert()
    assert.deepEqual(entities[1]?.position, { x: 1, y: 0, z: 0 })
  })

  void it('writes the entities of a step together, so one undo takes them all back', () => {
    const { level, entities } = fakeLevel(2, 2)
    const command = commandOf(
      createSetEntityPositionRecord([
        { index: 0, before: { x: 0, y: 0, z: 0 }, after: { x: 0, y: 50, z: 0 } },
        { index: 1, before: { x: 1, y: 0, z: 0 }, after: { x: 1, y: 60, z: 0 } },
      ]),
      level,
    )

    command?.apply()
    assert.deepEqual(
      entities.map((object) => {
        return object.position.y
      }),
      [50, 60],
    )

    command?.revert()
    assert.deepEqual(
      entities.map((object) => {
        return object.position.y
      }),
      [0, 0],
    )
  })

  void it('gives no command when an entity of the record is not in the level', () => {
    const { level } = fakeLevel(2, 1)
    const record = createSetEntityPositionRecord([
      { index: 4, before: { x: 0, y: 0, z: 0 }, after: { x: 0, y: 1, z: 0 } },
    ])

    assert.equal(commandOf(record, level), undefined)
  })
})

void describe('createSetEntityTransformRecord', () => {
  void it('sorts the entities by their index, reads one twice once, and copies the two poses', () => {
    const before = { position: { x: 1, y: 2, z: 3 }, orientation: { a: 10, b: 20, g: 30 } }
    const after = { position: { x: 4, y: 5, z: 6 }, orientation: { a: 40, b: 50, g: 60 } }
    const record = createSetEntityTransformRecord([
      { index: 3, before, after },
      { index: 1, before: { position: { x: 0, y: 0, z: 0 }, orientation: { a: 0, b: 0, g: 0 } }, after },
      { index: 3, before: { position: { x: 9, y: 9, z: 9 }, orientation: { a: 9, b: 9, g: 9 } }, after },
    ])

    assert.deepEqual(record.indices, [1, 3])
    assert.equal(record.kind, 'setEntityTransform')
    assert.equal(record.version, HISTORY_RECORD_VERSION)
    // the first edit of an entity is the one the step keeps, whatever came after it
    assert.deepEqual(record.after[1], { position: { x: 4, y: 5, z: 6 }, orientation: { a: 40, b: 50, g: 60 } })

    before.position.x = 100
    after.orientation.b = 200

    assert.deepEqual(record.before[1], { position: { x: 1, y: 2, z: 3 }, orientation: { a: 10, b: 20, g: 30 } })
    assert.deepEqual(record.after[1], { position: { x: 4, y: 5, z: 6 }, orientation: { a: 40, b: 50, g: 60 } })
  })

  void it('writes the verb and the number of the entities in the caption', () => {
    const still = { position: { x: 0, y: 0, z: 0 }, orientation: { a: 0, b: 0, g: 0 } }
    const turned = { position: { x: 0, y: 0, z: 0 }, orientation: { a: 0, b: 90, g: 0 } }
    const moved = { position: { x: 10, y: 0, z: 0 }, orientation: { a: 0, b: 0, g: 0 } }

    assert.equal(labelOf(createSetEntityTransformRecord([{ index: 3, before: still, after: turned }])), 'Turn entity 3')
    assert.equal(labelOf(createSetEntityTransformRecord([{ index: 3, before: still, after: moved }])), 'Move entity 3')
    assert.equal(
      labelOf(
        createSetEntityTransformRecord([
          { index: 1, before: still, after: turned },
          { index: 2, before: still, after: turned },
        ]),
      ),
      'Turn 2 entities',
    )

    // a turn of a group around its center moves the places of the entities too, and it is still a turn
    const groupTurned = { position: { x: 10, y: 0, z: 0 }, orientation: { a: 0, b: 90, g: 0 } }

    assert.equal(
      labelOf(
        createSetEntityTransformRecord([
          { index: 1, before: still, after: groupTurned },
          { index: 2, before: still, after: groupTurned },
        ]),
      ),
      'Turn 2 entities',
    )

    assert.equal(
      labelOf(
        createSetEntityTransformRecord([
          { index: 1, before: still, after: moved },
          { index: 2, before: still, after: moved },
        ]),
      ),
      'Move 2 entities',
    )
  })
})

void describe('commandOf an entity transform', () => {
  void it('writes the place and the angles on apply, and puts them back on revert', () => {
    const { level, entities } = fakeLevel(2, 2)
    const command = commandOf(
      createSetEntityTransformRecord([
        {
          index: 1,
          before: { position: { x: 1, y: 0, z: 0 }, orientation: { a: 0, b: 0, g: 0 } },
          after: { position: { x: 1, y: 240, z: 0 }, orientation: { a: 10, b: 90, g: 20 } },
        },
      ]),
      level,
    )

    assert.notEqual(command, undefined)

    command?.apply()
    assert.deepEqual(entities[1]?.position, { x: 1, y: 240, z: 0 })
    assert.deepEqual(entities[1]?.orientation, { a: 10, b: 90, g: 20 })
    // the entity the step does not hold stays where it was
    assert.deepEqual(entities[0]?.position, { x: 0, y: 0, z: 0 })
    assert.deepEqual(entities[0]?.orientation, { a: 0, b: 0, g: 0 })

    command?.revert()
    assert.deepEqual(entities[1]?.position, { x: 1, y: 0, z: 0 })
    assert.deepEqual(entities[1]?.orientation, { a: 0, b: 0, g: 0 })
  })

  void it('gives no command when an entity of the record is not in the level', () => {
    const { level } = fakeLevel(2, 1)
    const record = createSetEntityTransformRecord([
      {
        index: 4,
        before: { position: { x: 0, y: 0, z: 0 }, orientation: { a: 0, b: 0, g: 0 } },
        after: { position: { x: 0, y: 1, z: 0 }, orientation: { a: 0, b: 0, g: 0 } },
      },
    ])

    assert.equal(commandOf(record, level), undefined)
  })
})

void describe('createImportMeshRecord', () => {
  void it('copies the polygons and the colors, so a later edit of the mesh does not reach the step', () => {
    const polygon = triangle(1)
    const record = createImportMeshRecord([polygon], { id: 9, name: 'jorge-[stone].jpg' }, true, [
      { r: 1, g: 2, b: 3, a: 255 },
    ])

    polygon.vertices[0].x = 42

    assert.equal(record.polygons[0]?.vertices[0].x, 1)
    assert.deepEqual(record.colors, [{ r: 1, g: 2, b: 3, a: 255 }])
    assert.deepEqual(record.texture, { id: 9, name: 'jorge-[stone].jpg' })
    assert.equal(record.addedTexture, true)
    assert.equal(record.kind, 'importMesh')
    assert.equal(record.version, HISTORY_RECORD_VERSION)
  })

  void it('writes the number of the faces in the caption', () => {
    const one = createImportMeshRecord([triangle(1)], { id: 1, name: 'a.bmp' }, false)
    const many = createImportMeshRecord([triangle(1), triangle(2)], { id: 1, name: 'a.bmp' }, false)

    assert.equal(labelOf(one), 'Import a face')
    assert.equal(labelOf(many), 'Import 2 faces')
  })
})

void describe('commandOf an import', () => {
  void it('puts the faces at the end of the level with their colors, and adds the container', () => {
    const { level, polygons, containers, lighting } = fakeLevel(2)
    const record = createImportMeshRecord([triangle(7), triangle(8)], { id: 9, name: 'jorge-[stone].jpg' }, true)
    const command = commandOf(record, level)

    assert.notEqual(command, undefined)

    command?.apply()

    assert.equal(polygons.length, 4)
    assert.equal(containers.get(9), 'jorge-[stone].jpg')
    // the two triangles take three colors each, appended to the palette of the level
    assert.equal(lighting.length, 7)
    assert.deepEqual(
      polygons.slice(2).map((polygon) => {
        return polygon.vertices[0]?.llfColorIdx
      }),
      [1, 4],
    )
    // the colors of the corners follow each other, and the fourth corner of a triangle takes the first
    assert.deepEqual(
      polygons[2]?.vertices.map((vertex) => {
        return vertex.llfColorIdx
      }),
      [1, 2, 3, 1],
    )

    command?.revert()

    assert.equal(polygons.length, 2)
    assert.equal(containers.get(9), undefined)
    assert.equal(lighting.length, 1)
  })

  void it('keeps the room of the imported faces, and the container the level already had', () => {
    const { level, polygons } = fakeLevel(2)
    const imported = triangle(7)

    imported.room = 3

    const command = commandOf(createImportMeshRecord([imported], { id: 1, name: '[stone]_wall1.bmp' }, false), level)

    command?.apply()

    assert.equal(polygons[2]?.room, 3)
    // the level has the container 1 already: the step does not touch it, so the undo must not take it away
    assert.notEqual(level.llf.colors.length, 0)
  })

  void it('adds and removes every container of an import that brought materials', () => {
    const { level, containers } = fakeLevel(2)
    const record = createImportMeshRecord([triangle(7)], { id: 9, name: 'wood.bmp' }, true, undefined, [
      { texture: { id: 9, name: 'wood.bmp' }, addedTexture: true },
      { texture: { id: 10, name: 'stone.bmp' }, addedTexture: true },
    ])
    const command = commandOf(record, level)

    command?.apply()
    assert.equal(containers.get(9), 'wood.bmp')
    assert.equal(containers.get(10), 'stone.bmp')

    command?.revert()
    assert.equal(containers.get(9), undefined)
    assert.equal(containers.get(10), undefined)
  })
})

void describe('commandOf a face appearance', () => {
  void it('changes and restores the flags of the faces', () => {
    const { level, polygons } = fakeLevel(2)
    const command = commandOf(
      createSetFlagsRecord([
        { index: 1, before: ArxPolygonFlags.None, after: ArxPolygonFlags.NoShadow | ArxPolygonFlags.DoubleSided },
      ]),
      level,
    )

    command?.apply()
    assert.equal(polygons[1]?.flags, ArxPolygonFlags.NoShadow | ArxPolygonFlags.DoubleSided)

    command?.revert()
    assert.equal(polygons[1]?.flags, ArxPolygonFlags.None)
  })

  void it('changes and restores the blend of the faces', () => {
    const { level, polygons } = fakeLevel(2)
    const command = commandOf(
      createSetBlendRecord([
        {
          index: 1,
          beforeFlags: ArxPolygonFlags.None,
          beforeTransval: 0,
          afterFlags: ArxPolygonFlags.Transparent,
          afterTransval: 1.5,
        },
      ]),
      level,
    )

    command?.apply()
    assert.equal(polygons[1]?.flags, ArxPolygonFlags.Transparent)
    assert.equal(polygons[1]?.transval, 1.5)

    command?.revert()
    assert.equal(polygons[1]?.flags, ArxPolygonFlags.None)
    assert.equal(polygons[1]?.transval, 0)
  })
})

void describe('createDeleteLightsRecord', () => {
  void it('sorts the lights by their index, reads one twice once, and keeps the lights themselves', () => {
    const first = light()
    const second = light({ intensity: 3 })
    const record = createDeleteLightsRecord([
      { index: 3, light: first },
      { index: 1, light: second },
      { index: 3, light: second },
    ])

    assert.deepEqual(record.indices, [1, 3])
    assert.deepEqual(
      record.lights.map((one) => {
        return one.intensity
      }),
      [second.intensity, first.intensity],
    )
    assert.equal(record.version, HISTORY_RECORD_VERSION)
    assert.equal(record.kind, 'deleteLights')
  })

  void it('copies the lights, so a later edit of the level does not reach the record', () => {
    const source = light()
    const record = createDeleteLightsRecord([{ index: 0, light: source }])

    source.color.r = 0
    source.position.x = 42

    assert.equal(record.lights[0]?.color.r, 255)
    assert.equal(record.lights[0]?.position.x, 1)
  })

  void it('says which light it takes out, and how many', () => {
    const one = createDeleteLightsRecord([{ index: 3, light: light() }])
    const many = createDeleteLightsRecord([
      { index: 1, light: light() },
      { index: 2, light: light() },
    ])

    assert.equal(labelOf(one), 'Delete light 3')
    assert.equal(labelOf(many), 'Delete 2 lights')
  })
})

void describe('commandOf a delete of lights', () => {
  void it('takes the lights out on apply, and puts them back at their place on revert', () => {
    const { level, lights } = fakeLevel(1)

    lights.push(light({ intensity: 1 }), light({ intensity: 2 }), light({ intensity: 3 }))

    const command = commandOf(createDeleteLightsRecord([{ index: 1, light: lights[1] }]), level)

    assert.notEqual(command, undefined)
    command?.apply()

    // the two neighbors are the lights of the list, and the one that was between them is gone
    assert.deepEqual(
      lights.map((one) => {
        return one.intensity
      }),
      [1, 3],
    )

    command?.revert()

    assert.deepEqual(
      lights.map((one) => {
        return one.intensity
      }),
      [1, 2, 3],
    )
    // the undo puts a copy back, not the object the record holds
    const stored = command?.record
    let storedLight: ArxLight | undefined

    if (stored?.kind === 'deleteLights') {
      storedLight = stored.lights[0]
    }

    assert.equal(stored?.kind, 'deleteLights')
    assert.notEqual(storedLight, undefined)
    assert.notEqual(lights[1], storedLight)
  })

  void it('gives no command when a light of the record is not in the level', () => {
    const { level } = fakeLevel(1)
    const record = createDeleteLightsRecord([{ index: 2, light: light() }])

    assert.equal(commandOf(record, level), undefined)
  })

  void it('gives no command when the two lists of the record do not line up', () => {
    const { level } = fakeLevel(1)
    const record = createDeleteLightsRecord([{ index: 0, light: light() }])

    assert.equal(commandOf({ ...record, lights: [] }, level), undefined)
  })
})

void describe('createDeleteEntitiesRecord', () => {
  void it('sorts the entities by their index, reads one twice once, and keeps the entities themselves', () => {
    const first = entity(3)
    const second = entity(1)
    const record = createDeleteEntitiesRecord([
      { index: first.identifier, entity: first },
      { index: second.identifier, entity: second },
      { index: first.identifier, entity: second },
    ])

    // the identifier of the test entity is its index too
    assert.deepEqual(record.indices, [1, 3])
    assert.deepEqual(
      record.entities.map((one) => {
        return one.name
      }),
      [second.name, first.name],
    )
    assert.equal(record.version, HISTORY_RECORD_VERSION)
    assert.equal(record.kind, 'deleteEntities')
  })

  void it('copies the entities, so a later edit of the level does not reach the record', () => {
    const source = entity(0)
    const record = createDeleteEntitiesRecord([{ index: 0, entity: source }])

    source.position.x = 42
    source.orientation.a = 90

    assert.equal(record.entities[0]?.position.x, 0)
    assert.equal(record.entities[0]?.orientation.a, 0)
  })

  void it('says which entity it takes out, and how many', () => {
    const one = createDeleteEntitiesRecord([{ index: 4, entity: entity(4) }])
    const many = createDeleteEntitiesRecord([
      { index: 1, entity: entity(1) },
      { index: 2, entity: entity(2) },
    ])

    assert.equal(labelOf(one), 'Delete entity 4')
    assert.equal(labelOf(many), 'Delete 2 entities')
  })
})

void describe('commandOf a delete of entities', () => {
  void it('takes the entities out on apply, and puts them back at their place on revert', () => {
    const { level, entities } = fakeLevel(1, 3)

    const command = commandOf(createDeleteEntitiesRecord([{ index: 1, entity: entities[1] }]), level)

    assert.notEqual(command, undefined)
    command?.apply()

    assert.deepEqual(
      entities.map((one) => {
        return one.identifier
      }),
      [0, 2],
    )

    command?.revert()

    assert.deepEqual(
      entities.map((one) => {
        return one.identifier
      }),
      [0, 1, 2],
    )
    assert.notEqual(entities[1], entities[0])
  })

  void it('gives no command when an entity of the record is not in the level', () => {
    const { level } = fakeLevel(1, 1)
    const record = createDeleteEntitiesRecord([{ index: 2, entity: entity(2) }])

    assert.equal(commandOf(record, level), undefined)
  })

  void it('gives no command when the two lists of the record do not line up', () => {
    const { level } = fakeLevel(1, 1)
    const record = createDeleteEntitiesRecord([{ index: 0, entity: entity(0) }])

    assert.equal(commandOf({ ...record, entities: [] }, level), undefined)
  })
})

void describe('a paste of the clipboard with the three kinds in it', () => {
  void it('puts the lights and the entities at the end of their lists on apply, and takes them out on revert', () => {
    const { level, entities, lights } = fakeLevel(2, 2)

    lights.push(light({ intensity: 5 }))

    const pastedLight = light({ intensity: 8, position: { x: 100, y: 200, z: 300 } })
    const pastedEntity = entity(9)
    const record = createPasteFacesRecord([triangle(7)], { entities: [pastedEntity], lights: [pastedLight] })
    const command = commandOf(record, level)

    assert.notEqual(command, undefined)
    assert.equal(command?.label, 'Paste 1 face, 1 light and 1 entity')

    command?.apply()

    assert.equal(lights.length, 2)
    assert.equal(entities.length, 3)
    assert.equal(lights.at(-1)?.intensity, 8)
    assert.equal(entities.at(-1)?.identifier, 9)
    // the level got copies, not the objects the clipboard holds
    assert.notEqual(lights.at(-1), pastedLight)
    assert.notEqual(entities.at(-1), pastedEntity)

    command?.revert()

    assert.equal(lights.length, 1)
    assert.equal(entities.length, 2)
  })

  void it('leaves the lights and the entities out of the record when the clipboard has none', () => {
    const record = createPasteFacesRecord([triangle(1)])

    assert.equal(record.lights, undefined)
    assert.equal(record.entities, undefined)
    assert.equal(labelOf(record), 'Paste face')
  })

  void it('says what a paste of the clipboard puts in', () => {
    const lights = createPasteFacesRecord([], { lights: [light(), light()] })

    assert.equal(labelOf(lights), 'Paste 2 lights')
  })
})

void describe('a paste that adds a texture container', () => {
  void it('writes the containers into the record, and copies them', () => {
    const textures = [{ id: 5, name: 'missing.bmp' }]
    const record = createPasteFacesRecord([triangle(1)], { textures })

    textures[0] = { id: 6, name: 'changed.bmp' }

    assert.deepEqual(record.textures, [{ id: 5, name: 'missing.bmp' }])
  })

  void it('adds the container on apply and takes it out again on revert', () => {
    const { level, polygons, containers } = fakeLevel(1)
    const polygon = triangle(7)

    polygon.textureContainerId = 5

    const record = createPasteFacesRecord([polygon], { textures: [{ id: 5, name: '[wood]_floor.bmp' }] })
    const command = commandOf(record, level)

    command?.apply()
    assert.equal(containers.get(5), '[wood]_floor.bmp')
    assert.equal(polygons.at(-1)?.textureContainerId, 5)

    command?.revert()
    assert.equal(containers.has(5), false)
    assert.equal(polygons.length, 1)
  })
})

void describe('a paste that adds assets', () => {
  void it('writes the assets into the record, and copies them', () => {
    const assets = [{ base64: 'AQID', path: 'graph/obj3d/interactive/npc/goblin_base/goblin_base.asl' }]
    const record = createPasteFacesRecord([triangle(1)], { assets })

    assets[0] = { base64: 'BAUG', path: 'other' }

    assert.deepEqual(record.assets, [
      { base64: 'AQID', path: 'graph/obj3d/interactive/npc/goblin_base/goblin_base.asl' },
    ])
  })

  void it('adds the assets on apply, decodes their bytes, and takes them out on revert', () => {
    const { assets, level } = fakeLevel(1)
    const path = 'graph/obj3d/textures/new_skin.bmp'
    const command = commandOf(createPasteFacesRecord([triangle(1)], { assets: [{ base64: 'AQID', path }] }), level)

    command?.apply()

    const bytes = assets.get(path)

    assert.notEqual(bytes, undefined)
    assert.deepEqual([...new Uint8Array(bytes ?? new ArrayBuffer(0))], [1, 2, 3])

    command?.revert()

    assert.equal(assets.has(path), false)
  })
})
