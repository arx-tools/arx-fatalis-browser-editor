import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createEntityHoverStore } from '../../../../src/editor/modules/selection/entityHoverStore.ts'

void describe('createEntityHoverStore', () => {
  void it('starts with no entity under the crosshair', () => {
    const store = createEntityHoverStore()

    assert.equal(store.entity.value, undefined)
  })

  void it('keeps the entity the crosshair reports, and drops it', () => {
    const store = createEntityHoverStore()

    store.set(3)
    assert.equal(store.entity.value, 3)

    store.set(7)
    assert.equal(store.entity.value, 7)

    store.set(undefined)
    assert.equal(store.entity.value, undefined)
  })
})
