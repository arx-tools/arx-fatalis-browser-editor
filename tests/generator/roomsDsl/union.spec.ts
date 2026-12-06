import { describe, it, type TestContext } from 'node:test'
import type { ArxPolygon } from 'arx-convert/types'
import { uniteCoincidentFacesOf } from '../../../src/generator/roomsDsl/union.ts'

/**
 * A quad of the test: four corners, in the order the builder gives them.
 *
 * @param corners The corners, as `x y z`.
 *
 * @returns The face, with the fields the union reads.
 */
function quadOf(corners: ReadonlyArray<readonly [number, number, number]>): ArxPolygon {
  const vertices = corners.map(([x, y, z]) => {
    return { x, y, z, u: 0, v: 0, llfColorIdx: 0 }
  })

  return { vertices } as unknown as ArxPolygon
}

/**
 * A wall of the test: a rectangle in the plane of `x`, running from `z0` to `z1` and `y0` to `y1`.
 *
 * @param x The plane of the wall.
 * @param z0 The first end along `z`.
 * @param z1 The other end along `z`.
 * @param y0 The bottom of the wall.
 * @param y1 The top of the wall.
 * @param forward Whether the corners run one way or the other (the two sides of a shared wall face each other).
 *
 * @returns The face.
 */
function wallOf(x: number, z0: number, z1: number, y0: number, y1: number, forward: boolean): ArxPolygon {
  if (forward) {
    return quadOf([
      [x, y0, z0],
      [x, y0, z1],
      [x, y1, z0],
      [x, y1, z1],
    ])
  }

  return quadOf([
    [x, y1, z0],
    [x, y1, z1],
    [x, y0, z0],
    [x, y0, z1],
  ])
}

void describe('uniteCoincidentFacesOf', () => {
  void it('takes both faces of a shared wall out', (t: TestContext) => {
    const one = wallOf(50, -50, 50, 0, 100, true)
    const other = wallOf(50, -50, 50, 0, 100, false)
    const floor = quadOf([
      [-50, 0, -50],
      [50, 0, -50],
      [-50, 0, 50],
      [50, 0, 50],
    ])
    const kept = uniteCoincidentFacesOf([one, other, floor])

    t.assert.deepStrictEqual(kept, [floor])
  })

  void it('keeps a face without a twin', (t: TestContext) => {
    const wall = wallOf(50, -50, 50, 0, 100, true)

    t.assert.deepStrictEqual(uniteCoincidentFacesOf([wall]), [wall])
  })

  void it('keeps a wall that only overlaps a part of another', (t: TestContext) => {
    const tall = wallOf(50, -50, 50, 0, 100, true)
    const short = wallOf(50, -50, 50, 0, 50, false)

    t.assert.deepStrictEqual(uniteCoincidentFacesOf([tall, short]), [tall, short])
  })

  void it('keeps a triangle: the naive union only knows the quads of the source', (t: TestContext) => {
    const triangle = quadOf([
      [0, 0, 0],
      [100, 0, 0],
      [0, 0, 100],
    ])

    t.assert.deepStrictEqual(uniteCoincidentFacesOf([triangle]), [triangle])
  })

  void it('takes every face of a group of three out', (t: TestContext) => {
    const one = wallOf(50, -50, 50, 0, 100, true)
    const other = wallOf(50, -50, 50, 0, 100, false)
    const third = wallOf(50, -50, 50, 0, 100, true)

    t.assert.deepStrictEqual(uniteCoincidentFacesOf([one, other, third]), [])
  })
})
