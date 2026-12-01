import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { Scene, type LineSegments } from 'three'
import type { ArxFog } from 'arx-convert/types'
import { createFogOverlay } from '../../../../../src/editor/components/widgets/shared/fogOverlay.ts'

/**
 * A fog of the DLF at the origin.
 *
 * @returns The fog the overlay reads.
 */
function fogOf(): ArxFog {
  return {
    position: { x: 0, y: 0, z: 0 },
    color: { r: 69, g: 86, b: 70, a: 1 },
    size: 80,
    special: 0,
    scale: 1,
    move: { x: 1, y: 0, z: 0 },
    orientation: { a: 0, b: 0, g: 0 },
    speed: 1,
    rotateSpeed: 0.001,
    toLive: 6400,
    frequency: 17,
  }
}

void describe('createFogOverlay', () => {
  void it('draws a sphere and an outline for every fog, and starts hidden', () => {
    const scene = new Scene()
    const overlay = createFogOverlay(scene, [fogOf(), fogOf()])

    assert.equal(overlay.count, 2)
    assert.equal(scene.children.length, 1)

    const [group] = scene.children

    assert.equal(group?.visible, false)
    // one line of the three great circles of every fog
    assert.equal(group?.children.length, 1)
    assert.equal((group?.children[0] as LineSegments).geometry.getAttribute('position').count, 1536)

    overlay.setVisible(true)

    assert.equal(group?.visible, true)
    overlay.dispose()
    assert.equal(scene.children.length, 0)
  })
})
