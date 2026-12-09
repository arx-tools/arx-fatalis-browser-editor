import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ArxPolygonFlags, type ArxPolygon, type ArxVertex, type ArxVector3 } from 'arx-convert/types'
import { withoutTJunctionsOf } from '../../../src/generator/roomsDsl/tJunctions.ts'

/**
 * One corner of a test polygon.
 */
type TestCorner = {
  readonly x: number
  readonly y: number
  readonly z: number
  readonly u: number
  readonly v: number
}

/**
 * Builds a quad of a test.
 *
 * @param corners The four corners, in the winding of the face.
 * @param normal The normal of the face.
 *
 * @returns The face of the test, with the four corners of a quad.
 */
function quadOf(corners: readonly TestCorner[], normal: ArxVector3): ArxPolygon {
  const vertices = corners.map((corner): ArxVertex => {
    return { ...corner, llfColorIdx: 0 }
  })
  const normals: [ArxVector3, ArxVector3, ArxVector3, ArxVector3] = [normal, normal, normal, normal]

  return {
    vertices: vertices as [ArxVertex, ArxVertex, ArxVertex, ArxVertex],
    textureContainerId: 1,
    norm: normal,
    norm2: normal,
    normals,
    transval: 0,
    area: 0,
    flags: ArxPolygonFlags.Quad,
    room: 1,
  }
}

/**
 * The corners of the floor of a test: a square of ten by ten, in the Z order the file stores a quad in.
 *
 * @remarks
 * The four corners of a quad are written as `a, b, c, d`, and the renderer reads the triangles `a, b, c` and `c, b, d`:
 * the boundary of the face is `a, b, d, c`, which is the order the repair reads.
 */
const FLOOR_CORNERS: readonly TestCorner[] = [
  { x: 0, y: 0, z: 0, u: 0, v: 0 },
  { x: 10, y: 0, z: 0, u: 10, v: 0 },
  { x: 0, y: 0, z: 10, u: 0, v: 10 },
  { x: 10, y: 0, z: 10, u: 10, v: 10 },
]

/**
 * The corners of a wall of a test: five long, ten high, standing on the first edge of the floor.
 */
const WALL_CORNERS: readonly TestCorner[] = [
  { x: 0, y: 0, z: 0, u: 0, v: 0 },
  { x: 5, y: 0, z: 0, u: 5, v: 0 },
  { x: 0, y: -10, z: 0, u: 0, v: 10 },
  { x: 5, y: -10, z: 0, u: 5, v: 10 },
]

/**
 * Tells whether a polygon is a quad.
 *
 * @param polygon The polygon to read.
 *
 * @returns True when its four corners are its own.
 */
function isQuadOf(polygon: ArxPolygon): boolean {
  return (polygon.flags & ArxPolygonFlags.Quad) !== 0
}

/**
 * Reads the corners of a polygon, without the repeat of the fourth slot of a triangle.
 *
 * @param polygon The polygon to read.
 *
 * @returns The corners of its shape.
 */
function cornersOf(polygon: ArxPolygon): ArxVertex[] {
  if (isQuadOf(polygon)) {
    return [...polygon.vertices]
  }

  return polygon.vertices.slice(0, 3)
}

/**
 * Reads the places of the corners of the polygons.
 *
 * @param polygons The polygons to read.
 *
 * @returns The places, as one text.
 */
function placesOf(polygons: readonly ArxPolygon[]): string[] {
  return polygons.flatMap((polygon) => {
    return cornersOf(polygon).map((vertex) => {
      return `${vertex.x} ${vertex.y} ${vertex.z}`
    })
  })
}

void describe('withoutTJunctionsOf', () => {
  void it('splits the edge of a face where the corner of its neighbour stands on it', () => {
    const floor = quadOf(FLOOR_CORNERS, { x: 0, y: -1, z: 0 })
    const wall = quadOf(WALL_CORNERS, { x: 0, y: 0, z: 1 })

    const repaired = withoutTJunctionsOf([floor, wall])

    // the wall ends in the middle of the first edge of the floor: the floor is cut into triangles there, and the wall
    // stays the quad it was
    assert.equal(repaired.length, 4)
    assert.deepEqual(
      repaired.filter((polygon) => {
        return isQuadOf(polygon)
      }),
      [wall],
    )
    assert.ok(placesOf(repaired).includes('5 0 0'))
    assert.equal(
      repaired
        .filter((polygon) => {
          return !isQuadOf(polygon)
        })
        .reduce((sum, polygon) => {
          return sum + polygon.area
        }, 0),
      100,
    )
  })

  void it('reads the texture coordinates of a new corner from the edge it stands on', () => {
    const floor = quadOf(FLOOR_CORNERS, { x: 0, y: -1, z: 0 })
    const wall = quadOf(WALL_CORNERS, { x: 0, y: 0, z: 1 })

    const repaired = withoutTJunctionsOf([floor, wall])
    const split = repaired.flatMap(cornersOf).find((vertex) => {
      return vertex.x === 5 && vertex.y === 0 && vertex.z === 0
    })

    // the floor counts its `u` along the x axis: the middle of the edge is five on it
    assert.equal(split?.u, 5)
    assert.equal(split?.v, 0)
  })

  void it('keeps a face whose edges end where the others do', () => {
    const floor = quadOf(FLOOR_CORNERS, { x: 0, y: -1, z: 0 })
    const wall = quadOf(
      [
        { x: 0, y: 0, z: 0, u: 0, v: 0 },
        { x: 10, y: 0, z: 0, u: 10, v: 0 },
        { x: 0, y: -10, z: 0, u: 0, v: 10 },
        { x: 10, y: -10, z: 0, u: 10, v: 10 },
      ],
      { x: 0, y: 0, z: 1 },
    )

    const repaired = withoutTJunctionsOf([floor, wall])

    assert.deepEqual(repaired, [floor, wall])
  })
})
