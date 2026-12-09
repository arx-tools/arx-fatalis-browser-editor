import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { ArxVector3 } from 'arx-convert/types'
import {
  sliceRoomsOf,
  type SliceBounds,
  type SliceCut,
  type SliceFace,
  type SlicePiece,
  type SliceRoom,
} from '../../../src/generator/roomsDsl/slice.ts'

/**
 * A face of a box of a test: the geometry only, with a texture of its own.
 *
 * @param axis Which of the three axes the plane of the face crosses.
 * @param side Which end of the box the face stands on.
 * @param room The number the polygons of the face carry.
 * @param corner The place the face starts from.
 * @param uAxis Which way the first coordinate of the face counts.
 * @param vAxis Which way the second coordinate counts.
 * @param uSize How long the face is along the first coordinate.
 * @param vSize How long it is along the second.
 * @param drawn Whether the level draws the face, or it only closes the brush.
 * @param windUFirst Whether the corners wind along the first coordinate first.
 *
 * @returns The face of the box, ready for the surface.
 */
function faceOf(
  axis: 'x' | 'y' | 'z',
  side: 'min' | 'max',
  room: number,
  corner: ArxVector3,
  uAxis: ArxVector3,
  vAxis: ArxVector3,
  uSize: number,
  vSize: number,
  drawn = true,
  windUFirst = true,
): SliceFace {
  return {
    axis,
    side,
    room,
    drawn,
    filename: `face-${axis}-${side}.jpg`,
    corner,
    uAxis,
    vAxis,
    uSize,
    vSize,
    uFactor: 1 / 100,
    vFactor: 1 / 100,
    stretched: false,
    windUFirst,
  }
}

/**
 * The name of the faces of a box, in the order of the builder.
 */
const FACE_NAMES = ['floor', 'north', 'east', 'south', 'west', 'ceiling'] as const

/**
 * The six faces of a box, with the frames the builder gives them.
 *
 * @param bounds The box the faces are on.
 * @param room The number the polygons of the faces carry.
 * @param drawn The names of the faces the level draws; every one when it is left out.
 *
 * @returns The faces, in the order of the builder.
 */
function facesOf(
  bounds: SliceBounds,
  room: number,
  drawn: ReadonlyArray<'floor' | 'ceiling' | 'north' | 'south' | 'east' | 'west'> = [],
): SliceFace[] {
  const width = bounds.x1 - bounds.x0
  const depth = bounds.z1 - bounds.z0
  const height = bounds.yFloor - bounds.yCeil
  const up: ArxVector3 = { x: 0, y: -1, z: 0 }
  const east: ArxVector3 = { x: 1, y: 0, z: 0 }
  const north: ArxVector3 = { x: 0, y: 0, z: 1 }
  const corners: Record<string, ArxVector3> = {
    floor: { x: bounds.x0, y: bounds.yFloor, z: bounds.z0 },
    ceiling: { x: bounds.x0, y: bounds.yCeil, z: bounds.z0 },
    north: { x: bounds.x0, y: bounds.yFloor, z: bounds.z1 },
    south: { x: bounds.x0, y: bounds.yFloor, z: bounds.z0 },
    east: { x: bounds.x1, y: bounds.yFloor, z: bounds.z0 },
    west: { x: bounds.x0, y: bounds.yFloor, z: bounds.z0 },
  }
  const all: SliceFace[] = [
    faceOf('y', 'max', room, corners.floor, east, north, width, depth, true, true),
    faceOf('z', 'max', room, corners.north, east, up, width, height, true, true),
    faceOf('x', 'max', room, corners.east, north, up, depth, height, true, false),
    faceOf('z', 'min', room, corners.south, east, up, width, height, true, false),
    faceOf('x', 'min', room, corners.west, north, up, depth, height, true, true),
    faceOf('y', 'min', room, corners.ceiling, east, north, width, depth, true, false),
  ]

  return all.filter((_face, at) => {
    return drawn.length === 0 || drawn.includes(FACE_NAMES[at])
  })
}

/**
 * Builds a room of a test.
 *
 * @param bounds The six sides of the air of the room.
 * @param room The number its polygons carry.
 * @param drawn The names of the faces the level draws.
 *
 * @returns The room, with the six faces of its box.
 */
function roomOf(bounds: SliceBounds, room: number, drawn?: ReadonlyArray<(typeof FACE_NAMES)[number]>): SliceRoom {
  return { bounds, room, faces: facesOf(bounds, room, drawn), signature: `room-${room}`, order: room }
}

/**
 * Builds a cut of a test.
 *
 * @param bounds The six sides of the material of the cut.
 * @param room The number the faces of the cut carry.
 * @param through The rooms whose air the cut takes, by their index in the source.
 * @param order The place of the cut in the source.
 *
 * @returns The cut, with the six faces of its box.
 */
function cutOf(bounds: SliceBounds, room: number, through: readonly number[], order: number): SliceCut {
  return {
    bounds,
    room,
    faces: facesOf(bounds, room),
    signature: `cut-${order}`,
    through,
    order,
  }
}

/**
 * The area of a piece, in the units of the level.
 *
 * @param piece The rectangle of the surface to measure.
 *
 * @returns The area, in the units of the level.
 */
function areaOf(piece: SlicePiece): number {
  return (piece.u1 - piece.u0) * (piece.v1 - piece.v0)
}

