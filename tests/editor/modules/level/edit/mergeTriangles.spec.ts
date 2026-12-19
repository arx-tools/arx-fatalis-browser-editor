import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ArxPolygonFlags, type ArxPolygon, type ArxVertex } from 'arx-convert/types'
import { isQuad } from 'arx-convert/utils'
import { mergeTrianglesOf } from '../../../../../src/editor/modules/level/edit/mergeTriangles.ts'

/**
 * The texture coordinates of a corner.
 */
type UvCoordinates = {
  readonly u: number
  readonly v: number
}

/**
 * A corner of a triangle of the test.
 *
 * @param x The x of the corner.
 * @param y The y of the corner.
 * @param z The z of the corner.
 * @param uv The texture coordinates of the corner.
 *
 * @returns The corner.
 */
function vertex(x: number, y: number, z: number, uv: UvCoordinates): ArxVertex {
  return { x, y, z, u: uv.u, v: uv.v }
}

/**
 * A triangle of the test.
 *
 * @param corners The three corners.
 * @param textureContainerId The texture container the triangle points at.
 *
 * @returns The triangle, with the given corners.
 */
function triangle(corners: readonly ArxVertex[], textureContainerId = 1): ArxPolygon {
  return {
    vertices: [corners[0], corners[1], corners[2], corners[0]] as ArxPolygon['vertices'],
    textureContainerId,
    norm: { x: 0, y: 0, z: 1 },
    norm2: { x: 0, y: 0, z: 1 },
    normals: [
      { x: 0, y: 0, z: 1 },
      { x: 0, y: 0, z: 1 },
      { x: 0, y: 0, z: 1 },
      { x: 0, y: 0, z: 1 },
    ],
    transval: 0,
    area: 0.5,
    flags: ArxPolygonFlags.NoShadow,
    room: 7,
  }
}

const firstCorner = vertex(0, 0, 0, { u: 0, v: 0 })
const sharedStart = vertex(1, 0, 0, { u: 1, v: 0 })
const sharedEnd = vertex(1, 1, 0, { u: 1, v: 1 })
const otherCorner = vertex(2, 1, 0, { u: 0, v: 1 })

void describe('mergeTrianglesOf', () => {
  void it('turns two triangles of a quad into the quad, in the order the game draws', () => {
    const first = triangle([firstCorner, sharedStart, sharedEnd])
    const second = triangle([sharedEnd, sharedStart, otherCorner])
    const merged = mergeTrianglesOf(first, second)

    assert.ok('polygon' in merged)
    assert.equal(isQuad(merged.polygon), true)
    assert.equal(merged.polygon.textureContainerId, first.textureContainerId)
    assert.equal(merged.polygon.flags, ArxPolygonFlags.NoShadow | ArxPolygonFlags.Quad)
    assert.equal(merged.polygon.area, 1)
    assert.deepEqual(
      merged.polygon.vertices.map((corner) => {
        return [corner.x, corner.y]
      }),
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [2, 1],
      ],
    )
  })

  void it('tells why two triangles of different textures can not be merged', () => {
    const first = triangle([firstCorner, sharedStart, sharedEnd], 1)
    const second = triangle([sharedEnd, sharedStart, otherCorner], 2)
    const merged = mergeTrianglesOf(first, second)

    assert.ok('reason' in merged)
    assert.equal(merged.reason, 'The triangles have different textures.')
  })

  void it('tells why two triangles along the same edge direction can not be merged', () => {
    const first = triangle([firstCorner, sharedStart, sharedEnd])
    const second = triangle([sharedStart, sharedEnd, otherCorner])
    const merged = mergeTrianglesOf(first, second)

    assert.ok('reason' in merged)
    assert.equal(merged.reason, 'The triangles face opposite ways along the shared edge.')
  })

  void it('tells why two triangles on the same side of the shared edge can not be merged', () => {
    const first = triangle([firstCorner, sharedStart, sharedEnd])
    const second = triangle([sharedEnd, sharedStart, vertex(0, 1, 0, { u: 0, v: 1 })])
    const merged = mergeTrianglesOf(first, second)

    assert.ok('reason' in merged)
    assert.equal(merged.reason, 'The triangles overlap or face opposite ways.')
  })

  void it('tells why two triangles with different uvs on the shared edge can not be merged', () => {
    const first = triangle([firstCorner, sharedStart, sharedEnd])
    const second = triangle([sharedEnd, vertex(1, 0, 0, { u: 0.5, v: 0 }), otherCorner])
    const merged = mergeTrianglesOf(first, second)

    assert.ok('reason' in merged)
    assert.equal(merged.reason, 'The triangles have different uvs at the shared edge.')
  })
})
