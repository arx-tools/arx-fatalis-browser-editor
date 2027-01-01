import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createLightHoverStore, hoveredLightOf } from '../../../../src/editor/modules/selection/lightHoverStore.ts'

void describe('createLightHoverStore', () => {
  void it('starts with no light of the view and no light of the inspector', () => {
    const store = createLightHoverStore()

    assert.equal(store.light.value, undefined)
    assert.equal(store.inspector.value, undefined)
  })

  void it('keeps the light of the view and the light of the inspector apart', () => {
    const store = createLightHoverStore()

    store.set(3)
    store.setInspector(7)

    assert.equal(store.light.value, 3)
    assert.equal(store.inspector.value, 7)

    store.set(undefined)
    assert.equal(store.light.value, undefined)
    assert.equal(store.inspector.value, 7)

    store.setInspector(undefined)
    assert.equal(store.inspector.value, undefined)
  })

  void it('gives the inspector hover precedence over the crosshair hover', () => {
    const store = createLightHoverStore()

    store.set(3)
    assert.equal(hoveredLightOf(store), 3)

    store.setInspector(7)
    assert.equal(hoveredLightOf(store), 7)

    store.setInspector(undefined)
    assert.equal(hoveredLightOf(store), 3)
  })
})
