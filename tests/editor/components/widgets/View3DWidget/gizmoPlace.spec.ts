import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { Box3, OrthographicCamera, PerspectiveCamera, Vector2, Vector3, type Camera } from 'three'
import {
  boxSurfaceAnchorOf,
  boxSurfacePointOf,
  gizmoPlaceOf,
  pointOfBoxSurfaceAnchor,
} from '../../../../../src/editor/components/widgets/View3DWidget/gizmoPlace.ts'

/**
 * A camera with a perspective, looking from the place given at the point given.
 *
 * @param position Where the camera stands, in the world.
 * @param target The point the camera looks at, in the world.
 * @param up The direction the camera reads as up, when the default would stand along the view.
 *
 * @returns The camera the tests project through.
 */
function perspectiveOf(position: Vector3, target: Vector3, up?: Vector3): Camera {
  const camera = new PerspectiveCamera(60, 1, 0.1, 1000)

  camera.position.copy(position)

  if (up !== undefined) {
    camera.up.copy(up)
  }

  camera.lookAt(target)
  camera.updateMatrixWorld()

  return camera
}

/**
 * A flat camera looking from the place given at the point given.
 *
 * @param position Where the camera stands, in the world.
 * @param target The point the camera looks at, in the world.
 *
 * @returns The camera the tests project through.
 */
function flatOf(position: Vector3, target: Vector3): Camera {
  const camera = new OrthographicCamera(-10, 10, 10, -10, 0.1, 1000)

  camera.position.copy(position)
  camera.lookAt(target)
  camera.updateMatrixWorld()

  return camera
}

/**
 * Tells whether two points are the same, up to the precision of a float.
 *
 * @param actual The point the code gave.
 * @param expected The point the test wants.
 */
function assertPoint(actual: Vector3 | undefined, expected: readonly number[]): void {
  assert.notStrictEqual(actual, undefined)

  if (actual === undefined) {
    return
  }

  const numbers = [actual.x, actual.y, actual.z]

  for (const [index, value] of expected.entries()) {
    const found = numbers[index] ?? 0

    assert.ok(Math.abs(found - value) < 1e-6, `coordinate ${String(index)} is ${String(found)}`)
  }
}

void describe('gizmoPlaceOf', () => {
  void it('keeps the handle on a point of the view', () => {
    const camera = perspectiveOf(new Vector3(0, 0, 10), new Vector3())
    const placed = gizmoPlaceOf(camera, new Vector3(0, 0, 0))

    assert.notStrictEqual(placed, undefined)
    assertPoint(placed, [0, 0, 0])
  })

  void it('pulls a point off the view toward the middle, as far as the margin allows', () => {
    const camera = perspectiveOf(new Vector3(0, 0, 10), new Vector3())
    const placed = gizmoPlaceOf(camera, new Vector3(400, 0, 0))
    const projected = placed.clone().project(camera)

    assert.equal(Math.abs(projected.x) <= 0.55, true)
    assert.equal(Math.abs(projected.y) <= 0.55, true)
  })

  void it('keeps the handle of a point behind the camera in front of it', () => {
    const camera = perspectiveOf(new Vector3(0, 0, 10), new Vector3())
    const placed = gizmoPlaceOf(camera, new Vector3(0, 0, 40))
    const projected = placed.clone().project(camera)

    assert.ok(Math.abs(projected.x) < 0.01)
    assert.ok(Math.abs(projected.y) < 0.01)
  })
})

void describe('boxSurfaceAnchorOf', () => {
  void it('reads the share of each axis of the box for a point of a face', () => {
    const box = new Box3(new Vector3(-1, -2, -3), new Vector3(1, 2, 3))
    const anchor = boxSurfaceAnchorOf(new Vector3(0, 0, 3), box)
    const back = pointOfBoxSurfaceAnchor(anchor, box)

    assert.deepEqual(anchor, { x: 0.5, y: 0.5, z: 1 })
    assertPoint(back, [0, 0, 3])
  })

  void it('takes the point with the box when the box moves and changes its size', () => {
    const before = boxSurfaceAnchorOf(new Vector3(1, 1, 2), new Box3(new Vector3(0, 0, 0), new Vector3(2, 2, 2)))
    const after = pointOfBoxSurfaceAnchor(before, new Box3(new Vector3(10, 0, 0), new Vector3(12, 2, 4)))

    assert.deepEqual(before, { x: 0.5, y: 0.5, z: 1 })
    assertPoint(after, [11, 1, 4])
  })

  void it('keeps the middle of an axis of no thickness', () => {
    const box = new Box3(new Vector3(5, 0, 0), new Vector3(5, 2, 4))
    const anchor = boxSurfaceAnchorOf(new Vector3(5, 1, 2), box)
    const back = pointOfBoxSurfaceAnchor(anchor, box)

    assert.equal(anchor.x, 0.5)
    assertPoint(back, [5, 1, 2])
  })
})

