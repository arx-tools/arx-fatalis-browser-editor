import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { fakeLevel, light } from '../../../../support/historyRecords.ts'
import { commandOf } from '../../../../../src/editor/modules/history/commands.ts'
import { createDeleteSelectionRecord } from '../../../../../src/editor/modules/history/records/deleteSelection.ts'
import { labelOf } from '../../../../../src/editor/modules/history/records/label.ts'

void describe('createDeleteSelectionRecord', () => {
  void it('keeps the record of one kind, and its caption', () => {
    const { level } = fakeLevel(2, 0)
    const record = createDeleteSelectionRecord(level, { entities: [], faces: [0], lights: [] })

    if (record === undefined) {
      throw new Error('the face of the selection left no record')
    }

    assert.equal(record.kind, 'deleteFaces')
    assert.equal(labelOf(record), 'Delete 1 face(s)')
  })

  void it('wraps the faces, the lights and the entities into one composite step', () => {
    const { entities, level, lights, polygons } = fakeLevel(2, 2)

    lights.push(light(), light())

    const record = createDeleteSelectionRecord(level, {
      entities: [0, 1],
      faces: [1, 0, 9],
      lights: [1, 0],
    })

    if (record?.kind !== 'composite') {
      throw new Error('the mixed selection left no composite record')
    }

    assert.deepEqual(
      record.records.map((part) => {
        return part.kind
      }),
      ['deleteFaces', 'deleteLights', 'deleteEntities'],
    )
    assert.equal(labelOf(record), 'Delete the selection')

    const command = commandOf(record, level)

    if (command === undefined) {
      throw new Error('the composite delete has no command')
    }

    command.apply()
    assert.equal(polygons.length, 0)
    assert.equal(lights.length, 0)
    assert.equal(entities.length, 0)

    command.revert()
    assert.equal(polygons.length, 2)
    assert.equal(lights.length, 2)
    assert.equal(entities.length, 2)
  })

  void it('leaves a missing index out, and gives nothing for a stale selection', () => {
    const { level } = fakeLevel(1, 1)
    const partial = createDeleteSelectionRecord(level, {
      entities: [7],
      faces: [0, 7],
      lights: [7],
    })

    assert.equal(partial?.kind, 'deleteFaces')
    assert.equal(
      createDeleteSelectionRecord(level, {
        entities: [7],
        faces: [7],
        lights: [7],
      }),
      undefined,
    )
  })
})
