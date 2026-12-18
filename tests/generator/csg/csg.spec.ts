import { describe, it, type TestContext } from 'node:test'
import type { ArxPolygon } from 'arx-convert/types'
import { compileRooms } from '../../../src/generator/roomsDsl/compile.ts'
import { CsgError, csgOf, unionOf } from '../../../src/generator/csg/csg.ts'
import { isClosedVolume, reversePolygon, signedVolumeOf } from '../../../src/generator/csg/volume.ts'

/**
 * Builds the faces of a closed box of the `.rooms` builder, at a place along `x`.
 *
 * @remarks
 * The builder makes the six faces of a room with the winding the game draws them from the inside, which is the shape the
 * CSG has to understand: a box of one square per side (the tile size is larger than the room), so the polygons of the
 * test are the six faces of a room and not a grid of tiles.
 *
 * @param x The place of the middle of the box along `x`.
 * @param room The room the box goes into.
 * @param size The side of the box.
 *
 * @returns The six faces of the box.
 */
function boxAt(x: number, room = 1, size = 100): ArxPolygon[] {
  const level = compileRooms(`pragma tile-size 100\nroom add ${size} ${size} ${size} default\n`, {
    origin: { x, y: 0, z: 0 },
    firstRoom: room,
    tileSize: 100,
  })

  return [...level.polygons]
}

/**
 * Turns every face of a box around, so it looks outward instead of inward.
 *
 * @param polygons The faces of the box.
 *
 * @returns The faces of the solid the other way around.
 */
function outwardOf(polygons: readonly ArxPolygon[]): ArxPolygon[] {
  return polygons.map((polygon) => {
    return reversePolygon(polygon)
  })
}

/**
 * A slice of the level: a plane of `x`, and the window of the two other axes on it.
 */
type Slice = {
  /**
   * The plane of the slice.
   */
  readonly x: number
  /**
   * The first end of the window along `y`.
   */
  readonly y0: number
  /**
   * The other end of the window along `y`.
   */
  readonly y1: number
  /**
   * The first end of the window along `z`.
   */
  readonly z0: number
  /**
   * The other end of the window along `z`.
   */
  readonly z1: number
}

/**
 * Tells whether a face lies on the plane of a slice, inside its window.
 *
 * @param polygon The face to read.
 * @param slice The plane and the window to check against.
 *
 * @returns True when every corner of the face is on the plane and inside the window.
 */
function liesAtX(polygon: ArxPolygon, slice: Slice): boolean {
  return polygon.vertices.every((vertex) => {
    return (
      Math.abs(vertex.x - slice.x) < 1e-4 &&
      vertex.y >= Math.min(slice.y0, slice.y1) - 1e-4 &&
      vertex.y <= Math.max(slice.y0, slice.y1) + 1e-4 &&
      vertex.z >= Math.min(slice.z0, slice.z1) - 1e-4 &&
      vertex.z <= Math.max(slice.z0, slice.z1) + 1e-4
    )
  })
}

/**
 * Reads the area of the faces that are not on a floor or a ceiling, along `y`.
 *
 * @param polygons The faces to read.
 *
 * @returns The area of the faces whose normal is not along `y`.
 */
function horizontalAreaOf(polygons: readonly ArxPolygon[]): number {
  let area = 0

  for (const polygon of polygons) {
    if (polygon.norm.y !== 0) {
      area = area + polygon.area
    }
  }

  return area
}

void describe('the volume of a selection', () => {
  void it('reads the six faces of a room as a closed volume', (t: TestContext) => {
    t.assert.strictEqual(isClosedVolume(boxAt(0)), true)
  })

  void it('refuses a box with a face missing', (t: TestContext) => {
    const box = boxAt(0)

    t.assert.strictEqual(isClosedVolume(box.slice(0, 5)), false)
  })

  void it('refuses a single face', (t: TestContext) => {
    t.assert.strictEqual(isClosedVolume(boxAt(0).slice(0, 1)), false)
  })

  void it('reads the inward faces of a room as a negative volume', (t: TestContext) => {
    const volume = Math.round(signedVolumeOf(boxAt(0)))

    t.assert.strictEqual(volume, -1_000_000)
  })

  void it('reads the outward faces of a solid as a positive volume', (t: TestContext) => {
    const solid = outwardOf(boxAt(0))
    const volume = Math.round(signedVolumeOf(solid))

    t.assert.strictEqual(volume, 1_000_000)
  })
})

