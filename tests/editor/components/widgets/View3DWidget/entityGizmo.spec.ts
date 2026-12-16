import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { Box3, MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import {
  entitySelectionBoxOf,
  movedEntityPoseOf,
  playerSelectionBoxPartOf,
  turnedEntityPoseOf,
  type EntityPose,
} from '../../../../../src/editor/components/widgets/View3DWidget/entityGizmo.ts'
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

void describe('playerSelectionBoxPartOf', () => {
  void it('turns the box of the player the way the model stands in the view', () => {
    const local = new Box3(new Vector3(-1, 0, -2), new Vector3(1, 4, 3))
    const spawn = { position: { x: 10, y: 0, z: 20 }, yaw: 90 }
    const selection = entitySelectionBoxOf([playerSelectionBoxPartOf(spawn, local)])
    const scene = arxVector3toVector3(spawn.position)
    const quaternion = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), MathUtils.degToRad(spawn.yaw - 180))
    const expected = local.clone().applyMatrix4(new Matrix4().compose(scene, quaternion, new Vector3(1, 1, 1)))

    assert.notEqual(selection, undefined)
    assert.ok(closeEnough(selection?.box.min.x ?? 0, expected.min.x))
    assert.ok(closeEnough(selection?.box.min.y ?? 0, expected.min.y))
    assert.ok(closeEnough(selection?.box.min.z ?? 0, expected.min.z))
    assert.ok(closeEnough(selection?.box.max.x ?? 0, expected.max.x))
    assert.ok(closeEnough(selection?.box.max.y ?? 0, expected.max.y))
    assert.ok(closeEnough(selection?.box.max.z ?? 0, expected.max.z))
  })

  void it('marks the box incomplete while the model of the player is missing', () => {
    const selection = entitySelectionBoxOf([playerSelectionBoxPartOf({ position: { x: 0, y: 0, z: 0 }, yaw: 0 })])

    assert.notEqual(selection, undefined)
    assert.equal(selection?.complete, false)
  })
})

void describe('entitySelectionBoxOf', () => {
  void it('takes the box of every model into the box of the group', () => {
    const local = new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1))
    const selection = entitySelectionBoxOf([
      { position: { x: 0, y: 0, z: 0 }, orientation: { a: 0, b: 270, g: 0 }, localBounds: local },
      { position: { x: 10, y: 0, z: 0 }, orientation: { a: 0, b: 270, g: 0 }, localBounds: local },
    ])

    assert.notEqual(selection, undefined)
    assert.equal(selection?.complete, true)
    // the two models stand 10 apart along the X of the game, which is -X in the scene
    assert.ok(closeEnough(selection?.box.min.x ?? 0, -11))
    assert.ok(closeEnough(selection?.box.min.y ?? 0, -1))
    assert.ok(closeEnough(selection?.box.min.z ?? 0, -1))
    assert.ok(closeEnough(selection?.box.max.x ?? 0, 1))
    assert.ok(closeEnough(selection?.box.max.y ?? 0, 1))
    assert.ok(closeEnough(selection?.box.max.z ?? 0, 1))
  })

  void it('reads the middle of the box of the group', () => {
    const local = new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1))
    const selection = entitySelectionBoxOf([
      { position: { x: 0, y: 0, z: 0 }, orientation: { a: 0, b: 270, g: 0 }, localBounds: local },
      { position: { x: 10, y: 0, z: 0 }, orientation: { a: 0, b: 270, g: 0 }, localBounds: local },
    ])
    const center = selection?.box.getCenter(new Vector3())

    // the middle of the two places is the X 5 of the game, which is -5 in the scene
    assert.ok(closeEnough(center?.x ?? 0, -5))
    assert.ok(closeEnough(center?.y ?? 0, 0))
    assert.ok(closeEnough(center?.z ?? 0, 0))
  })

  void it('marks the box incomplete while a model box is missing', () => {
    const selection = entitySelectionBoxOf([
      { position: { x: 0, y: 0, z: 0 }, orientation: { a: 0, b: 270, g: 0 } },
      { position: { x: 10, y: 0, z: 0 }, orientation: { a: 0, b: 270, g: 0 } },
    ])

    assert.notEqual(selection, undefined)
    assert.equal(selection?.complete, false)
    // the places stand in the box while the models are on their way
    assert.ok(closeEnough(selection?.box.min.x ?? 0, -10))
    assert.ok(closeEnough(selection?.box.max.x ?? 0, 0))
  })

  void it('gives nothing for an empty selection', () => {
    assert.equal(entitySelectionBoxOf([]), undefined)
  })
})
