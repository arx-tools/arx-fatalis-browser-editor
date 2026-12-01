import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { Scene, type Mesh } from 'three'
import type { ArxZone } from 'arx-convert/types'
import { createZoneOverlay } from '../../../../../src/editor/components/widgets/shared/zoneOverlay.ts'

/**
 * A zone of four points on the floor of a level.
 *
 * @param name The label the level stores for the region.
 *
 * @returns The zone the overlay reads.
 */
function zoneOf(name: string): ArxZone {
  return {
    name,
    backgroundColor: { r: 0, g: 0, b: 0, a: 0 },
    drawDistance: 0,
    ambienceMaxVolume: 0,
    height: -1,
    ambience: 'NONE',
    points: [
      { position: { x: 0, y: 0, z: 0 }, type: 0, time: 0 },
      { position: { x: 0, y: 0, z: 100 }, type: 0, time: 0 },
      { position: { x: 100, y: 0, z: 100 }, type: 0, time: 0 },
      { position: { x: 100, y: 0, z: 0 }, type: 0, time: 0 },
    ],
  }
}

void describe('createZoneOverlay', () => {
  void it('draws a fill and an outline for every zone, and starts hidden', () => {
    const scene = new Scene()
    const overlay = createZoneOverlay(scene, [zoneOf('CELL_1'), zoneOf('CELL_2')])

    assert.equal(overlay.count, 2)
    assert.equal(scene.children.length, 1)

    const [group] = scene.children

    assert.equal(group?.visible, false)

    overlay.setVisible(true)

    assert.equal(group?.visible, true)
    overlay.dispose()
    assert.equal(scene.children.length, 0)
  })

  void it('draws a zone with a height as a prism, with its two caps and its walls', () => {
    const scene = new Scene()
    const zone = zoneOf('VOLUME')

    zone.height = 100

    const overlay = createZoneOverlay(scene, [zone])
    const [group] = scene.children
    const [fill] = group?.children ?? []
    const { geometry } = fill as Mesh
    const positions = geometry.getAttribute('position')

    // a quad: two cap triangles on the top, two on the bottom, and two walls for each of the four edges
    assert.equal(overlay.count, 1)
    assert.equal(positions.count, 36)

    let lowest = Number.POSITIVE_INFINITY
    let highest = Number.NEGATIVE_INFINITY

    for (let index = 0; index < positions.count; index = index + 1) {
      lowest = Math.min(lowest, positions.getY(index))
      highest = Math.max(highest, positions.getY(index))
    }

    // the game's positive height grows down its y, which is the positive y in the mirrored space of three
    assert.equal(Math.abs(lowest), 0)
    assert.equal(highest, 100)
    overlay.dispose()
  })

  void it('skips a zone with fewer than three points', () => {
    const scene = new Scene()
    const zone = zoneOf('SHORT')
    const overlay = createZoneOverlay(scene, [{ ...zone, points: zone.points.slice(0, 2) }])

    assert.equal(overlay.count, 0)
    overlay.dispose()
  })
})