/**
 * The sum of the areas of the pieces.
 *
 * @param pieces The rectangles of the surface to add up.
 *
 * @returns The area of the whole surface.
 */
function surfaceOf(pieces: readonly SlicePiece[]): number {
  return pieces.reduce((sum, piece) => {
    return sum + areaOf(piece)
  }, 0)
}

void describe('sliceRoomsOf', () => {
  void it('builds the six faces of one room', () => {
    const room = roomOf({ x0: 0, x1: 100, yFloor: 0, yCeil: -100, z0: 0, z1: 100 }, 1)

    const { pieces } = sliceRoomsOf([room], [])

    assert.equal(pieces.length, 6)
    assert.equal(surfaceOf(pieces), 6 * 100 * 100)
    assert.deepEqual(
      pieces
        .map((piece) => {
          return `${piece.normal.x} ${piece.normal.y} ${piece.normal.z}`
        })
        .toSorted(),
      ['-1 0 0', '0 -1 0', '0 0 -1', '0 0 1', '0 1 0', '1 0 0'],
    )
    assert.ok(
      pieces.every((piece) => {
        return piece.room === 1
      }),
    )
  })

  void it('takes the shared wall of two rooms that touch out of the surface', () => {
    const one = roomOf({ x0: 0, x1: 100, yFloor: 0, yCeil: -100, z0: 0, z1: 100 }, 1)
    const other = roomOf({ x0: 100, x1: 200, yFloor: 0, yCeil: -100, z0: 0, z1: 100 }, 2)

    const { pieces } = sliceRoomsOf([one, other], [])

    // the two boxes are one of 200 by 100 by 100: the surface is that of the one box, from the faces of the two
    const floorAndCeiling = 2 * 200 * 100
    const ends = 2 * 100 * 100
    const sides = 2 * 200 * 100

    assert.equal(surfaceOf(pieces), floorAndCeiling + ends + sides)
    assert.equal(pieces.length, 10)
    assert.equal(
      pieces.some((piece) => {
        return piece.normal.x !== 0 && Math.abs(piece.face.corner.x - 100) < 1e-6
      }),
      false,
    )
  })

  void it('reads the surface of two overlapping rooms', () => {
    const one = roomOf({ x0: 0, x1: 100, yFloor: 0, yCeil: -100, z0: 0, z1: 100 }, 1)
    const other = roomOf({ x0: 50, x1: 150, yFloor: 0, yCeil: -100, z0: 0, z1: 100 }, 2)

    const { pieces } = sliceRoomsOf([one, other], [])

    const floorAndCeiling = 2 * 150 * 100
    const ends = 2 * 100 * 100
    const sides = 2 * 150 * 100

    assert.equal(surfaceOf(pieces), floorAndCeiling + ends + sides)
  })

  void it('builds the walls of a cut inside a room, and keeps the faces of the room', () => {
    const room = roomOf({ x0: 0, x1: 200, yFloor: 0, yCeil: -200, z0: 0, z1: 200 }, 1)
    const cut = cutOf({ x0: 50, x1: 100, yFloor: -50, yCeil: -100, z0: 50, z1: 100 }, 1, [0], 1)

    const { pieces } = sliceRoomsOf([room], [cut])

    // the room of 200 by 200 by 200, and the walls of the cut of 50 by 50 by 50 inside it
    const roomArea = 6 * 200 * 200
    const cutArea = 6 * 50 * 50

    assert.equal(surfaceOf(pieces), roomArea + cutArea)
    assert.equal(pieces.length, 12)
  })

  void it('leaves the top and the bottom of a cut that reaches the floor of the room out', () => {
    const room = roomOf({ x0: 0, x1: 200, yFloor: 0, yCeil: -200, z0: 0, z1: 200 }, 1)
    const cut = cutOf({ x0: 50, x1: 100, yFloor: 0, yCeil: -200, z0: 50, z1: 100 }, 1, [0], 1)

    const { pieces } = sliceRoomsOf([room], [cut])

    // the cut goes through the room from the floor to the ceiling: its four walls are the plug, and its top and bottom
    // are the surfaces of the room (the floor and the ceiling have a hole where the cut takes the air)
    const roomArea = 6 * 200 * 200
    const holeArea = 2 * 50 * 50
    const plugArea = 4 * 200 * 50

    assert.equal(surfaceOf(pieces), roomArea - holeArea + plugArea)
  })

  void it('shows only the faces an open room names', () => {
    const room = roomOf({ x0: 0, x1: 100, yFloor: 0, yCeil: -100, z0: 0, z1: 100 }, 1, ['floor'])

    const { pieces } = sliceRoomsOf([room], [])

    assert.equal(pieces.length, 1)
    assert.equal(surfaceOf(pieces), 100 * 100)
    assert.deepEqual(pieces[0]?.normal, { x: 0, y: -1, z: 0 })
  })

  void it('reads a plane with the pieces of the build before it', () => {
    const room = roomOf({ x0: 0, x1: 100, yFloor: 0, yCeil: -100, z0: 0, z1: 100 }, 1)
    const first = sliceRoomsOf([room], [])
    const second = sliceRoomsOf([room], [], first.planes)

    assert.equal(second.pieces.length, first.pieces.length)
    assert.equal(second.pieces[0], first.pieces[0])
  })
})
