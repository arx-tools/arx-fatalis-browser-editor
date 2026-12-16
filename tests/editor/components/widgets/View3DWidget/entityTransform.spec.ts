import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { Quaternion, Vector3 } from 'three'
import {
  movedEntityPoseOf,
  scaledEntityPoseOf,
  turnedEntityPoseOf,
  type EntityPose,
} from '../../../../../src/editor/components/widgets/View3DWidget/entityTransform.ts'
import { arxVector3toVector3 } from '../../../../../src/generator/meshes.ts'

/**
 * Tells whether two numbers are the same up to a small tolerance.
 *
 * @param one The first number.
 * @param other The second number.
 * @param tolerance How far the two may be apart.
 *
 * @returns True when the two numbers are close.
 */
function closeEnough(one: number, other: number, tolerance = 1e-9): boolean {
  return Math.abs(one - other) <= tolerance
}

/**
 * Tells whether two angles are the same, in degrees, on the circle.
 *
 * @param one The first angle.
 * @param other The second angle.
 *
 * @returns The distance of the two angles, in degrees.
 */
function angleDistanceOf(one: number, other: number): number {
  return Math.abs(((one - other + 540) % 360) - 180)
}

/**
 * Asserts that two places are the same up to a small tolerance.
 *
 * @param actual The place the code gives.
 * @param expected The place the test waits for.
 */
function assertPlaceCloseTo(actual: EntityPose['position'], expected: EntityPose['position']): void {
  assert.ok(closeEnough(actual.x, expected.x), `${String(actual.x)} is not ${String(expected.x)}`)
  assert.ok(closeEnough(actual.y, expected.y), `${String(actual.y)} is not ${String(expected.y)}`)
  assert.ok(closeEnough(actual.z, expected.z), `${String(actual.z)} is not ${String(expected.z)}`)
}

void describe('movedEntityPoseOf', () => {
  void it('mirrors the two first axes of the game, the way the scene does', () => {
    const pose: EntityPose = {
      position: { x: 10, y: -20, z: 30 },
      orientation: { a: 1, b: 2, g: 3 },
    }
    const moved = movedEntityPoseOf(pose, new Vector3(1, 2, 3))

    assert.deepEqual(moved.position, { x: 9, y: -22, z: 33 })
    assert.deepEqual(moved.orientation, pose.orientation)
  })

  void it('keeps the orientation of the entity', () => {
    const pose: EntityPose = {
      position: { x: 0, y: 0, z: 0 },
      orientation: { a: 10, b: 20, g: 30 },
    }
    const moved = movedEntityPoseOf(pose, new Vector3(0, 0, 0))

    assert.notEqual(moved.orientation, pose.orientation)
    assert.deepEqual(moved.orientation, pose.orientation)
  })
})

void describe('turnedEntityPoseOf', () => {
  void it('turns the place around the pivot and the model by the same turn', () => {
    const pose: EntityPose = {
      position: { x: 10, y: 0, z: 0 },
      orientation: { a: 0, b: 270, g: 0 },
    }
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2)
    const turned = turnedEntityPoseOf(pose, new Vector3(0, 0, 0), turn)

    // the place of the game turns around the origin: the X of the game becomes the Z, the way the scene mirrors X
    assertPlaceCloseTo(turned.position, { x: 0, y: 0, z: 10 })
    // the identity of the pose has the yaw 270; a quarter turn around the vertical takes it to 0
    assert.ok(angleDistanceOf(turned.orientation.a, 0) < 1e-6)
    assert.ok(angleDistanceOf(turned.orientation.b, 0) < 1e-6)
    assert.ok(angleDistanceOf(turned.orientation.g, 0) < 1e-6)
  })

  void it('keeps the place of an entity that stands at the pivot', () => {
    const pose: EntityPose = {
      position: { x: 10, y: 0, z: 20 },
      orientation: { a: 0, b: 270, g: 0 },
    }
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2)
    const turned = turnedEntityPoseOf(pose, arxVector3toVector3(pose.position), turn)

    assertPlaceCloseTo(turned.position, pose.position)
    assert.ok(closeEnough(turned.position.x, pose.position.x))
  })

  void it('keeps the distance from the pivot', () => {
    const pose: EntityPose = {
      position: { x: 10, y: 0, z: 0 },
      orientation: { a: 0, b: 270, g: 0 },
    }
    const pivot = new Vector3(0, 0, 0)
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2)
    const turned = turnedEntityPoseOf(pose, pivot, turn)
    const before = arxVector3toVector3(pose.position).sub(pivot).length()
    const after = arxVector3toVector3(turned.position).sub(pivot).length()

    assert.ok(closeEnough(before, after))
  })
})

void describe('scaledEntityPoseOf', () => {
  void it('moves the place away from the pivot, and keeps the orientation', () => {
    const pose: EntityPose = {
      position: { x: 10, y: 0, z: 0 },
      orientation: { a: 0, b: 270, g: 0 },
    }
    const scaled = scaledEntityPoseOf(pose, new Vector3(0, 0, 0), new Vector3(2, 1, 3))

    // the game's X is the scene's -X: the place (10, 0, 0) doubles to (20, 0, 0) around the origin
    assertPlaceCloseTo(scaled.position, { x: 20, y: 0, z: 0 })
    assert.deepEqual(scaled.orientation, pose.orientation)
  })

  void it('keeps the place of an entity that stands at the pivot', () => {
    const pose: EntityPose = {
      position: { x: 10, y: 20, z: 30 },
      orientation: { a: 0, b: 270, g: 0 },
    }
    const scaled = scaledEntityPoseOf(pose, arxVector3toVector3(pose.position), new Vector3(2, 1, 3))

    assertPlaceCloseTo(scaled.position, pose.position)
    assert.ok(closeEnough(scaled.position.x, pose.position.x))
  })
})
