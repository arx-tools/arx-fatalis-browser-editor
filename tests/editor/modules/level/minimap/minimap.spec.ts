import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ArxPolygonFlags, type ArxPolygon } from 'arx-convert/types'
import {
  blankBmpOf,
  blankMinimapOf,
  bmpSizeOf,
  boundsOfPolygonsOf,
  isMinimapHiddenTextureOf,
  MINIMAP_BLANK_HEIGHT,
  MINIMAP_BLANK_WIDTH,
  minimapDrawPolygonsOf,
  minimapExportPathOf,
  minimapFilePathOf,
  minimapHasFixedOffsetOf,
  minimapLevelOf,
  minimapMarkerOf,
  minimapMarkerRotationOf,
  minimapOffsetOf,
  minimapOffsetsTextOf,
  parseMinimapOffsetsOf,
  realLevelOf,
} from '../../../../../src/editor/modules/level/minimap/minimap.ts'

/**
 * A polygon with the coordinates of the test.
 *
 * @param points The X and Z coordinates of the corners.
 *
 * @returns The polygon, with the fields the bounds read.
 */
function polygonOf(points: ReadonlyArray<{ readonly x: number; readonly z: number }>): ArxPolygon {
  return {
    vertices: points.map((point) => {
      return { x: point.x, y: 0, z: point.z }
    }),
  } as unknown as ArxPolygon
}

/**
 * Builds a `mini_offsets.ini` text with 29 lines.
 *
 * @param entries The lines to override, by their place.
 *
 * @returns The text of the file.
 */
function offsetsTextOf(entries: Readonly<Record<number, string>>): string {
  return Array.from({ length: 29 }, (_, index) => {
    return entries[index] ?? `Level${index} 0 0`
  }).join('\n')
}

void describe('realLevelOf', () => {
  void it('follows ARX_LEVELS_GetRealNum', () => {
    const cases: Readonly<Record<number, number>> = {
      0: 0,
      1: 1,
      2: 2,
      3: 3,
      4: 4,
      5: 5,
      6: 6,
      7: 7,
      8: 0,
      11: 0,
      12: 0,
      13: 1,
      14: 1,
      15: 2,
      16: 3,
      17: 3,
      18: 4,
      19: 4,
      21: 5,
      22: 6,
      23: 7,
      9: 9,
      10: 10,
      24: 24,
      28: 28,
    }

    const actual: Record<number, number> = {}

    for (const level of Object.keys(cases)) {
      actual[Number(level)] = realLevelOf(Number(level))
    }

    assert.deepEqual(actual, cases)
    assert.equal(realLevelOf(-1), -1)
  })
})

void describe('the paths of the minimap', () => {
  void it('points the game source at the real level and the level source at the level itself', () => {
    assert.equal(minimapLevelOf(8, 'game'), 0)
    assert.equal(minimapLevelOf(8, 'level'), 8)
    assert.equal(minimapFilePathOf(8, 'game'), 'graph/levels/level0/map.bmp')
    assert.equal(minimapFilePathOf(8, 'level'), 'graph/levels/level8/map.bmp')
    assert.equal(minimapFilePathOf(24, 'game'), 'graph/levels/level24/map.bmp')
  })

  void it('points the generated source at the map of the real level', () => {
    assert.equal(minimapLevelOf(8, 'generated'), 0)
    assert.equal(minimapFilePathOf(8, 'generated'), 'graph/levels/level0/map.bmp')
    assert.equal(minimapFilePathOf(24, 'generated'), 'graph/levels/level24/map.bmp')
  })

  void it('writes the export to the real level of the exported index', () => {
    assert.equal(minimapExportPathOf(0), 'graph/levels/level0/map.bmp')
    assert.equal(minimapExportPathOf(8), 'graph/levels/level0/map.bmp')
    assert.equal(minimapExportPathOf(13), 'graph/levels/level1/map.bmp')
    assert.equal(minimapExportPathOf(24), 'graph/levels/level24/map.bmp')
  })
})

