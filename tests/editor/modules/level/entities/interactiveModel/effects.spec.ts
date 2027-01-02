import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  HALO_WAVE_PERIOD_MS,
  haloThicknessOf,
} from '../../../../../../src/editor/modules/level/entities/interactiveModel/effects.ts'

void describe('haloThicknessOf', () => {
  void it('breathes around the middle size with the period of the engine', () => {
    const middle = haloThicknessOf(0.1, 0)
    const largest = haloThicknessOf(0.1, HALO_WAVE_PERIOD_MS / 4)
    const smallest = haloThicknessOf(0.1, (HALO_WAVE_PERIOD_MS * 3) / 4)

    assert.ok(largest > middle)
    assert.ok(middle > smallest)
    assert.ok(Math.abs(haloThicknessOf(0.1, 0) - haloThicknessOf(0.1, HALO_WAVE_PERIOD_MS)) < 1e-9)
  })
})
