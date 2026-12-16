import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { MathUtils, Quaternion, Vector3 } from 'three'
import { arxVector3toVector3 } from '../../../../../src/generator/meshes.ts'
import {
  movedSpawnOf,
  scaledSpawnOf,
  turnedSpawnAroundPivotOf,
  turnedSpawnOf,
} from '../../../../../src/editor/components/widgets/View3DWidget/spawnTransform.ts'

/**
 * The spawn of the test, with the feet on the floor and facing north.
 */
const SPAWN = { position: { x: 100, y: 0, z: 200 }, yaw: 0 }

/**
 * A turn around the Y axis of the world, in degrees.
 *
 * @param degrees The angle of the turn.
 *
 * @returns The quaternion of the turn.
 */
function turnOf(degrees: number): Quaternion {
  return new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), MathUtils.degToRad(degrees))
}

/**
 * Tells whether two numbers are the same up to a small tolerance.
 *
 * @param one The first number.
 * @param other The second number.
 *
 * @returns True when the two numbers are close.
 */
function closeEnough(one: number, other: number): boolean {
  return Math.abs(one - other) <= 1e-9
}

void describe('movedSpawnOf', () => {
  void it('takes the two first axes of the game the other way, the way the mesh does', () => {
    const moved = movedSpawnOf(SPAWN, new Vector3(10, 20, 30))

    assert.deepEqual(moved.position, { x: 90, y: -20, z: 230 })
  })

  void it('keeps the yaw of the spawn: a move does not turn the player', () => {
    assert.equal(movedSpawnOf({ ...SPAWN, yaw: 45 }, new Vector3(1, 2, 3)).yaw, 45)
  })

  void it('gives a position of its own, so the step does not share the place of the drag', () => {
    const moved = movedSpawnOf(SPAWN, new Vector3(1, 1, 1))

    assert.notEqual(moved.position, SPAWN.position)
    assert.deepEqual(SPAWN.position, { x: 100, y: 0, z: 200 })
  })
})

void describe('turnedSpawnOf', () => {
  void it('turns the yaw by the vertical part of the turn', () => {
    assert.equal(turnedSpawnOf(SPAWN, turnOf(90)).yaw, 90)
    assert.equal(turnedSpawnOf(SPAWN, turnOf(-45)).yaw, -45)
  })

  void it('adds the turn to the yaw the spawn already has', () => {
    assert.equal(turnedSpawnOf({ ...SPAWN, yaw: 350 }, turnOf(20)).yaw, 370)
  })

  void it('leaves the feet where they were', () => {
    assert.deepEqual(turnedSpawnOf(SPAWN, turnOf(90)).position, SPAWN.position)
  })

  void it('does not take a turn around another axis: the player has a yaw only', () => {
    const sideways = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), MathUtils.degToRad(45))

    assert.equal(turnedSpawnOf(SPAWN, sideways).yaw, 0)
  })
})

void describe('turnedSpawnAroundPivotOf', () => {
  void it('turns the place around the pivot, and the yaw by the vertical part of the turn', () => {
    const turned = turnedSpawnAroundPivotOf(SPAWN, new Vector3(0, 0, 0), turnOf(90))

    // the game's X is the scene's -X: the place (100, 0, 200) turns to (-200, 0, 100) around the origin
    assert.ok(closeEnough(turned.position.x, -200))
    assert.ok(closeEnough(turned.position.y, 0))
    assert.ok(closeEnough(turned.position.z, 100))
    assert.equal(turned.yaw, 90)
  })

  void it('keeps the feet where they are when the pivot is the spawn', () => {
    const turn = turnOf(90)
    const scene = { x: -SPAWN.position.x, y: -SPAWN.position.y, z: SPAWN.position.z }
    const turned = turnedSpawnAroundPivotOf(SPAWN, new Vector3(scene.x, scene.y, scene.z), turn)

    assert.ok(closeEnough(turned.position.x, SPAWN.position.x))
    assert.ok(closeEnough(turned.position.y, SPAWN.position.y))
    assert.ok(closeEnough(turned.position.z, SPAWN.position.z))
    assert.equal(turned.yaw, 90)
  })

  void it('keeps the height of the feet under a turn around the vertical', () => {
    const turned = turnedSpawnAroundPivotOf(SPAWN, new Vector3(0, 0, 0), turnOf(90))

    assert.ok(closeEnough(turned.position.y, 0))
  })
})

void describe('scaledSpawnOf', () => {
  void it('moves the place away from the pivot, and keeps the yaw', () => {
    const scaled = scaledSpawnOf({ ...SPAWN, yaw: 45 }, new Vector3(0, 0, 0), new Vector3(2, 1, 3))

    // the game's X is the scene's -X: the place (100, 0, 200) scales to (200, 0, 600) around the origin
    assert.ok(closeEnough(scaled.position.x, 200))
    assert.ok(closeEnough(scaled.position.y, 0))
    assert.ok(closeEnough(scaled.position.z, 600))
    assert.equal(scaled.yaw, 45)
  })

  void it('keeps the feet where they are when the pivot is the spawn', () => {
    const scene = arxVector3toVector3(SPAWN.position)
    const scaled = scaledSpawnOf(SPAWN, scene, new Vector3(2, 1, 3))

    assert.ok(closeEnough(scaled.position.x, SPAWN.position.x))
    assert.ok(closeEnough(scaled.position.y, SPAWN.position.y))
    assert.ok(closeEnough(scaled.position.z, SPAWN.position.z))
  })
})
