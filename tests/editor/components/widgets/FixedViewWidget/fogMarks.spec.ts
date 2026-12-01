import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { OrthographicCamera, Vector3 } from 'three'
import type { ArxFog } from 'arx-convert/types'
import { fogCirclesOf, pixelScaleOf } from '../../../../../src/editor/components/widgets/FixedViewWidget/fogMarks.ts'
import type { FogMark } from '../../../../../src/editor/components/widgets/FixedViewWidget/fixedViewLevel.ts'

/**
 * A fog of the DLF with the radius the test asks for.
 *
 * @param size The radius of the debug sphere.
 *
 * @returns The fog the view reads.
 */
function fogOf(size = 80): ArxFog {
  return {
    position: { x: 0, y: 0, z: 0 },
    color: { r: 69, g: 86, b: 70, a: 1 },
    size,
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

/**
 * Builds a fog mark at a place of the meshes.
 *
 * @param x The x of the place.
 * @param y The y of the place.
 * @param z The z of the place.
 * @param size The radius of the fog.
 *
 * @returns The mark the view reads.
 */
function markAt(x: number, y: number, z: number, size = 80): FogMark {
  return { position: new Vector3(x, y, z), fog: fogOf(size) }
}

/**
 * A camera of a fixed view, over a level of a thousand units.
 *
 * @remarks
 * The camera stands on the z axis and looks at the origin, the way the top view does with its own axis: the frame is a
 * thousand units wide and the canvas of the test is square, so the scale of the level is a round number.
 *
 * @returns The camera, ready to project.
 */
function cameraOf(): OrthographicCamera {
  const camera = new OrthographicCamera(-500, 500, 500, -500, 0.1, 2000)

  camera.position.set(0, 0, 1000)
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld()
  camera.updateProjectionMatrix()

  return camera
}

void describe('pixelScaleOf', () => {
  void it('reads the pixels of a unit from the frame of the camera', () => {
    const camera = cameraOf()

    // a thousand units of the level over four hundred pixels
    assert.ok(Math.abs(pixelScaleOf(camera, 400) - 0.4) < 1e-9)
  })

  void it('follows the zoom of the view', () => {
    const camera = cameraOf()

    camera.zoom = 2

    // the visible part of the frame is half as tall, so a unit takes twice the pixels
    assert.ok(Math.abs(pixelScaleOf(camera, 400) - 0.8) < 1e-9)
  })

  void it('has no scale without a canvas or a frame', () => {
    const camera = cameraOf()

    assert.equal(pixelScaleOf(camera, 0), 0)

    // a camera without a height sees a line, and a unit of the level takes no pixels on it
    camera.top = 0
    camera.bottom = 0

    assert.equal(pixelScaleOf(camera, 400), 0)
  })
})

void describe('fogCirclesOf', () => {
  void it('projects the place of a fog into the middle of the canvas', () => {
    const circles = fogCirclesOf({
      marks: [markAt(0, 0, 0)],
      camera: cameraOf(),
      width: 400,
      height: 400,
    })

    assert.equal(circles.length, 1)
    assert.ok(Math.abs((circles[0]?.x ?? 0) - 200) < 1e-9)
    assert.ok(Math.abs((circles[0]?.y ?? 0) - 200) < 1e-9)
    // the radius of the fog at the scale of the view: 80 units of 0.4 pixels each
    assert.ok(Math.abs((circles[0]?.radius ?? 0) - 32) < 1e-9)
  })

  void it('keeps the place and the size of every fog', () => {
    const circles = fogCirclesOf({
      marks: [markAt(100, -50, 0), markAt(0, 0, 0, 40)],
      camera: cameraOf(),
      width: 400,
      height: 400,
    })

    assert.equal(circles.length, 2)
    // a mark 100 units right and 50 units under the middle of the frame reads 40 and 20 pixels from it
    assert.ok(Math.abs((circles[0]?.x ?? 0) - 240) < 1e-9)
    assert.ok(Math.abs((circles[0]?.y ?? 0) - 220) < 1e-9)
    assert.ok(Math.abs((circles[1]?.radius ?? 0) - 16) < 1e-9)
  })

  void it('leaves a fog without a size at the default radius', () => {
    const circles = fogCirclesOf({
      marks: [markAt(0, 0, 0, 0)],
      camera: cameraOf(),
      width: 400,
      height: 400,
    })

    // the radius the walkable view uses for a fog that names no usable size
    assert.ok(Math.abs((circles[0]?.radius ?? 0) - 32) < 1e-9)
  })

  void it('skips a fog behind the camera', () => {
    const circles = fogCirclesOf({
      marks: [markAt(0, 0, -1500)],
      camera: cameraOf(),
      width: 400,
      height: 400,
    })

    assert.deepEqual(circles, [])
  })

  void it('reads an empty level as no circle', () => {
    const circles = fogCirclesOf({
      marks: [],
      camera: cameraOf(),
      width: 400,
      height: 400,
    })

    assert.deepEqual(circles, [])
  })
})
