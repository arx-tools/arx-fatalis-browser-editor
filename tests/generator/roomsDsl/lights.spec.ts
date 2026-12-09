import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { mergeLightsOf } from '../../../src/generator/roomsDsl/lights.ts'
import { light } from '../../support/historyRecords.ts'

void describe('mergeLightsOf', () => {
  void it('keeps the light of the level that stands on the place of the source light', () => {
    const source = [light({ position: { x: 10, y: 0, z: 10 } })]
    const existing = [light({ position: { x: 10, y: 0, z: 10 }, intensity: 2.5, fallStart: 42 })]

    const merged = mergeLightsOf(source, existing)

    assert.equal(merged.length, 1)
    assert.equal(merged[0], existing[0])
  })

  void it('keeps a light the level moved, by the place of it in the list', () => {
    const source = [light({ position: { x: 10, y: 0, z: 10 } })]
    const existing = [light({ position: { x: 60, y: 0, z: 10 }, intensity: 0.5 })]

    const merged = mergeLightsOf(source, existing)

    assert.deepEqual(merged, [existing[0]])
  })

  void it('adds a light the source has and the level does not', () => {
    const source = [light({ position: { x: 10, y: 0, z: 10 } }), light({ position: { x: 90, y: 0, z: 10 } })]
    const existing = [light({ position: { x: 10, y: 0, z: 10 }, intensity: 2.5 })]

    const merged = mergeLightsOf(source, existing)

    assert.equal(merged.length, 2)
    assert.equal(merged[0], existing[0])
    assert.deepEqual(merged[1], source[1])
  })

  void it('takes the light out that the source no longer has', () => {
    const source = [light({ position: { x: 10, y: 0, z: 10 } })]
    const existing = [light({ position: { x: 10, y: 0, z: 10 } }), light({ position: { x: 90, y: 0, z: 10 } })]

    const merged = mergeLightsOf(source, existing)

    assert.deepEqual(merged, [existing[0]])
  })

  void it('follows the order of the source, and takes the values with the place', () => {
    const source = [light({ position: { x: 90, y: 0, z: 10 } }), light({ position: { x: 10, y: 0, z: 10 } })]
    const existing = [
      light({ position: { x: 10, y: 0, z: 10 }, intensity: 2 }),
      light({ position: { x: 90, y: 0, z: 10 }, intensity: 3 }),
    ]

    const merged = mergeLightsOf(source, existing)

    assert.deepEqual(merged, [existing[1], existing[0]])
  })

  void it('reads a source without a light as a level without one', () => {
    assert.deepEqual(mergeLightsOf([], [light()]), [])
    assert.deepEqual(mergeLightsOf([], []), [])
  })
})
