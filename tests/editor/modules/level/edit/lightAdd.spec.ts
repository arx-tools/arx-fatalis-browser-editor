import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ArxLightFlags, type ArxLight } from 'arx-convert/types'
import {
  NEW_LIGHT_FALL_END,
  NEW_LIGHT_FALL_START,
  NEW_LIGHT_INTENSITY,
  copiedLightOf,
  newLightOf,
} from '../../../../../src/editor/modules/level/edit/lightAdd.ts'

/**
 * A light of the test.
 *
 * @returns A light with all fields filled.
 */
function light(): ArxLight {
  return {
    position: { x: 1, y: 2, z: 3 },
    color: { r: 10, g: 20, b: 30, a: 255 },
    fallStart: 100,
    fallEnd: 200,
    intensity: 1,
    exFlicker: { r: 40, g: 50, b: 60, a: 255 },
    exRadius: 1,
    exFrequency: 2,
    exSize: 3,
    exSpeed: 4,
    exFlareSize: 5,
    flags: ArxLightFlags.SemiDynamic,
  }
}

void describe('newLightOf', () => {
  void it('makes a warm light with a falloff, the default brightness and no flag', () => {
    const position = { x: 1, y: 2, z: 3 }
    const created = newLightOf(position)

    assert.notEqual(created.position, position)
    assert.deepEqual(created.position, position)
    assert.deepEqual(created.color, { r: 255, g: 230, b: 190, a: 255 })
    assert.equal(created.fallStart, NEW_LIGHT_FALL_START)
    assert.equal(created.fallEnd, NEW_LIGHT_FALL_END)
    assert.equal(created.intensity, NEW_LIGHT_INTENSITY)
    assert.equal(created.flags, ArxLightFlags.None)
    assert.deepEqual(created.exFlicker, { r: 0, g: 0, b: 0, a: 255 })
  })
})

void describe('copiedLightOf', () => {
  void it('copies the fields to the place of the crosshair, without sharing the vectors', () => {
    const source = light()
    const copy = copiedLightOf(source, { x: 7, y: 8, z: 9 })

    assert.deepEqual(copy.position, { x: 7, y: 8, z: 9 })
    assert.deepEqual(copy.color, source.color)
    assert.deepEqual(copy.exFlicker, source.exFlicker)
    assert.equal(copy.intensity, source.intensity)
    assert.equal(copy.flags, source.flags)
    assert.notEqual(copy.position, source.position)
    assert.notEqual(copy.color, source.color)
    assert.notEqual(copy.exFlicker, source.exFlicker)
    assert.deepEqual(source.position, { x: 1, y: 2, z: 3 })
  })
})
