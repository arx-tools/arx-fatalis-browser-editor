import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { Group, Quaternion, Vector3 } from 'three'
import type { ArxRotation } from 'arx-convert/types'
import {
  entityAnglesOf,
  entityQuaternionOf,
  normalizedDegreesOf,
  placeByEntityAngles,
} from '../../../../../../src/editor/modules/level/entities/interactiveModel/views.ts'

/**
 * The angles a model of the game is turned by: the identity, a small turn, and the two edges of a full turn.
 */
const ORIENTATIONS: readonly ArxRotation[] = [
  { a: 0, b: 270, g: 0 },
  { a: 10, b: 20, g: 30 },
  { a: -45, b: 90, g: 15 },
  { a: 359, b: 270, g: 180 },
  { a: 90, b: 0, g: 90 },
]

void describe('normalizedDegreesOf', () => {
  void it('keeps the angle in the range of the game', () => {
    assert.equal(normalizedDegreesOf(-360), 0)
    assert.equal(normalizedDegreesOf(-1), 359)
    assert.equal(normalizedDegreesOf(0), 0)
    assert.equal(normalizedDegreesOf(359), 359)
    assert.equal(normalizedDegreesOf(360), 0)
  })
})

void describe('entityAnglesOf', () => {
  void it('reads back every orientation the model can stand in', () => {
    const failed = ORIENTATIONS.filter((orientation) => {
      const quaternion = entityQuaternionOf(orientation)
      const back = entityQuaternionOf(entityAnglesOf(quaternion))

      return back.angleTo(quaternion) >= 1e-6
    })

    assert.deepEqual(failed, [])
  })

  void it('gives the angles in the range the game keeps', () => {
    const angles = ORIENTATIONS.flatMap((orientation) => {
      const read = entityAnglesOf(entityQuaternionOf(orientation))

      return [read.a, read.b, read.g]
    })
    const outside = angles.filter((angle) => {
      return angle < 0 || angle >= 360
    })

    assert.deepEqual(outside, [])
  })

  void it('reads the identity from the yaw the game keeps the model straight at', () => {
    const quaternion = entityQuaternionOf({ a: 0, b: 270, g: 0 })
    const identity = new Quaternion()

    assert.ok(quaternion.angleTo(identity) < 1e-9)
  })

  void it('reads the quarter turn of a yaw of 90 degrees', () => {
    const quaternion = entityQuaternionOf({ a: 0, b: 90, g: 0 })
    const expected = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI)

    assert.ok(quaternion.angleTo(expected) < 1e-9)
  })
})

void describe('placeByEntityAngles', () => {
  void it('turns the group by the quaternion the angles make', () => {
    const distances = ORIENTATIONS.map((orientation) => {
      const group = new Group()

      placeByEntityAngles(group, orientation)

      return group.quaternion.angleTo(entityQuaternionOf(orientation))
    })

    assert.deepEqual(
      distances.filter((distance) => {
        return distance >= 1e-6
      }),
      [],
    )
  })
})
