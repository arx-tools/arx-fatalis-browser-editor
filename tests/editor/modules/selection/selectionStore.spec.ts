import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import {
  createSelectionStore,
  heldModeOf,
  SPAWN_ITEM,
  selectionModeOf,
  selectionStore,
} from '../../../../src/editor/modules/selection/selectionStore.ts'

beforeEach(() => {
  selectionStore.clear()
})

/**
 * Sorts the indices of a set, so a test can compare the content as a list.
 *
 * @param indices The set to read.
 *
 * @returns The indices in ascending order.
 */
function sorted(indices: ReadonlySet<number>): number[] {
  return [...indices].toSorted((one, other) => {
    return one - other
  })
}

void describe('createSelectionStore', () => {
  void it('starts empty', () => {
    const store = createSelectionStore()

    assert.equal(store.count.value, 0)
    assert.equal(store.faces.value.size, 0)
    assert.equal(store.lights.value.size, 0)
    assert.equal(store.entities.value.size, 0)
    assert.equal(store.spawn.value, false)
    assert.equal(store.entityFocus.value, undefined)
  })

  void it('replaces the whole selection with faces', () => {
    const store = createSelectionStore()

    store.selectMany([{ index: 1, kind: 'light' }, { index: 2, kind: 'entity' }, SPAWN_ITEM], 'replace')
    store.selectFaces([7, 3], 'replace')

    assert.deepEqual(sorted(store.faces.value), [3, 7])
    assert.equal(store.lights.value.size, 0)
    assert.equal(store.entities.value.size, 0)
    assert.equal(store.spawn.value, false)
    assert.equal(store.count.value, 2)
    assert.equal(store.entityFocus.value, undefined)
  })

  void it('adds and removes faces, and keeps the other kinds', () => {
    const store = createSelectionStore()

    store.selectLights([1], 'replace')
    store.selectFaces([4, 5], 'add')
    store.selectFaces([4, 9], 'remove')

    assert.deepEqual(sorted(store.faces.value), [5])
    assert.equal(store.lights.value.size, 1)
    assert.equal(store.count.value, 2)
  })

  void it('counts a quad as one face', () => {
    const store = createSelectionStore()

    store.selectFaces([7], 'replace')

    assert.equal(store.count.value, 1)
  })

  void it('replaces the face set, so a watcher sees the change', () => {
    const store = createSelectionStore()
    const before = store.faces.value

    store.selectFaces([2], 'add')

    assert.notEqual(store.faces.value, before)
    assert.equal(store.count.value, 1)
  })

  void it('replaces the whole selection with lights, and adds and removes them', () => {
    const store = createSelectionStore()

    store.selectMany([{ index: 5, kind: 'face' }, { index: 2, kind: 'entity' }, SPAWN_ITEM], 'replace')
    store.selectLights([3], 'replace')

    assert.deepEqual([...store.lights.value], [3])
    assert.equal(store.faces.value.size, 0)
    assert.equal(store.entities.value.size, 0)
    assert.equal(store.spawn.value, false)
    assert.equal(store.entityFocus.value, undefined)

    store.selectLights([4, 3], 'add')
    store.selectLights([3, 9], 'remove')

    assert.deepEqual(sorted(store.lights.value), [4])
  })

  void it('selects entities as a set, and follows the focus of it', () => {
    const store = createSelectionStore()

    store.selectEntities([1, 2], 'replace')
    assert.deepEqual(sorted(store.entities.value), [1, 2])
    assert.equal(store.entityFocus.value, 2)

    store.selectEntities([2, 3], 'add')
    assert.deepEqual(sorted(store.entities.value), [1, 2, 3])
    assert.equal(store.entityFocus.value, 3)

    store.selectEntities([1, 3], 'remove')
    assert.deepEqual(sorted(store.entities.value), [2])
    assert.equal(store.entityFocus.value, 2)

    store.selectEntities([2], 'remove')
    assert.equal(store.entities.value.size, 0)
    assert.equal(store.entityFocus.value, undefined)
  })

  void it('replaces the whole selection with entities, and keeps the other kinds on an add or a remove', () => {
    const store = createSelectionStore()

    store.selectFaces([8], 'replace')
    store.selectMany([{ index: 3, kind: 'light' }], 'add')
    store.selectEntities([6], 'replace')

    assert.deepEqual([...store.entities.value], [6])
    assert.equal(store.faces.value.size, 0)
    assert.equal(store.lights.value.size, 0)
    assert.equal(store.spawn.value, false)
    assert.equal(store.entityFocus.value, 6)

    store.selectFaces([9], 'add')
    store.selectLights([2], 'add')
    store.selectEntities([7], 'add')

    assert.deepEqual([...store.entities.value], [6, 7])
    assert.equal(store.faces.value.size, 1)
    assert.equal(store.lights.value.size, 1)
    assert.equal(store.entityFocus.value, 7)

    store.selectEntities([7], 'remove')

    assert.deepEqual([...store.entities.value], [6])
    assert.equal(store.entityFocus.value, 6)
  })

  void it('selects a mix of kinds with selectMany, in all three modes', () => {
    const store = createSelectionStore()

    store.selectMany(
      [
        { index: 1, kind: 'face' },
        { index: 2, kind: 'light' },
      ],
      'replace',
    )
    store.selectMany(
      [{ index: 1, kind: 'face' }, { index: 1, kind: 'face' }, { index: 3, kind: 'entity' }, SPAWN_ITEM],
      'replace',
    )

    assert.deepEqual(sorted(store.faces.value), [1])
    assert.deepEqual(sorted(store.lights.value), [])
    assert.deepEqual(sorted(store.entities.value), [3])
    assert.equal(store.spawn.value, true)
    assert.equal(store.entityFocus.value, 3)
    assert.equal(store.count.value, 3)

    store.selectMany(
      [
        { index: 4, kind: 'face' },
        { index: 2, kind: 'light' },
        { index: 3, kind: 'entity' },
      ],
      'add',
    )

    assert.deepEqual(sorted(store.faces.value), [1, 4])
    assert.deepEqual(sorted(store.lights.value), [2])
    assert.deepEqual(sorted(store.entities.value), [3])
    assert.equal(store.spawn.value, true)
    assert.equal(store.entityFocus.value, 3)
    assert.equal(store.count.value, 5)

    store.selectMany(
      [{ index: 1, kind: 'face' }, { index: 2, kind: 'light' }, { index: 3, kind: 'entity' }, SPAWN_ITEM],
      'remove',
    )

    assert.deepEqual(sorted(store.faces.value), [4])
    assert.equal(store.lights.value.size, 0)
    assert.equal(store.entities.value.size, 0)
    assert.equal(store.spawn.value, false)
    assert.equal(store.entityFocus.value, undefined)
    assert.equal(store.count.value, 1)
  })

  void it('selects and drops the spawn alone with selectMany', () => {
    const store = createSelectionStore()

    store.selectMany([SPAWN_ITEM], 'add')
    assert.equal(store.spawn.value, true)
    assert.equal(store.count.value, 1)

    store.selectMany([SPAWN_ITEM], 'remove')
    assert.equal(store.spawn.value, false)
    assert.equal(store.count.value, 0)
  })

  void it('keeps the focus of the entities on a remove that leaves it selected', () => {
    const store = createSelectionStore()

    store.selectEntities([1, 2, 3], 'replace')
    store.selectMany([{ index: 1, kind: 'entity' }], 'remove')

    assert.equal(store.entityFocus.value, 3)
  })

  void it('drops the focus when a replace has no entities', () => {
    const store = createSelectionStore()

    store.selectEntities([4], 'replace')
    store.selectMany([{ index: 1, kind: 'face' }], 'replace')

    assert.equal(store.entities.value.size, 0)
    assert.equal(store.entityFocus.value, undefined)
  })

  void it('adds a single face with selectMany, and leaves the other kinds alone', () => {
    const store = createSelectionStore()

    store.selectLights([2], 'replace')
    store.selectMany([{ index: 1, kind: 'face' }], 'add')

    assert.deepEqual([...store.faces.value], [1])
    assert.deepEqual([...store.lights.value], [2])
    assert.equal(store.count.value, 2)
  })

  void it('empties the whole selection', () => {
    const store = createSelectionStore()

    store.selectMany(
      [{ index: 1, kind: 'face' }, { index: 2, kind: 'light' }, { index: 3, kind: 'entity' }, SPAWN_ITEM],
      'replace',
    )
    store.clear()

    assert.equal(store.count.value, 0)
    assert.equal(store.faces.value.size, 0)
    assert.equal(store.lights.value.size, 0)
    assert.equal(store.entities.value.size, 0)
    assert.equal(store.spawn.value, false)
    assert.equal(store.entityFocus.value, undefined)
  })

  void it('empties only the faces', () => {
    const store = createSelectionStore()

    store.selectMany(
      [{ index: 1, kind: 'face' }, { index: 2, kind: 'light' }, { index: 3, kind: 'entity' }, SPAWN_ITEM],
      'replace',
    )
    store.clearFaces()

    assert.equal(store.faces.value.size, 0)
    assert.deepEqual([...store.lights.value], [2])
    assert.deepEqual([...store.entities.value], [3])
    assert.equal(store.spawn.value, true)
    assert.equal(store.entityFocus.value, 3)
  })

  void it('empties only the lights', () => {
    const store = createSelectionStore()

    store.selectMany(
      [
        { index: 1, kind: 'face' },
        { index: 2, kind: 'light' },
        { index: 3, kind: 'entity' },
      ],
      'replace',
    )
    store.clearLights()

    assert.equal(store.lights.value.size, 0)
    assert.deepEqual([...store.faces.value], [1])
    assert.deepEqual([...store.entities.value], [3])
    assert.equal(store.entityFocus.value, 3)
  })

  void it('empties only the entities, and their focus', () => {
    const store = createSelectionStore()

    store.selectMany(
      [
        { index: 1, kind: 'face' },
        { index: 2, kind: 'light' },
        { index: 3, kind: 'entity' },
      ],
      'replace',
    )
    store.clearEntities()

    assert.equal(store.entities.value.size, 0)
    assert.equal(store.entityFocus.value, undefined)
    assert.deepEqual([...store.faces.value], [1])
    assert.deepEqual([...store.lights.value], [2])
  })
})

