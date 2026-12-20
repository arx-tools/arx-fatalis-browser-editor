import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import {
  anchorGeometryFingerprintOf,
  anchorGraphOf,
  anchorGraphOfNow,
  clearAnchorGraphCache,
} from '../../../../src/editor/modules/anchors/anchorGraphCache.ts'
import { createBlankLevelFiles, FLAT_PRESET } from '../../../../src/editor/modules/level/blankLevel.ts'
import { ArxMap } from '../../../../src/generator/ArxMap.ts'
import { Settings } from '../../../../src/generator/Settings.ts'

/**
 * Builds the Flat level (an 11×11 floor) as a map.
 *
 * @returns The map, ready to be cached.
 */
function flatMap(): ArxMap {
  const files = createBlankLevelFiles(FLAT_PRESET)

  return new ArxMap(files.dlf, files.fts, files.llf, { settings: new Settings({ seed: '1' }) })
}

beforeEach(() => {
  clearAnchorGraphCache()
})

void describe('the geometry fingerprint', () => {
  void it('ignores the fields the generator does not read, and follows the mesh fields it does', () => {
    const map = flatMap()
    const polygons = map.visiblePolygons
    const polygon = polygons[0]
    const vertex = polygon?.vertices[0]

    if (polygon === undefined || vertex === undefined) {
      throw new Error('The flat level has no face.')
    }

    const before = anchorGeometryFingerprintOf(polygons)

    polygon.room = polygon.room + 1

    assert.equal(anchorGeometryFingerprintOf(polygons), before)

    vertex.x = vertex.x + 10

    assert.notEqual(anchorGeometryFingerprintOf(polygons), before)

    polygon.flags = polygon.flags + 1

    assert.notEqual(anchorGeometryFingerprintOf(polygons), before)
  })
})

void describe('the anchor graph cache', () => {
  void it('reuses the graph of a mode and keeps the modes apart', () => {
    const polygons = flatMap().visiblePolygons
    const keepAll = anchorGraphOfNow(polygons, 'keep-all')
    const connected = anchorGraphOfNow(polygons, 'keep-connected')

    assert.notEqual(connected, keepAll)
    assert.equal(anchorGraphOfNow(polygons, 'keep-all'), keepAll)
    assert.equal(anchorGraphOfNow(polygons, 'keep-connected'), connected)
  })

  void it('keeps the graph while only the room changes, and regenerates when the flags or the mesh change', () => {
    const polygons = flatMap().visiblePolygons
    const polygon = polygons[0]
    const vertex = polygon?.vertices[0]

    if (polygon === undefined || vertex === undefined) {
      throw new Error('The flat level has no face.')
    }

    const first = anchorGraphOfNow(polygons, 'keep-all')

    polygon.room = polygon.room + 1

    assert.equal(anchorGraphOfNow(polygons, 'keep-all'), first)

    polygon.flags = polygon.flags + 1

    const second = anchorGraphOfNow(polygons, 'keep-all')

    assert.notEqual(second, first)

    vertex.x = vertex.x + 10

    assert.notEqual(anchorGraphOfNow(polygons, 'keep-all'), second)
  })

  void it('shares one generation between two callers of the same geometry and mode', async () => {
    const polygons = flatMap().visiblePolygons
    const [first, second] = await Promise.all([
      anchorGraphOf(polygons, 'keep-all'),
      anchorGraphOf(polygons, 'keep-all'),
    ])

    assert.equal(second, first)
    assert.equal(await anchorGraphOf(polygons, 'keep-all'), first)
  })
})
