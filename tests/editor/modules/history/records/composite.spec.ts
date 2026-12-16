import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { fakeLevel } from '../../../../support/historyRecords.ts'
import { commandOf } from '../../../../../src/editor/modules/history/commands.ts'
import { createCompositeRecord } from '../../../../../src/editor/modules/history/records/composite.ts'
import {
  createScaleFacesRecord,
  createTranslateFacesRecord,
} from '../../../../../src/editor/modules/history/records/faces.ts'
import { labelOf } from '../../../../../src/editor/modules/history/records/label.ts'
import { createSetSpawnRecord } from '../../../../../src/editor/modules/history/records/spawn.ts'
import { HISTORY_RECORD_VERSION } from '../../../../../src/editor/modules/history/records/types.ts'

void describe('createCompositeRecord', () => {
  void it('wraps the records of the gesture, and copies the list', () => {
    const records = [createTranslateFacesRecord([0], { x: 1, y: 0, z: 0 })]
    const composite = createCompositeRecord(records)

    assert.equal(composite.version, HISTORY_RECORD_VERSION)
    assert.equal(composite.kind, 'composite')
    assert.deepEqual(composite.records, records)
    assert.notEqual(composite.records, records)
  })
})

void describe('labelOf composite', () => {
  void it('reads the gesture as the transform of the selection', () => {
    const composite = createCompositeRecord([createTranslateFacesRecord([0], { x: 1, y: 0, z: 0 })])

    assert.equal(labelOf(composite), 'Transform the selection')
  })
})

void describe('commandOf composite', () => {
  void it('applies the parts in order, and reverts them in the reverse order', () => {
    const { level, polygons } = fakeLevel(1)
    const first = createTranslateFacesRecord([0], { x: 1, y: 0, z: 0 })
    const second = createScaleFacesRecord([0], { x: 0, y: 0, z: 0 }, { x: 2, y: 1, z: 1 })
    const command = commandOf(createCompositeRecord([first, second]), level)

    assert.notEqual(command, undefined)

    command?.apply()

    // the translate runs first and the scale after it: (0 + 1) * 2 is 2
    assert.equal(polygons[0]?.vertices[0]?.x, 2)

    command?.revert()

    assert.equal(polygons[0]?.vertices[0]?.x, 0)
  })

  void it('applies a face step and a spawn step together', () => {
    const { level, polygons } = fakeLevel(1)
    const face = createTranslateFacesRecord([0], { x: 1, y: 0, z: 0 })
    const spawn = createSetSpawnRecord(
      { position: { x: 0, y: 0, z: 0 }, yaw: 0 },
      { position: { x: 5, y: 0, z: 1 }, yaw: 45 },
    )
    const command = commandOf(createCompositeRecord([face, spawn]), level)

    assert.notEqual(command, undefined)

    command?.apply()

    assert.equal(polygons[0]?.vertices[0]?.x, 1)
    assert.equal(level.player.position.x, 5)
    assert.equal(level.player.orientation.b, 45)

    command?.revert()

    assert.equal(polygons[0]?.vertices[0]?.x, 0)
    assert.equal(level.player.position.x, 0)
    assert.equal(level.player.orientation.b, 0)
  })

  void it('gives no command when one of the parts can not be read', () => {
    const { level } = fakeLevel(1)
    const composite = createCompositeRecord([createTranslateFacesRecord([9], { x: 1, y: 0, z: 0 })])

    assert.equal(commandOf(composite, level), undefined)
  })
})
