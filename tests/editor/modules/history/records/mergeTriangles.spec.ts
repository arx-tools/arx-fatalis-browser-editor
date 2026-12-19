import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ArxPolygonFlags } from 'arx-convert/types'
import { fakeLevel, triangle } from '../../../../support/historyRecords.ts'
import { commandOf } from '../../../../../src/editor/modules/history/commands.ts'
import { createMergeTrianglesRecord } from '../../../../../src/editor/modules/history/records/mergeTriangles.ts'

void describe('createMergeTrianglesRecord', () => {
  void it('sorts the two faces and copies the quad', () => {
    const quad = { ...triangle(1), flags: ArxPolygonFlags.Quad }
    const record = createMergeTrianglesRecord([9, 3], quad)

    quad.vertices[0].x = 99

    assert.deepEqual(record.faces, [3, 9])
    assert.equal(record.polygon.vertices[0].x, 1)
  })
})

void describe('commandOf a triangle merge', () => {
  void it('puts the quad in the place of the two triangles, and the undo puts them back', () => {
    const { level, polygons } = fakeLevel(2)
    const record = createMergeTrianglesRecord([0, 1], { ...triangle(1), flags: ArxPolygonFlags.Quad })
    const command = commandOf(record, level)

    command?.apply()
    assert.equal(polygons.length, 1)
    assert.equal(polygons[0]?.flags, ArxPolygonFlags.Quad)

    command?.revert()
    assert.equal(polygons.length, 2)
    assert.equal(polygons[0]?.area, 0)
    assert.equal(polygons[1]?.area, 1)
  })
})
