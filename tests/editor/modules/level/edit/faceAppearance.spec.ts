import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ArxPolygonFlags } from 'arx-convert/types'
import { flagsOfBlend } from '../../../../../src/editor/modules/level/edit/faceAppearance.ts'

void describe('flagsOfBlend', () => {
  void it('sets and clears the Transparent bit with the blend mode', () => {
    assert.equal(flagsOfBlend(ArxPolygonFlags.None, 'alpha'), ArxPolygonFlags.Transparent)
    assert.equal(flagsOfBlend(ArxPolygonFlags.Transparent, 'opaque'), ArxPolygonFlags.None)
  })
})
