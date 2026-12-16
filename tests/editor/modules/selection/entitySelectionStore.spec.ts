import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { isPlayerSelected } from '../../../../src/editor/modules/level/entities/playerSpawn.ts'
import { createEntitySelectionStore } from '../../../../src/editor/modules/selection/entitySelectionStore.ts'

void describe('createEntitySelectionStore', () => {
  void it('starts with no entity selected', () => {
    const store = createEntitySelectionStore()

    assert.equal(store.entity.value, undefined)
    assert.equal(store.entities.value.size, 0)
  })

  void it('keeps only one entity with select', () => {
    const store = createEntitySelectionStore()

    store.select(3)
    assert.deepEqual([...store.entities.value], [3])
    assert.equal(store.entity.value, 3)

    store.select(7)
    assert.deepEqual([...store.entities.value], [7])
    assert.equal(store.entity.value, 7)

    store.select(undefined)
    assert.equal(store.entities.value.size, 0)
    assert.equal(store.entity.value, undefined)
  })

  void it('replaces the selection with selectMany', () => {
    const store = createEntitySelectionStore()

    store.selectMany([1, 2], 'replace')
    assert.deepEqual(
      [...store.entities.value].toSorted((one, other) => {
        return one - other
      }),
      [1, 2],
    )
    // the focus is the last of the group
    assert.equal(store.entity.value, 2)

    store.selectMany([4], 'replace')
    assert.deepEqual([...store.entities.value], [4])
    assert.equal(store.entity.value, 4)
  })

  void it('adds and removes a group with selectMany, and keeps the focus while it is selected', () => {
    const store = createEntitySelectionStore()

    store.selectMany([1, 2], 'add')
    assert.deepEqual(
      [...store.entities.value].toSorted((one, other) => {
        return one - other
      }),
      [1, 2],
    )
    assert.equal(store.entity.value, 2)

    store.selectMany([2, 3], 'add')
    assert.deepEqual(
      [...store.entities.value].toSorted((one, other) => {
        return one - other
      }),
      [1, 2, 3],
    )
    // an add moves the focus to the last of the group: the author clicked that one last
    assert.equal(store.entity.value, 3)

    store.selectMany([1, 3], 'remove')
    assert.deepEqual([...store.entities.value], [2])
    // the focus went with the group, so it is the first of what is left
    assert.equal(store.entity.value, 2)

    // the focus goes when the group takes it out
    store.selectMany([2], 'remove')
    assert.equal(store.entities.value.size, 0)
    assert.equal(store.entity.value, undefined)
  })

  void it('clears the selection', () => {
    const store = createEntitySelectionStore()

    store.selectMany([1, 2, 3], 'replace')
    store.clear()

    assert.equal(store.entities.value.size, 0)
    assert.equal(store.entity.value, undefined)
  })

  void it('keeps the spawn with an add or a remove, and takes it away with a replace', () => {
    const store = createEntitySelectionStore()

    isPlayerSelected.value = true
    store.selectMany([1], 'add')
    assert.equal(isPlayerSelected.value, true)

    store.selectMany([1], 'remove')
    assert.equal(isPlayerSelected.value, true)

    store.selectMany([2], 'replace')
    assert.equal(isPlayerSelected.value, false)

    isPlayerSelected.value = true
    store.select(3)
    assert.equal(isPlayerSelected.value, false)

    isPlayerSelected.value = false
  })
})
