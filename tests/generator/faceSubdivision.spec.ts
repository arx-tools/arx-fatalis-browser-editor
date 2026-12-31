import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ArxPolygonFlags, type ArxPolygon, type ArxVector3, type ArxVertex } from 'arx-convert/types'
import {
  isFaceInOneCellOf,
  isFaceTooLargeOf,
  subdivideLargePolygonsOf,
  subdividePolygonOf,
  triangleFitsIntoSquareOf,
} from '../../src/generator/faceSubdivision.ts'

/**
 * The normal of the test faces.
 */
const NORMAL: ArxVector3 = { x: 0, y: -1, z: 0 }

/**
 * Builds a corner at a place of the test plane.
 *
 * @param x The x coordinate.
 * @param z The z coordinate.
 * @param u The u coordinate.
 * @param v The v coordinate.
 *
 * @returns The point on the test plane.
 */
function cornerOf(x: number, z: number, u = 0, v = 0): ArxVertex {
  return { x, y: 0, z, u, v, llfColorIdx: 0 }
}

/**
 * Builds a quad of a given side and uv scale.
 *
 * @param side The length of one side.
 * @param scale The texture repeat of one side.
 * @param room The room the face belongs to.
 *
 * @returns The four-corner face on the plane.
 */
function quadOf(side: number, scale = 1, room = 1): ArxPolygon {
  return {
    vertices: [
      cornerOf(0, 0, 0, 0),
      cornerOf(side, 0, scale, 0),
      cornerOf(0, side, 0, scale),
      cornerOf(side, side, scale, scale),
    ],
    textureContainerId: 3,
    norm: NORMAL,
    norm2: NORMAL,
    normals: [NORMAL, NORMAL, NORMAL, NORMAL],
    transval: 0.25,
    area: side * side,
    flags: ArxPolygonFlags.Quad | ArxPolygonFlags.Tiled,
    room,
  }
}

/**
 * Builds a triangle with two sides of the given length.
 *
 * @param side The length of the two legs.
 *
 * @returns The three-corner face on the plane.
 */
function triangleOf(side: number): ArxPolygon {
  return {
    vertices: [cornerOf(0, 0), cornerOf(side, 0), cornerOf(0, side), cornerOf(0, side)],
    textureContainerId: 3,
    norm: NORMAL,
    norm2: NORMAL,
    normals: [NORMAL, NORMAL, NORMAL, NORMAL],
    transval: 0,
    area: (side * side) / 2,
    flags: 0,
    room: 2,
  }
}

void describe('triangleFitsIntoSquareOf', () => {
  void it('fits the half of a 100 square and rejects one just over it', () => {
    assert.equal(triangleFitsIntoSquareOf(cornerOf(0, 0), cornerOf(100, 0), cornerOf(0, 100)), true)
    assert.equal(triangleFitsIntoSquareOf(cornerOf(0, 0), cornerOf(101, 0), cornerOf(0, 101)), false)
  })
})

void describe('isFaceInOneCellOf', () => {
  void it('keeps a face that ends on the cell line in the cell, and rejects one that crosses it', () => {
    assert.equal(isFaceInOneCellOf(quadOf(100)), true)
    assert.equal(isFaceInOneCellOf(quadOf(101)), false)
  })
})

void describe('isFaceTooLargeOf', () => {
  void it('checks both triangles of a quad, and the one triangle of a triangle', () => {
    assert.equal(isFaceTooLargeOf(quadOf(100)), false)
    assert.equal(isFaceTooLargeOf(quadOf(101)), true)
    assert.equal(isFaceTooLargeOf(triangleOf(100)), false)
    assert.equal(isFaceTooLargeOf(triangleOf(101)), true)
  })
})

void describe('subdividePolygonOf', () => {
  void it('cuts an 800 square into 64 tiles of a hundred', () => {
    const pieces = subdividePolygonOf(quadOf(800))

    assert.equal(pieces.length, 64)
    assert.ok(
      pieces.every((piece) => {
        return piece.area === 10_000 && isFaceInOneCellOf(piece)
      }),
    )
  })

  void it('keeps the texture, room, flags, blend and uv of the source', () => {
    const pieces = subdividePolygonOf(quadOf(400, 4, 7))
    const uvs = pieces.flatMap((piece) => {
      return piece.vertices.map((vertex) => {
        return [vertex.u, vertex.v]
      })
    })

    assert.ok(
      pieces.every((piece) => {
        return (
          piece.textureContainerId === 3 &&
          piece.room === 7 &&
          piece.flags === (ArxPolygonFlags.Quad | ArxPolygonFlags.Tiled) &&
          piece.transval === 0.25
        )
      }),
    )
    assert.deepStrictEqual(
      [
        Math.min(
          ...uvs.map((uv) => {
            return uv[0] ?? 0
          }),
        ),
        Math.max(
          ...uvs.map((uv) => {
            return uv[0] ?? 0
          }),
        ),
      ],
      [0, 4],
    )
    assert.deepStrictEqual(
      [
        Math.min(
          ...uvs.map((uv) => {
            return uv[1] ?? 0
          }),
        ),
        Math.max(
          ...uvs.map((uv) => {
            return uv[1] ?? 0
          }),
        ),
      ],
      [0, 4],
    )
  })

  void it('cuts a triangle into FTS cell-aligned pieces', () => {
    const source = triangleOf(400)
    const pieces = subdividePolygonOf(source)

    assert.equal(pieces.length, 10)
    assert.ok(
      pieces.every((piece) => {
        return piece.room === 2 && isFaceInOneCellOf(piece)
      }),
    )
    assert.ok(
      Math.abs(
        pieces.reduce((sum, piece) => {
          return sum + piece.area
        }, 0) - source.area,
      ) < 1e-6,
    )
  })
})

void describe('subdivideLargePolygonsOf', () => {
  void it('keeps the order of the small faces and replaces only the large ones', () => {
    const small = quadOf(100, 1, 1)
    const large = quadOf(200, 2, 2)
    const pieces = subdivideLargePolygonsOf([small, large])

    assert.equal(pieces.length, 5)
    assert.equal(pieces[0], small)
    assert.ok(
      pieces.slice(1).every((piece) => {
        return piece.room === 2
      }),
    )
  })
})
