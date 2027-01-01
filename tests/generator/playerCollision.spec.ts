import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ArxPolygonFlags, type ArxPolygon, type ArxVector3, type ArxVertex } from 'arx-convert/types'
import { subdivideLargePolygonsOf } from '../../src/generator/faceSubdivision.ts'
import { playerCollisionProblemFaceIndicesOf } from '../../src/generator/playerCollision.ts'

/**
 * The normal of the floor of the test.
 */
const FLOOR_NORMAL: ArxVector3 = { x: 0, y: -1, z: 0 }

/**
 * The normal of the wall of the test.
 */
const WALL_NORMAL: ArxVector3 = { x: 0, y: 0, z: 1 }

/**
 * Builds a corner at a place.
 *
 * @param x The x coordinate.
 * @param y The y coordinate.
 * @param z The z coordinate.
 *
 * @returns The point on the test plane.
 */
function cornerOf(x: number, y: number, z: number): ArxVertex {
  return { x, y, z, u: 0, v: 0, llfColorIdx: 0 }
}

/**
 * Builds a quad of the test plane.
 *
 * @param vertices The four corners.
 * @param normal The normal of the face.
 *
 * @returns The face.
 */
function quadOf(vertices: readonly [ArxVertex, ArxVertex, ArxVertex, ArxVertex], normal: ArxVector3): ArxPolygon {
  return {
    vertices: [...vertices],
    textureContainerId: 3,
    norm: normal,
    norm2: normal,
    normals: [normal, normal, normal, normal],
    transval: 0,
    area: 40_000,
    flags: ArxPolygonFlags.Quad | ArxPolygonFlags.Tiled,
    room: 1,
  }
}

/**
 * Builds a floor away from the edge of the background grid.
 *
 * @returns A horizontal face the player can stand on.
 */
function floorOf(): ArxPolygon {
  return quadOf(
    [cornerOf(1000, 1000, 1000), cornerOf(1200, 1000, 1000), cornerOf(1000, 1000, 1200), cornerOf(1200, 1000, 1200)],
    FLOOR_NORMAL,
  )
}

/**
 * Builds a wall away from the edge of the background grid.
 *
 * @returns A vertical face.
 */
function wallOf(): ArxPolygon {
  return quadOf(
    [cornerOf(1000, 1000, 1000), cornerOf(1200, 1000, 1000), cornerOf(1000, 1200, 1000), cornerOf(1200, 1200, 1000)],
    WALL_NORMAL,
  )
}

void describe('playerCollisionProblemFaceIndicesOf', () => {
  void it('reports a wall, and not a floor the player can stand on', () => {
    assert.deepEqual([...playerCollisionProblemFaceIndicesOf([floorOf()])], [])
    assert.deepEqual([...playerCollisionProblemFaceIndicesOf([wallOf()])], [0])
  })
})

void describe('subdivideLargePolygonsOf', () => {
  void it('cuts the wall the player collision misses, and keeps the safe floor', () => {
    assert.equal(subdivideLargePolygonsOf([floorOf()]).length, 1)
    assert.equal(subdivideLargePolygonsOf([wallOf()]).length, 2)
  })
})