void describe('the bitmap helpers', () => {
  void it('reads the size of a 24 bit bitmap', () => {
    const bytes = blankBmpOf(5, 3)
    const dataBytes = 16 * 3
    const expectedBytes = 54 + dataBytes

    assert.deepEqual(bmpSizeOf(bytes), { width: 5, height: 3 })
    assert.equal(bytes.byteLength, expectedBytes)
    assert.equal(new Uint16Array(bytes, 0, 1).at(0), 0x4d_42)
    assert.equal(new DataView(bytes).getUint16(28, true), 24)
  })

  void it('rejects bytes that are not a bitmap', () => {
    assert.equal(bmpSizeOf(new ArrayBuffer(0)), undefined)
    assert.equal(bmpSizeOf(new TextEncoder().encode('not a bitmap').buffer), undefined)
  })

  void it('builds a black map with the selected size or the old generator size', () => {
    const source = blankBmpOf(4, 2)

    assert.deepEqual(bmpSizeOf(blankMinimapOf(source)), { width: 4, height: 2 })
    assert.deepEqual(bmpSizeOf(blankMinimapOf(undefined)), {
      width: MINIMAP_BLANK_WIDTH,
      height: MINIMAP_BLANK_HEIGHT,
    })
    assert.equal(
      new Uint8Array(blankMinimapOf(undefined), 54).some((byte) => {
        return byte !== 0
      }),
      false,
    )
  })
})

void describe('the bounds of a level', () => {
  void it('reads the smallest and largest X and Z of the polygons', () => {
    const bounds = boundsOfPolygonsOf([
      polygonOf([
        { x: 100, z: 200 },
        { x: 300, z: 400 },
      ]),
      polygonOf([
        { x: -50, z: 500 },
        { x: 120, z: 250 },
      ]),
    ])

    assert.deepEqual(bounds, { minX: -50, maxX: 300, minZ: 200, maxZ: 500 })
  })

  void it('gives no bounds for an empty level', () => {
    assert.equal(boundsOfPolygonsOf([]), undefined)
  })

  void it('counts only the active corners of a triangle, as the engine does', () => {
    const triangle = {
      vertices: [
        { x: 100, y: 0, z: 100 },
        { x: 200, y: 0, z: 100 },
        { x: 100, y: 0, z: 200 },
        { x: 0, y: 0, z: 0 },
      ],
      flags: 0,
    } as unknown as ArxPolygon
    const quad = {
      vertices: [
        { x: 100, y: 0, z: 100 },
        { x: 200, y: 0, z: 100 },
        { x: 100, y: 0, z: 200 },
        { x: 400, y: 0, z: 500 },
      ],
      flags: ArxPolygonFlags.Quad,
    } as unknown as ArxPolygon

    assert.deepEqual(boundsOfPolygonsOf([triangle]), { minX: 100, maxX: 200, minZ: 100, maxZ: 200 })
    assert.deepEqual(boundsOfPolygonsOf([quad]), { minX: 100, maxX: 400, minZ: 100, maxZ: 500 })
  })
})

void describe('the offsets of the minimap', () => {
  void it('reads the lines of mini_offsets.ini', () => {
    const offsets = parseMinimapOffsetsOf(offsetsTextOf({ 1: 'Level1 1 10', 8: 'Level8 7 -2.5' }))

    assert.equal(offsets.length, 29)
    assert.deepEqual(offsets[0], { x: 0, y: 0 })
    assert.deepEqual(offsets[1], { x: 1, y: 10 })
    assert.deepEqual(offsets[8], { x: 7, y: -2.5 })
    assert.deepEqual(offsets[9], { x: 0, y: 0 })
  })

  void it('keeps the four offsets the engine overrides', () => {
    const offsets = parseMinimapOffsetsOf(
      offsetsTextOf({ 1: 'Level1 1 10', 8: 'Level8 7 -2.5', 14: 'Level14 0 0', 15: 'Level15 0 0' }),
    )

    assert.deepEqual(minimapOffsetOf(0, offsets), { x: 0, y: -0.5 })
    assert.deepEqual(minimapOffsetOf(1, offsets), { x: 0, y: 0 })
    assert.deepEqual(minimapOffsetOf(14, offsets), { x: 130, y: 0 })
    assert.deepEqual(minimapOffsetOf(15, offsets), { x: 31, y: -3.5 })
    assert.deepEqual(minimapOffsetOf(8, offsets), { x: 7, y: -2.5 })
  })

  void it('tells which offsets the engine fixes', () => {
    assert.equal(minimapHasFixedOffsetOf(0), true)
    assert.equal(minimapHasFixedOffsetOf(1), true)
    assert.equal(minimapHasFixedOffsetOf(14), true)
    assert.equal(minimapHasFixedOffsetOf(15), true)
    assert.equal(minimapHasFixedOffsetOf(8), false)
    assert.equal(minimapHasFixedOffsetOf(25), false)
  })

  void it('builds a full offsets file with one level set to zero', () => {
    const base = offsetsTextOf({ 2: 'Level2 0 4', 8: 'Level8 50 20', 12: 'Level12 103 -2.5' })
    const corrected = minimapOffsetsTextOf(base, 8)

    assert.notEqual(corrected, undefined)

    const offsets = parseMinimapOffsetsOf(corrected ?? '')

    assert.deepEqual(offsets[2], { x: 0, y: 4 })
    assert.deepEqual(offsets[8], { x: 0, y: 0 })
    assert.deepEqual(offsets[12], { x: 103, y: -2.5 })
    assert.equal(
      corrected?.split('\n').filter((line) => {
        return line !== ''
      }).length,
      29,
    )
  })

  void it('keeps the fixed levels and the missing lines of the offsets file', () => {
    assert.equal(minimapOffsetsTextOf(offsetsTextOf({}), 0), undefined)
    assert.equal(minimapOffsetsTextOf(offsetsTextOf({}), 1), undefined)
    assert.equal(minimapOffsetsTextOf(offsetsTextOf({}), 14), undefined)
    assert.equal(minimapOffsetsTextOf(offsetsTextOf({}), 15), undefined)
    assert.equal(minimapOffsetsTextOf(offsetsTextOf({}), 29), undefined)
    assert.equal(minimapOffsetsTextOf(offsetsTextOf({}), -1), undefined)

    const short = minimapOffsetsTextOf('Level0 0 0\nLevel1 0 0', 25)

    assert.notEqual(short, undefined)
    assert.equal(parseMinimapOffsetsOf(short ?? '').length, 29)
  })
})

