import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'
import type { ArxMap } from '../../../../../src/generator/ArxMap.ts'
import { history } from '../../../../../src/editor/modules/history/history.ts'
import { deleteSelectedItems } from '../../../../../src/editor/modules/level/edit/editing.ts'
import { levelStore } from '../../../../../src/editor/modules/level/edit/levelStore.ts'
import { selectionStore } from '../../../../../src/editor/modules/selection/selectionStore.ts'
import { fakeLevel } from '../../../../support/historyRecords.ts'

void describe('deleteSelectedItems', () => {
  after(() => {
    history.clear()
    selectionStore.clear()
    levelStore.map.value = undefined
  })

  void it('takes the picked faces and entities, and drops the spawn from the selection as well', () => {
    const { entities, level, polygons } = fakeLevel(2, 2)

    levelStore.map.value = level as unknown as ArxMap
    selectionStore.selectMany(
      [
        { index: 0, kind: 'face' },
        { index: 0, kind: 'entity' },
        { index: 0, kind: 'spawn' },
      ],
      'replace',
    )

    deleteSelectedItems()

    assert.equal(polygons.length, 1)
    assert.equal(entities.length, 1)
    assert.equal(selectionStore.count.value, 0)
    assert.equal(selectionStore.spawn.value, false)
  })

  void it('empties a selection that holds only the spawn', () => {
    const { level } = fakeLevel(1, 0)

    levelStore.map.value = level as unknown as ArxMap
    selectionStore.selectMany([{ index: 0, kind: 'spawn' }], 'replace')

    deleteSelectedItems()

    assert.equal(selectionStore.count.value, 0)
    assert.equal(selectionStore.spawn.value, false)
  })
})
