import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { commandOf } from '../../../../src/editor/modules/history/commands.ts'
import { createCsgFacesRecord } from '../../../../src/editor/modules/history/records/csg.ts'
import { labelOf } from '../../../../src/editor/modules/history/records/label.ts'
import { HISTORY_RECORD_VERSION } from '../../../../src/editor/modules/history/records/types.ts'
import { fakeLevel, triangle } from '../../../support/historyRecords.ts'

/**
 * Each corner gets a different value in the red channel: 10, 20 and 30.
 *
 * @returns Three entries, one for each corner.
 */
function colorsOfTriangle(): Array<{ r: number; g: number; b: number; a: number }> {
  return [
    { r: 10, g: 0, b: 0, a: 255 },
    { r: 20, g: 0, b: 0, a: 255 },
    { r: 30, g: 0, b: 0, a: 255 },
  ]
}

void describe('createCsgFacesRecord', () => {
  void it('writes the operation and the sorted, unique source faces', () => {
    const record = createCsgFacesRecord('subtract', [4, 1, 4], [triangle(9)], colorsOfTriangle())

    assert.equal(record.version, HISTORY_RECORD_VERSION)
    assert.equal(record.kind, 'csgFaces')
    assert.equal(record.operation, 'subtract')
    assert.deepEqual(record.faces, [1, 4])
  })

  void it('copies the result faces and their colors', () => {
    const polygon = triangle(9)
    const colors = colorsOfTriangle()
    const record = createCsgFacesRecord('union', [0], [polygon], colors)

    polygon.vertices[0].x = 42
    colors[0].r = 0

    assert.equal(record.polygons[0]?.vertices[0].x, 9)
    assert.equal(record.colors[0]?.r, 10)
  })

  void it('names the four operations in the caption', () => {
    const result = [triangle(9)]
    const colors = colorsOfTriangle()

    assert.equal(labelOf(createCsgFacesRecord('union', [0], result, colors)), 'Union the volumes')
    assert.equal(
      labelOf(createCsgFacesRecord('subtract', [0], result, colors)),
      'Subtract the second volume from the first',
    )
    assert.equal(
      labelOf(createCsgFacesRecord('intersect', [0], result, colors)),
      'Keep the intersection of the volumes',
    )
    assert.equal(labelOf(createCsgFacesRecord('exclusion', [0], result, colors)), 'Exclude the overlapping part')
  })
})

void describe('the CSG command', () => {
  void it('takes the sources out, puts the result and its colors in, and puts the sources back on undo', () => {
    const { level, polygons, lighting } = fakeLevel(2)
    const source = polygons[0]
    const kept = polygons[1]
    const record = createCsgFacesRecord('union', [0], [triangle(9)], colorsOfTriangle())
    const command = commandOf(record, level)

    assert.notEqual(command, undefined)

    command?.apply()

    assert.equal(polygons.length, 2)
    assert.equal(polygons[0], kept)
    assert.equal(polygons.at(-1)?.area, 9)
    assert.equal(lighting.length, 4)
    assert.deepEqual(
      polygons.at(-1)?.vertices.map((vertex) => {
        return vertex.llfColorIdx
      }),
      [1, 2, 3, 1],
    )

    command?.revert()

    assert.deepEqual([...polygons], [source, kept])
    assert.equal(lighting.length, 1)
  })

  void it('gives no command when a source face is not in the level', () => {
    const { level } = fakeLevel(1)
    const record = createCsgFacesRecord('union', [3], [triangle(9)], colorsOfTriangle())

    assert.equal(commandOf(record, level), undefined)
  })
})