void describe('selectionModeOf', () => {
  void it('starts a new selection on a plain click', () => {
    assert.equal(selectionModeOf({ ctrlKey: false, metaKey: false, shiftKey: false }), 'replace')
  })

  void it('adds on shift', () => {
    assert.equal(selectionModeOf({ ctrlKey: false, metaKey: false, shiftKey: true }), 'add')
  })

  void it('removes on ctrl, and on meta too', () => {
    assert.equal(selectionModeOf({ ctrlKey: true, metaKey: false, shiftKey: false }), 'remove')
    assert.equal(selectionModeOf({ ctrlKey: false, metaKey: true, shiftKey: false }), 'remove')
  })

  void it('lets ctrl win over shift', () => {
    assert.equal(selectionModeOf({ ctrlKey: true, metaKey: false, shiftKey: true }), 'remove')
  })
})

void describe('heldModeOf', () => {
  void it('reads the mode of the keys the view holds', () => {
    assert.equal(heldModeOf(false, { ctrl: false, meta: false, shift: false }), 'replace')
    assert.equal(heldModeOf(false, { ctrl: true, meta: false, shift: false }), 'remove')
    assert.equal(heldModeOf(false, { ctrl: false, meta: true, shift: false }), 'remove')
    assert.equal(heldModeOf(false, { ctrl: false, meta: false, shift: true }), 'add')
  })

  void it('leaves the keys of a text field to the field', () => {
    // the `.rooms` editor of the source, a script field or an input: the ctrl is a key of the text there, and the
    // phantom outline of the crosshair keeps the color of a plain click (2026-12-12, the owner)
    assert.equal(heldModeOf(true, { ctrl: true, meta: false, shift: false }), 'replace')
    assert.equal(heldModeOf(true, { ctrl: false, meta: true, shift: false }), 'replace')
    assert.equal(heldModeOf(true, { ctrl: true, meta: false, shift: true }), 'replace')
  })
})
