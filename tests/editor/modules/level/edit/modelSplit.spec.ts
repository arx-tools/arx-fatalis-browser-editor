import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createBlankLevelFiles, FLAT_PRESET } from '../../../../../src/editor/modules/level/blankLevel.ts'
import { compileRooms } from '../../../../../src/generator/roomsDsl/compile.ts'
import { ArxMap } from '../../../../../src/generator/ArxMap.ts'
import { Settings } from '../../../../../src/generator/Settings.ts'
import { commandOf } from '../../../../../src/editor/modules/history/commands.ts'
import { createCompositeRecord } from '../../../../../src/editor/modules/history/records/composite.ts'
import { createDeleteFacesRecord } from '../../../../../src/editor/modules/history/records/faces.ts'
import { createSetUvRecord } from '../../../../../src/editor/modules/history/records/textures.ts'
import {
  faceIndicesOfRecordOf,
  subdivideFacesRecordOfCommandOf,
} from '../../../../../src/editor/modules/level/edit/modelSplit.ts'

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

/**
 * Builds a UV edit of one tile.
 *
 * @param face The face to edit.
 *
 * @returns The step that moves its four corners.
 */
function uvEditOf(face: number): ReturnType<typeof createSetUvRecord> {
  return createSetUvRecord(
    [face],
    [
      { u: 0, v: 0 },
      { u: 0, v: 0 },
      { u: 0, v: 0 },
      { u: 0, v: 0 },
    ],
    [
      { u: 1, v: 1 },
      { u: 1, v: 1 },
      { u: 1, v: 1 },
      { u: 1, v: 1 },
    ],
  )
}

void describe('permanent split of a model face', () => {
  void it('makes the first tile edit a composite with the split, and one undo takes both back', () => {
    const map = flatMapWithModel()
    const edit = uvEditOf(0)
    const split = subdivideFacesRecordOfCommandOf(map, edit)

    assert.notStrictEqual(split, undefined)
    assert.deepEqual(split?.faces, [0])
    assert.equal(split?.before.length, 1)
    assert.equal(split?.after.length, 121)

    if (split === undefined) {
      return
    }

    const composite = commandOf(createCompositeRecord([split, edit]), map)
    assert.notStrictEqual(composite, undefined)

    composite?.apply()
    assert.equal(map.modelPolygons.length, 121)
    assert.equal(map.polygons[0]?.vertices[0]?.u, 1)
    assert.equal(subdivideFacesRecordOfCommandOf(map, uvEditOf(1)), undefined)

    composite?.revert()
    assert.equal(map.modelPolygons.length, 1)
    assert.equal(map.modelPolygons[0]?.area, 1100 * 1100)
    assert.equal(map.polygons[0]?.vertices[0]?.u, 0)
  })

  void it('leaves a tile the edit deletes out of the split model faces', () => {
    const map = flatMapWithModel()
    const deleted = map.polygons[0]
    const edit = createDeleteFacesRecord([0])
    const split = subdivideFacesRecordOfCommandOf(map, edit)

    assert.notStrictEqual(deleted, undefined)
    assert.notStrictEqual(split, undefined)
    assert.equal(split?.after.length, 120)

    if (deleted === undefined || split === undefined) {
      return
    }

    commandOf(createCompositeRecord([split, edit]), map)?.apply()
    assert.equal(map.modelPolygons.length, 120)
    assert.equal(map.modelPolygons.includes(deleted), false)
  })

  void it('reads the faces of a record, also through a composite', () => {
    const composite = createCompositeRecord([uvEditOf(0), uvEditOf(2)])

    assert.deepEqual(faceIndicesOfRecordOf(composite), [0, 2])
  })
})
