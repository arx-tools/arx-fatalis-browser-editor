import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { ArxColor, ArxPolygon } from 'arx-convert/types'
import { isQuad } from 'arx-convert/utils'
import {
  csgColorsOf,
  csgPairErrorOf,
  csgVolumeOfFaces,
  type CsgPolygonSource,
} from '../../../../../src/editor/modules/level/edit/csgEdit.ts'
import { reversePolygon } from '../../../../../src/generator/csg/volume.ts'
import { compileRooms } from '../../../../../src/generator/roomsDsl/compile.ts'

/**
 * Builds the faces of a closed box of the `.rooms` builder, at a place along `x`.
 *
 * @param x The place of the middle of the box along `x`.
 * @param size The side of the box.
 *
 * @returns The six faces of the box, looking inward like a room of the game.
 */
function boxAt(x: number, size = 100): ArxPolygon[] {
  const level = compileRooms(`pragma tile-size 100\nroom add ${size} ${size} ${size} default\n`, {
    origin: { x, y: 0, z: 0 },
    firstRoom: 1,
    tileSize: 100,
  })

  return [...level.polygons]
}

/**
 * The faces as a volume source.
 *
 * @param polygons The faces.
 *
 * @returns The source the volume reader takes.
 */
function sourceOf(polygons: readonly ArxPolygon[]): CsgPolygonSource {
  return { polygons }
}

/**
 * Every face index of a list.
 *
 * @param polygons The faces.
 *
 * @returns The indices from zero to the end.
 */
function indicesOf(polygons: readonly ArxPolygon[]): number[] {
  return polygons.map((_, index) => {
    return index
  })
}

void describe('csgVolumeOfFaces', () => {
  void it('reads the faces of a box as a closed volume', () => {
    const box = boxAt(0)
    const result = csgVolumeOfFaces(sourceOf(box), indicesOf(box))

    assert.ok(result.ok)
    assert.equal(result.volume.faceCount, 6)
    assert.equal(result.volume.inward, true)
  })

  void it('reads the side of the volume from the winding of the faces', () => {
    const box = boxAt(0).map((polygon) => {
      return reversePolygon(polygon)
    })
    const result = csgVolumeOfFaces(sourceOf(box), indicesOf(box))

    assert.ok(result.ok)
    assert.equal(result.volume.inward, false)
  })

  void it('refuses a box with a face missing', () => {
    const box = boxAt(0)
    const result = csgVolumeOfFaces(sourceOf(box), indicesOf(box.slice(0, 5)))

    assert.ok(!result.ok)
    assert.match(result.error, /not a closed volume/u)
  })

  void it('refuses an empty selection', () => {
    const result = csgVolumeOfFaces(sourceOf(boxAt(0)), [])

    assert.ok(!result.ok)
    assert.match(result.error, /Select faces/u)
  })

  void it('refuses a face that is no longer in the level', () => {
    const result = csgVolumeOfFaces(sourceOf(boxAt(0)), [0, 99])

    assert.ok(!result.ok)
    assert.match(result.error, /no longer in the level/u)
  })
})

void describe('csgPairErrorOf', () => {
  void it('accepts two closed boxes that look the same way and do not share a face', () => {
    const polygons = [...boxAt(0), ...boxAt(50)]
    const first = csgVolumeOfFaces(sourceOf(polygons), [0, 1, 2, 3, 4, 5])
    const second = csgVolumeOfFaces(sourceOf(polygons), [6, 7, 8, 9, 10, 11])

    assert.ok(first.ok)
    assert.ok(second.ok)
    assert.equal(csgPairErrorOf(first.volume, second.volume), undefined)
  })

  void it('refuses two volumes that look at different sides', () => {
    const outward = boxAt(50).map((polygon) => {
      return reversePolygon(polygon)
    })
    const polygons = [...boxAt(0), ...outward]
    const first = csgVolumeOfFaces(sourceOf(polygons), [0, 1, 2, 3, 4, 5])
    const second = csgVolumeOfFaces(sourceOf(polygons), [6, 7, 8, 9, 10, 11])

    assert.ok(first.ok)
    assert.ok(second.ok)
    assert.match(csgPairErrorOf(first.volume, second.volume) ?? '', /different sides/u)
  })

  void it('refuses two volumes that share faces', () => {
    const polygons = boxAt(0)
    const first = csgVolumeOfFaces(sourceOf(polygons), indicesOf(polygons))
    const second = csgVolumeOfFaces(sourceOf(polygons), indicesOf(polygons))

    assert.ok(first.ok)
    assert.ok(second.ok)
    assert.match(csgPairErrorOf(first.volume, second.volume) ?? '', /share faces/u)
  })
})

void describe('csgColorsOf', () => {
  void it('gives every corner of the result a color, three or four per face', () => {
    const source = boxAt(0)
    const palette: ArxColor[] = Array.from({ length: 200 }, (_, index) => {
      return { r: index, g: index, b: index, a: 255 }
    })
    let expected = 0

    for (const polygon of source) {
      if (isQuad(polygon)) {
        expected = expected + 4
      } else {
        expected = expected + 3
      }
    }

    const colors = csgColorsOf(source, source, palette)

    assert.equal(colors.length, expected)
    assert.equal(
      colors.every((color) => {
        return color.a === 255
      }),
      true,
    )
  })

  void it('falls back to white when the palette has no color for a corner', () => {
    const source = boxAt(0)
    const colors = csgColorsOf(source, source, [])

    assert.deepEqual(colors[0], { r: 255, g: 255, b: 255, a: 255 })
  })
})
