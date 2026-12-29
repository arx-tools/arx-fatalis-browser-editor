import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { ArxMap } from '../../../../src/generator/ArxMap.ts'
import type { CameraPose } from '../../../../src/editor/components/widgets/camera/cameraPose.ts'
import {
  CROSSHAIR_FALLBACK_DISTANCE,
  crosshairPlacementOf,
} from '../../../../src/editor/modules/crosshair/crosshairPlacement.ts'

/**
 * A level of the test with a scene position.
 *
 * @returns The level.
 */
function mapOf(): ArxMap {
  return { scenePosition: { x: 100, y: 0, z: 50 } } as unknown as ArxMap
}

void describe('crosshairPlacementOf', () => {
  void it('takes the scene position off the point of the crosshair', () => {
    const position = crosshairPlacementOf(mapOf(), { x: 120, y: 10, z: 80 }, undefined)

    assert.deepEqual(position, { x: 20, y: 10, z: 30 })
  })

  void it('lands in front of the camera when the crosshair is on no terrain', () => {
    const pose: CameraPose = {
      position: { x: 150, y: 20, z: 80 },
      angle: { pitch: 0, yaw: 0 },
    }
    const position = crosshairPlacementOf(mapOf(), undefined, pose)

    assert.deepEqual(position, {
      x: 50,
      y: 20,
      z: 30 + CROSSHAIR_FALLBACK_DISTANCE,
    })
  })

  void it('goes to the origin when there is neither a point nor a camera', () => {
    assert.deepEqual(crosshairPlacementOf(mapOf(), undefined, undefined), { x: 0, y: 0, z: 0 })
  })
})
