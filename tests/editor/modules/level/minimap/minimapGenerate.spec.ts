import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ArxPolygonFlags, type ArxPolygon } from 'arx-convert/types'
import { bmpSizeOf } from '../../../../../src/editor/modules/level/minimap/minimap.ts'
import { cachedGeneratedMinimapOf } from '../../../../../src/editor/modules/level/minimap/minimapCache.ts'
import { generatedMinimapOf } from '../../../../../src/editor/modules/level/minimap/minimapGenerate.ts'

/**
 * The fields of a flat rectangle polygon.
 */
type RectangleFields = {
  readonly minX: number
  readonly minZ: number
  readonly maxX: number
  readonly maxZ: number
  readonly height: number
  readonly normalY: number
}

/**
 * Builds a flat rectangle polygon at a height.
 *
 * @param rectangle The edges, the height and the normal of the quad.
 *
 * @returns The quad standing there.
 */
function rectangleOf(rectangle: RectangleFields): ArxPolygon {
  const { minX, minZ, maxX, maxZ, height, normalY } = rectangle
  const corners = [
    { x: minX, z: minZ },
    { x: maxX, z: minZ },
    { x: minX, z: maxZ },
    { x: maxX, z: maxZ },
  ]

  const vertices = corners.map((corner, index) => {
    let v = 1

    if (index < 2) {
      v = 0
    }

    return { x: corner.x, y: height, z: corner.z, u: index % 2, v, llfColorIdx: 0 }
  }) as unknown as ArxPolygon['vertices']

  return {
    vertices,
    textureContainerId: 0,
    norm: { x: 0, y: normalY, z: 0 },
    norm2: { x: 0, y: normalY, z: 0 },
    transval: 0,
    area: (maxX - minX) * (maxZ - minZ),
    flags: ArxPolygonFlags.Quad,
    room: 1,
  }
}

/**
 * The size of a bitmap.
 */
type PixelSize = {
  readonly width: number
  readonly height: number
}

/**
 * Reads one pixel of a 24 bit bitmap.
 *
 * @param bytes The bytes of the bitmap.
 * @param x The column of the pixel.
 * @param y The row of the pixel, from the top.
 * @param size The width and the height of the bitmap.
 *
 * @returns The red, green and blue channels.
 */
function pixelOf(
  bytes: ArrayBuffer,
  x: number,
  y: number,
  size: PixelSize,
): { readonly red: number; readonly green: number; readonly blue: number } {
  const { width, height } = size
  const rowSize = Math.ceil((width * 3) / 4) * 4
  const row = height - 1 - y
  const rowOffset = row * rowSize
  const cellOffset = x * 3
  const offset = 54 + rowOffset + cellOffset
  const view = new Uint8Array(bytes)

  return { red: view[offset + 2] ?? 0, green: view[offset + 1] ?? 0, blue: view[offset] ?? 0 }
}

