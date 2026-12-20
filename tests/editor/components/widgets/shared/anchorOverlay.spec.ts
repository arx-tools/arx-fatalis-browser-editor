import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { Scene, Vector3, type LineSegments } from 'three'
import { attachAnchorOverlay } from '../../../../../src/editor/components/widgets/shared/anchorOverlay.ts'
import type { GeneratedAnchor } from '../../../../../src/generator/anchor-generator.js'

void describe('attachAnchorOverlay', () => {
  void it('draws one link and a tick for every anchor, and follows the visibility switch', () => {
    const scene = new Scene()
    const overlay = attachAnchorOverlay(scene)
    const anchors: GeneratedAnchor[] = [
      { position: { x: 0, y: 0, z: 0 }, linkedAnchors: [1] },
      { position: { x: 50, y: 0, z: 50 }, linkedAnchors: [0] },
    ]

    overlay.setAnchors(anchors, new Vector3())
    overlay.setVisible(true)

    assert.equal(scene.children.includes(overlay.group), true)

    const [links, ticks] = overlay.group.children as LineSegments[]

    assert.equal(links.geometry.getAttribute('position').count, 2)
    assert.equal(ticks.geometry.getAttribute('position').count, 4)
    assert.equal(ticks.visible, true)

    overlay.setTicksVisible(false)

    assert.equal(links.visible, true)
    assert.equal(ticks.visible, false)

    overlay.setTicksVisible(true)

    assert.equal(ticks.visible, true)

    overlay.setVisible(false)

    assert.equal(scene.children.includes(overlay.group), false)

    overlay.dispose()
  })
})