void describe('boxSurfacePointOf', () => {
  void it('reads the near face of the box under the crosshair', () => {
    const camera = perspectiveOf(new Vector3(0, 0, 10), new Vector3())
    const box = new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1))
    const point = boxSurfacePointOf(box, camera, new Vector2(0, 0))

    assert.notStrictEqual(point, undefined)
    assertPoint(point, [0, 0, 1])
  })

  void it('reads the side face of the box under the crosshair', () => {
    const camera = perspectiveOf(new Vector3(10, 0, 0), new Vector3())
    const box = new Box3(new Vector3(1, -1, -1), new Vector3(2, 1, 1))
    const point = boxSurfacePointOf(box, camera, new Vector2(0, 0))

    assert.notStrictEqual(point, undefined)
    assertPoint(point, [2, 0, 0])
  })

  void it('reads the top face of the box under the crosshair', () => {
    const camera = perspectiveOf(new Vector3(0, 10, 0), new Vector3(), new Vector3(0, 0, 1))
    const box = new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1))
    const point = boxSurfacePointOf(box, camera, new Vector2(0, 0))

    assert.notStrictEqual(point, undefined)
    assertPoint(point, [0, 1, 0])
  })

  void it('reads the same face through a flat camera', () => {
    const camera = flatOf(new Vector3(0, 0, 10), new Vector3())
    const box = new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1))
    const point = boxSurfacePointOf(box, camera, new Vector2(0, 0))

    assert.notStrictEqual(point, undefined)
    assertPoint(point, [0, 0, 1])
  })

  void it('moves freely on the face under the crosshair', () => {
    const camera = perspectiveOf(new Vector3(0, 0, 10), new Vector3())
    const box = new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1))
    const left = boxSurfacePointOf(box, camera, new Vector2(-0.1, 0))
    const right = boxSurfacePointOf(box, camera, new Vector2(0.1, 0))

    assert.notStrictEqual(left, undefined)
    assert.notStrictEqual(right, undefined)

    if (left === undefined || right === undefined) {
      return
    }

    // the point of the face is exactly under the crosshair, and the two aims give two points of the face
    const leftProjected = left.clone().project(camera)
    const rightProjected = right.clone().project(camera)

    assert.ok(Math.abs(leftProjected.x + 0.1) < 1e-6)
    assert.ok(Math.abs(rightProjected.x - 0.1) < 1e-6)
    assert.ok(Math.abs(left.z - 1) < 1e-6)
    assert.ok(Math.abs(right.z - 1) < 1e-6)
    assert.ok(left.x < 0)
    assert.ok(right.x > 0)
  })

  void it('takes the nearest point of the silhouette when the crosshair is beside the box', () => {
    const camera = perspectiveOf(new Vector3(0, 0, 10), new Vector3())
    const box = new Box3(new Vector3(2, -1, -1), new Vector3(4, 1, 1))
    const point = boxSurfacePointOf(box, camera, new Vector2(0, 0))

    assert.notStrictEqual(point, undefined)
    assertPoint(point, [2, 0, -1])
  })

  void it('reads the far side when the camera stands inside the box', () => {
    const camera = perspectiveOf(new Vector3(0, 0, 0), new Vector3(0, 0, -1))
    const box = new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1))
    const point = boxSurfacePointOf(box, camera, new Vector2(0, 0))

    assert.notStrictEqual(point, undefined)
    assertPoint(point, [0, 0, -1])
  })

  void it('gives no point when the box is behind the camera', () => {
    const camera = perspectiveOf(new Vector3(0, 0, 10), new Vector3())
    const box = new Box3(new Vector3(-1, -1, 12), new Vector3(1, 1, 14))
    const point = boxSurfacePointOf(box, camera, new Vector2(0, 0))

    assert.equal(point, undefined)
  })
})