void describe('csgOf', () => {
  void it('unions two rooms without the walls inside each other', (t: TestContext) => {
    const one = boxAt(0, 1)
    const other = boxAt(50, 2)
    const union = csgOf(one, other, 'union')

    // the two rooms are 100 wide and overlap by 50: 1 000 000 + 1 000 000 - 500 000
    t.assert.strictEqual(isClosedVolume(union), true)
    t.assert.strictEqual(Math.round(signedVolumeOf(union)), -1_500_000)
    // the faces of the shared walls are gone: the remaining ones are the outer four
    const innerWalls = union.filter((polygon) => {
      return (
        liesAtX(polygon, { x: 50, y0: -100, y1: 0, z0: -50, z1: 50 }) ||
        liesAtX(polygon, { x: 0, y0: -100, y1: 0, z0: -50, z1: 50 })
      )
    })

    t.assert.strictEqual(innerWalls.length, 0)
  })

  void it('keeps the texture and the room of the faces it came from', (t: TestContext) => {
    const union = csgOf(boxAt(0, 1), boxAt(50, 2), 'union')
    const rooms = new Set(
      union.map((polygon) => {
        return polygon.room
      }),
    )
    const textures = new Set(
      union.map((polygon) => {
        return polygon.textureContainerId
      }),
    )

    t.assert.deepStrictEqual(
      [...rooms].toSorted((one, other) => {
        return one - other
      }),
      [1, 2],
    )
    t.assert.deepStrictEqual([...textures], [1])
  })

  void it('cuts the second room out of the first', (t: TestContext) => {
    const cut = csgOf(boxAt(0, 1), boxAt(50, 2), 'subtract')

    // half of the first room is inside the second one
    t.assert.strictEqual(isClosedVolume(cut), true)
    t.assert.strictEqual(Math.round(signedVolumeOf(cut)), -500_000)
  })

  void it('keeps the part the two rooms share', (t: TestContext) => {
    const common = csgOf(boxAt(0, 1), boxAt(50, 2), 'intersect')

    t.assert.strictEqual(isClosedVolume(common), true)
    t.assert.strictEqual(Math.round(signedVolumeOf(common)), -500_000)
  })

  void it('keeps the parts only one of the two rooms has', (t: TestContext) => {
    const pieces = csgOf(boxAt(0, 1), boxAt(50, 2), 'exclusion')

    // the two rooms overlap by half: the two parts outside the overlap stay
    t.assert.strictEqual(isClosedVolume(pieces), true)
    t.assert.strictEqual(Math.round(signedVolumeOf(pieces)), -1_000_000)
  })

  void it('gives the result back the outward way when the boxes came that way', (t: TestContext) => {
    const union = csgOf(outwardOf(boxAt(0, 1)), outwardOf(boxAt(50, 2)), 'union')

    t.assert.strictEqual(isClosedVolume(union), true)
    t.assert.strictEqual(Math.round(signedVolumeOf(union)), 1_500_000)
  })

  void it('leaves out the faces the caller marks as hidden', (t: TestContext) => {
    const room = boxAt(0, 1, 100)
    const cut = boxAt(0, 2, 50)
    const withTheCut = csgOf(room, cut, 'subtract')
    const withoutTheCaps = csgOf(room, cut, 'subtract', {
      operandKeep: (polygon) => {
        return polygon.norm.y === 0
      },
    })

    // the cut fills the floor hole with its own bottom and adds its top inside the room; without the caps the two are
    // gone, and the hole of the floor and the cut's top stay open
    t.assert.strictEqual(Math.round(horizontalAreaOf(withTheCut)), 20_000)
    t.assert.strictEqual(Math.round(horizontalAreaOf(withoutTheCaps)), 17_500)
    // the four side walls of the cut are there, at the sides of the small box
    t.assert.strictEqual(
      withoutTheCaps.some((polygon) => {
        return (
          liesAtX(polygon, { x: 25, y0: -50, y1: 0, z0: -25, z1: 25 }) ||
          liesAtX(polygon, { x: -25, y0: -50, y1: 0, z0: -25, z1: 25 })
        )
      }),
      true,
    )
  })

  void it('refuses a selection that is not a closed volume', (t: TestContext) => {
    t.assert.throws(() => {
      csgOf(boxAt(0).slice(0, 5), boxAt(50, 2), 'union')
    }, CsgError)
  })

  void it('refuses two volumes that look at different sides', (t: TestContext) => {
    t.assert.throws(() => {
      csgOf(boxAt(0), outwardOf(boxAt(50, 2)), 'union')
    }, CsgError)
  })
})

void describe('unionOf', () => {
  void it('joins three rooms in the order they come', (t: TestContext) => {
    const union = unionOf([boxAt(0, 1), boxAt(50, 2), boxAt(100, 3)])

    // three 100-wide boxes, each overlapping the next by 50: 1 000 000 + 1 000 000 + 1 000 000 - 500 000 - 500 000
    t.assert.strictEqual(isClosedVolume(union), true)
    t.assert.strictEqual(Math.round(signedVolumeOf(union)), -2_000_000)
  })

  void it('gives nothing back for no volume', (t: TestContext) => {
    t.assert.deepStrictEqual(unionOf([]), [])
  })

  void it('keeps the faces of a single volume as they are', (t: TestContext) => {
    const box = boxAt(0)

    t.assert.deepStrictEqual(unionOf([box]), box)
  })
})