void describe('minimapMarkerOf', () => {
  void it('maps the camera at 4 pixels per meter from the top left corner', () => {
    const marker = minimapMarkerOf({ x: 500, z: 1000 }, { minX: 0, maxX: 1000, minZ: 0, maxZ: 2000 }, { x: 0, y: 0 })

    assert.deepEqual(marker, { x: 20, y: 40 })
  })

  void it('applies the current level offset the way the engine does', () => {
    const marker = minimapMarkerOf({ x: 500, z: 1000 }, { minX: 0, maxX: 1000, minZ: 0, maxZ: 2000 }, { x: 100, y: 50 })

    assert.deepEqual(marker, { x: 280, y: 164 })
  })
})

void describe('minimapMarkerRotationOf', () => {
  void it('turns the arrow to the left for a growing yaw, the way the game does', () => {
    assert.equal(minimapMarkerRotationOf(0), 0)
    assert.equal(minimapMarkerRotationOf(90), 270)
    assert.equal(minimapMarkerRotationOf(270), 90)
    assert.equal(minimapMarkerRotationOf(180), 180)
  })

  void it('wraps a negative or a full yaw into zero to 360', () => {
    assert.equal(minimapMarkerRotationOf(-90), 90)
    assert.equal(minimapMarkerRotationOf(450), 270)
    assert.equal(minimapMarkerRotationOf(360), 0)
    assert.equal(minimapMarkerRotationOf(-720), 0)
  })
})

void describe('the faces the generated minimap leaves out', () => {
  void it('recognizes the alpha texture in any case and under a folder', () => {
    assert.equal(isMinimapHiddenTextureOf('alpha.bmp'), true)
    assert.equal(isMinimapHiddenTextureOf('ALPHA.BMP'), true)
    assert.equal(isMinimapHiddenTextureOf('graph/obj3d/textures/alpha.bmp'), true)
    assert.equal(isMinimapHiddenTextureOf('[stone]_wall.bmp'), false)
    assert.equal(isMinimapHiddenTextureOf(undefined), false)
  })

  void it('keeps the faces in their order and leaves the alpha ones out', () => {
    const first = polygonOf([{ x: 0, z: 0 }])
    const alpha = polygonOf([{ x: 0, z: 0 }])
    const second = polygonOf([{ x: 0, z: 0 }])

    first.textureContainerId = 1
    alpha.textureContainerId = 2
    second.textureContainerId = 3

    const names: Record<number, string> = { 1: 'floor.bmp', 2: 'alpha.bmp', 3: 'wall.bmp' }
    const kept = minimapDrawPolygonsOf([first, alpha, second], (id) => {
      return names[id]
    })

    assert.deepEqual(kept, [first, second])
  })
})