void describe('generatedMinimapOf', () => {
  void it('draws a floor at four pixels per meter from the bounds of the mesh', () => {
    const floor = rectangleOf({ minX: 0, minZ: 0, maxX: 1000, maxZ: 500, height: 0, normalY: -1 })
    const result = generatedMinimapOf([floor])

    assert.notEqual(result, undefined)
    assert.deepEqual(result?.bounds, { minX: 0, maxX: 16_000, minZ: -15_500, maxZ: 500 })
    assert.equal(result?.width, 640)
    assert.equal(result?.height, 640)
    assert.deepEqual(bmpSizeOf(result?.bytes ?? new ArrayBuffer(0)), { width: 640, height: 640 })
    assert.equal(new DataView(result?.bytes ?? new ArrayBuffer(0)).getUint16(28, true), 24)

    const center = pixelOf(result?.bytes ?? new ArrayBuffer(0), 20, 10, { width: 640, height: 640 })
    const background = pixelOf(result?.bytes ?? new ArrayBuffer(0), 300, 300, { width: 640, height: 640 })

    assert.ok(center.red < 150)
    assert.ok(center.blue > 150)
    assert.deepEqual(background, { red: 0, green: 0, blue: 0 })
  })

  void it('gives no map for an empty mesh, and keeps the bounds the caller gave', () => {
    assert.equal(generatedMinimapOf([]), undefined)

    const floor = rectangleOf({ minX: 100, minZ: 100, maxX: 300, maxZ: 300, height: 0, normalY: -1 })
    const result = generatedMinimapOf([floor], { bounds: { minX: 0, maxX: 400, minZ: 0, maxZ: 400 } })

    assert.equal(result?.width, 640)
    assert.equal(result?.height, 640)
    assert.deepEqual(result?.bounds, { minX: 0, maxX: 16_000, minZ: -15_600, maxZ: 400 })

    const center = pixelOf(result?.bytes ?? new ArrayBuffer(0), 8, 8, { width: 640, height: 640 })
    const nearShadow = pixelOf(result?.bytes ?? new ArrayBuffer(0), 2, 2, { width: 640, height: 640 })
    const farShadow = pixelOf(result?.bytes ?? new ArrayBuffer(0), 0, 0, { width: 640, height: 640 })
    const background = pixelOf(result?.bytes ?? new ArrayBuffer(0), 100, 100, { width: 640, height: 640 })

    assert.ok(center.red < 150)
    assert.deepEqual(background, { red: 0, green: 0, blue: 0 })
    assert.ok(nearShadow.red > 0)
    assert.ok(nearShadow.red > farShadow.red)
    assert.ok(farShadow.red > background.red)
  })

  void it('puts the maximum Z at the top of the bitmap, the way the game reads it', () => {
    const bounds = { minX: 0, maxX: 1000, minZ: 0, maxZ: 1000 }
    const far = rectangleOf({ minX: 0, minZ: 800, maxX: 1000, maxZ: 1000, height: 0, normalY: -1 })
    const near = rectangleOf({ minX: 0, minZ: 0, maxX: 1000, maxZ: 200, height: 0, normalY: -1 })
    const farMap = generatedMinimapOf([far], { bounds })
    const nearMap = generatedMinimapOf([near], { bounds })
    const farTop = pixelOf(farMap?.bytes ?? new ArrayBuffer(0), 20, 4, { width: 640, height: 640 })
    const farBottom = pixelOf(farMap?.bytes ?? new ArrayBuffer(0), 20, 36, { width: 640, height: 640 })
    const nearTop = pixelOf(nearMap?.bytes ?? new ArrayBuffer(0), 20, 4, { width: 640, height: 640 })
    const nearBottom = pixelOf(nearMap?.bytes ?? new ArrayBuffer(0), 20, 36, { width: 640, height: 640 })

    assert.ok(farTop.red < 150)
    assert.ok(farBottom.red < 50)
    assert.ok(nearTop.red < 50)
    assert.ok(nearBottom.red < 150)
  })

  void it('ignores the padding corner of a triangle', () => {
    const triangle = {
      vertices: [
        { x: 100, y: 0, z: 100, u: 0, v: 0, llfColorIdx: 0 },
        { x: 300, y: 0, z: 100, u: 1, v: 0, llfColorIdx: 0 },
        { x: 100, y: 0, z: 300, u: 0, v: 1, llfColorIdx: 0 },
        { x: 0, y: 0, z: 0, u: 0, v: 0, llfColorIdx: 0 },
      ],
      textureContainerId: 0,
      norm: { x: 0, y: -1, z: 0 },
      norm2: { x: 0, y: -1, z: 0 },
      transval: 0,
      area: 20_000,
      flags: 0,
      room: 1,
    } as unknown as ArxPolygon
    const result = generatedMinimapOf([triangle])

    assert.deepEqual(result?.bounds, { minX: 100, maxX: 16_100, minZ: -15_700, maxZ: 300 })
    assert.equal(result?.width, 640)
    assert.equal(result?.height, 640)

    const inside = pixelOf(result?.bytes ?? new ArrayBuffer(0), 2, 6, { width: 640, height: 640 })

    assert.ok(inside.red < 150)
  })

  void it('ignores the ceiling over a floor', () => {
    const floor = generatedMinimapOf([
      rectangleOf({ minX: 0, minZ: 0, maxX: 1000, maxZ: 1000, height: 0, normalY: -1 }),
    ])
    const ceiling = generatedMinimapOf([
      rectangleOf({ minX: 0, minZ: 0, maxX: 1000, maxZ: 1000, height: 0, normalY: 1 }),
    ])

    assert.notEqual(floor, undefined)
    assert.notEqual(ceiling, undefined)
    assert.notDeepEqual(
      new Uint8Array(floor?.bytes ?? new ArrayBuffer(0)),
      new Uint8Array(ceiling?.bytes ?? new ArrayBuffer(0)),
    )

    const floorCenter = pixelOf(floor?.bytes ?? new ArrayBuffer(0), 20, 20, { width: 640, height: 640 })
    const ceilingCenter = pixelOf(ceiling?.bytes ?? new ArrayBuffer(0), 20, 20, { width: 640, height: 640 })

    assert.ok(floorCenter.red < 150)
    assert.ok(ceilingCenter.red < 50)
  })

  void it('paints the higher floor over the lower one and shades them by height', () => {
    const top = rectangleOf({ minX: 0, minZ: 0, maxX: 1000, maxZ: 1000, height: -100, normalY: -1 })
    const low = rectangleOf({ minX: 0, minZ: 0, maxX: 1000, maxZ: 1000, height: 100, normalY: -1 })
    const rangeTop = rectangleOf({ minX: 1100, minZ: 0, maxX: 1200, maxZ: 100, height: -200, normalY: -1 })
    const rangeLow = rectangleOf({ minX: 1100, minZ: 900, maxX: 1200, maxZ: 1000, height: 200, normalY: -1 })
    const highOnly = generatedMinimapOf([top, rangeTop, rangeLow])
    const lowOnly = generatedMinimapOf([low, rangeTop, rangeLow])
    const both = generatedMinimapOf([low, top, rangeTop, rangeLow])

    const highPixel = pixelOf(highOnly?.bytes ?? new ArrayBuffer(0), 24, 20, { width: 640, height: 640 })
    const lowPixel = pixelOf(lowOnly?.bytes ?? new ArrayBuffer(0), 24, 20, { width: 640, height: 640 })
    const bothPixel = pixelOf(both?.bytes ?? new ArrayBuffer(0), 24, 20, { width: 640, height: 640 })

    assert.deepEqual(bothPixel, highPixel)
    assert.notDeepEqual(bothPixel, lowPixel)
  })

  void it('draws the same bitmap for the same mesh', () => {
    const polygons = [
      rectangleOf({ minX: 0, minZ: 0, maxX: 1000, maxZ: 1000, height: 0, normalY: -1 }),
      rectangleOf({ minX: 100, minZ: 100, maxX: 200, maxZ: 200, height: 50, normalY: -1 }),
    ]
    const first = generatedMinimapOf(polygons)
    const second = generatedMinimapOf(polygons)

    assert.deepEqual(
      new Uint8Array(first?.bytes ?? new ArrayBuffer(0)),
      new Uint8Array(second?.bytes ?? new ArrayBuffer(0)),
    )
  })
})

