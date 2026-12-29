import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  entityModelsLoad,
  finishEntityModelsLoad,
  reportEntityModelsLoad,
  startEntityModelsLoad,
} from '../../../../../src/editor/modules/level/entities/entityModelsLoad.ts'

void describe('entityModelsLoad', () => {
  void it('is away before and after a load, and reports the progress of the entities', () => {
    assert.strictEqual(entityModelsLoad.value, undefined)

    const token = startEntityModelsLoad(3)

    assert.deepStrictEqual(entityModelsLoad.value, { done: 0, total: 3 })

    reportEntityModelsLoad(token, 2, 3)
    assert.deepStrictEqual(entityModelsLoad.value, { done: 2, total: 3 })

    finishEntityModelsLoad(token)
    assert.strictEqual(entityModelsLoad.value, undefined)
  })

  void it('keeps the progress of the current load when a stale one reports or finishes', () => {
    const stale = startEntityModelsLoad(2)
    const current = startEntityModelsLoad(4)

    reportEntityModelsLoad(stale, 2, 2)
    assert.deepStrictEqual(entityModelsLoad.value, { done: 0, total: 4 })

    reportEntityModelsLoad(current, 1, 4)
    assert.deepStrictEqual(entityModelsLoad.value, { done: 1, total: 4 })

    finishEntityModelsLoad(stale)
    assert.deepStrictEqual(entityModelsLoad.value, { done: 1, total: 4 })

    finishEntityModelsLoad(current)
    assert.strictEqual(entityModelsLoad.value, undefined)
  })
})
