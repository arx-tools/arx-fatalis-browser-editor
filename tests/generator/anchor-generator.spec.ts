import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createBlankLevelFiles, FLAT_PRESET } from '../../src/editor/modules/level/blankLevel.ts'
import { ArxMap } from '../../src/generator/ArxMap.ts'
import { Settings } from '../../src/generator/Settings.ts'
import { generateAnchors } from '../../src/generator/anchor-generator.js'

void describe('the anchor grid boundary', () => {
  void it('keeps the Flat Plane on the same 100 unit grid phase at its low edges', () => {
    const files = createBlankLevelFiles(FLAT_PRESET)
    const map = new ArxMap(files.dlf, files.fts, files.llf, { settings: new Settings({ seed: '1' }) })
    const graph = generateAnchors(map.visiblePolygons)
    const xs = [
      ...new Set(
        graph.anchors.map((anchor) => {
          return anchor.position.x
        }),
      ),
    ].toSorted((one, other) => {
      return one - other
    })
    const zs = [
      ...new Set(
        graph.anchors.map((anchor) => {
          return anchor.position.z
        }),
      ),
    ].toSorted((one, other) => {
      return one - other
    })
    const expected = [5500, 5600, 5700, 5800, 5900, 6000, 6100, 6200, 6300, 6400, 6500]

    assert.deepEqual(xs, expected)
    assert.deepEqual(zs, expected)
    assert.equal(graph.anchors.length, expected.length * expected.length)
  })
})