void describe('cachedGeneratedMinimapOf', () => {
  void it('reuses the bitmap for the same mesh, even from a new array of faces', () => {
    const first = cachedGeneratedMinimapOf([
      rectangleOf({ minX: 10, minZ: 10, maxX: 510, maxZ: 310, height: 0, normalY: -1 }),
    ])
    const second = cachedGeneratedMinimapOf([
      rectangleOf({ minX: 10, minZ: 10, maxX: 510, maxZ: 310, height: 0, normalY: -1 }),
    ])

    const pure = generatedMinimapOf([rectangleOf({ minX: 10, minZ: 10, maxX: 510, maxZ: 310, height: 0, normalY: -1 })])

    assert.notEqual(first, undefined)
    assert.equal(second, first)
    assert.deepEqual(
      new Uint8Array(second?.bytes ?? new ArrayBuffer(0)),
      new Uint8Array(pure?.bytes ?? new ArrayBuffer(0)),
    )
  })

  void it('draws again when the mesh changes, and reuses the bitmap when it changes back', () => {
    const original = cachedGeneratedMinimapOf([
      rectangleOf({ minX: 20, minZ: 20, maxX: 520, maxZ: 320, height: 0, normalY: -1 }),
    ])
    const changed = cachedGeneratedMinimapOf([
      rectangleOf({ minX: 20, minZ: 20, maxX: 420, maxZ: 320, height: 0, normalY: -1 }),
    ])
    const back = cachedGeneratedMinimapOf([
      rectangleOf({ minX: 20, minZ: 20, maxX: 520, maxZ: 320, height: 0, normalY: -1 }),
    ])

    assert.notEqual(changed, original)
    assert.notDeepEqual(
      new Uint8Array(changed?.bytes ?? new ArrayBuffer(0)),
      new Uint8Array(original?.bytes ?? new ArrayBuffer(0)),
    )
    assert.equal(back, original)
  })

  void it('keeps the bounds of the export in the cache key', () => {
    const polygons = [rectangleOf({ minX: 30, minZ: 30, maxX: 330, maxZ: 330, height: 0, normalY: -1 })]
    const bounds = { minX: 0, maxX: 400, minZ: 0, maxZ: 400 }
    const first = cachedGeneratedMinimapOf(polygons, { bounds })
    const same = cachedGeneratedMinimapOf(
      [rectangleOf({ minX: 30, minZ: 30, maxX: 330, maxZ: 330, height: 0, normalY: -1 })],
      { bounds: { ...bounds } },
    )
    const other = cachedGeneratedMinimapOf(polygons, { bounds: { minX: 0, maxX: 20_000, minZ: 0, maxZ: 20_000 } })

    assert.equal(same, first)
    assert.notEqual(other, first)
    assert.equal(first?.width, 640)
    assert.equal(first?.height, 640)
    assert.equal(other?.width, 800)
    assert.equal(other?.height, 800)
  })

  void it('keeps the bitmap when only what the minimap ignores changes, and redraws for a moved corner', () => {
    const originalPolygon = rectangleOf({ minX: 40, minZ: 40, maxX: 340, maxZ: 340, height: 0, normalY: -1 })

    originalPolygon.textureContainerId = 1
    originalPolygon.room = 1

    const otherPolygon = rectangleOf({ minX: 40, minZ: 40, maxX: 340, maxZ: 340, height: 0, normalY: -1 })

    otherPolygon.textureContainerId = 9
    otherPolygon.room = 4

    const first = cachedGeneratedMinimapOf([originalPolygon])
    const second = cachedGeneratedMinimapOf([otherPolygon])
    const moved = cachedGeneratedMinimapOf([
      rectangleOf({ minX: 40, minZ: 40, maxX: 350, maxZ: 340, height: 0, normalY: -1 }),
    ])

    assert.equal(second, first)
    assert.notEqual(moved, first)
  })
})
