import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createBlankLevelFiles, FLAT_PRESET } from '../../../../src/editor/modules/level/blankLevel.ts'
import { compileRooms } from '../../../../src/generator/roomsDsl/compile.ts'
import { ArxMap } from '../../../../src/generator/ArxMap.ts'
import { Settings } from '../../../../src/generator/Settings.ts'
import { expandFacesToModelFacesOf } from '../../../../src/editor/modules/selection/modelFaceExpansion.ts'

/**
 * Builds a flat level with its source model.
 *
 * @returns The map, with the one large model face of the floor.
 */
function flatMapWithModel(): ArxMap {
  const files = createBlankLevelFiles(FLAT_PRESET)
  const map = new ArxMap(files.dlf, files.fts, files.llf, { settings: new Settings({ seed: '1' }) })
  const level = compileRooms(FLAT_PRESET.source, {
    origin: map.scenePosition,
    tileSize: 100,
    tiledUvs: 'per-square',
  })

  map.setModelPolygons(level.modelPolygons)

  return map
}

void describe('expandFacesToModelFacesOf', () => {
  void it('expands one selected tile to the whole model face', () => {
    const map = flatMapWithModel()
    const expanded = expandFacesToModelFacesOf(map, new Set([0]))

    assert.notStrictEqual(expanded, undefined)
    assert.equal(expanded?.size, 121)
    assert.equal(expanded?.has(0), true)
    assert.equal(expanded?.has(120), true)
  })

  void it('adds nothing when every tile of the model face is already selected', () => {
    const map = flatMapWithModel()
    const all = new Set(
      Array.from({ length: 121 }, (_, index) => {
        return index
      }),
    )

    assert.equal(expandFacesToModelFacesOf(map, all), undefined)
  })

  void it('adds nothing to a level without a model face', () => {
    const files = createBlankLevelFiles(FLAT_PRESET)
    const map = new ArxMap(files.dlf, files.fts, files.llf, { settings: new Settings({ seed: '1' }) })

    assert.equal(expandFacesToModelFacesOf(map, new Set([0])), undefined)
  })
})
