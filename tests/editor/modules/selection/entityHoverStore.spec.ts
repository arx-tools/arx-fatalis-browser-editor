import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createEntityHoverStore, hoveredEntityOf } from '../../../../src/editor/modules/selection/entityHoverStore.ts'

void describe('createEntityHoverStore', () => {
  void it('starts with no entity of the view and no entity of the list', () => {
    const store = createEntityHoverStore()

    assert.equal(store.entity.value, undefined)
    assert.equal(store.inspector.value, undefined)
  })

  void it('keeps the entity of the view and the entity of the list apart', () => {
    const store = createEntityHoverStore()

    store.set(3)
    store.setInspector(7)

    assert.equal(store.entity.value, 3)
    assert.equal(store.inspector.value, 7)

    store.set(undefined)
    assert.equal(store.entity.value, undefined)
    assert.equal(store.inspector.value, 7)

    store.setInspector(undefined)
    assert.equal(store.inspector.value, undefined)
  })

  void it('gives the list hover precedence over the crosshair hover', () => {
    const store = createEntityHoverStore()

    store.set(3)
    assert.equal(hoveredEntityOf(store), 3)

    store.setInspector(7)
    assert.equal(hoveredEntityOf(store), 7)

    store.setInspector(undefined)
    assert.equal(hoveredEntityOf(store), 3)
  })
})
