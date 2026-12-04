import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { nearestPickOf, type ObjectPick } from '../../../../../src/editor/components/widgets/View3DWidget/objectPick.ts'

/**
 * A marker of a light at a distance.
 *
 * @param distance How far the marker stands from the camera, in the units of the level.
 * @param index The index of the light in `map.lights`.
 *
 * @returns The target a press on the marker would take.
 */
function lightAt(distance: number, index = 0): ObjectPick {
  return { distance, index, kind: 'light' }
}

/**
 * A model of an entity at a distance.
 *
 * @param distance How far the model stands from the camera, in the units of the level.
 * @param index The index of the entity in the DLF list.
 *
 * @returns The target a press on the model would take.
 */
function entityAt(distance: number, index = 0): ObjectPick {
  return { distance, index, kind: 'entity' }
}

/**
 * The model of the player at a distance.
 *
 * @param distance How far the model is from the camera.
 *
 * @returns The pick of the player.
 */
function playerAt(distance: number): ObjectPick {
  return { distance, kind: 'player' }
}

void describe('nearestPickOf', () => {
  void it('takes the nearest of the targets', () => {
    assert.deepEqual(nearestPickOf([lightAt(100), entityAt(50)]), entityAt(50))
    assert.deepEqual(nearestPickOf([lightAt(50), entityAt(100)]), lightAt(50))
    assert.deepEqual(nearestPickOf([lightAt(100), playerAt(20)]), playerAt(20))
  })

  void it('gives the model the tie against the marker of a light', () => {
    // a light on the model it lights, and a marker a hair in front of it: both are the model's place (TODO 373)
    assert.deepEqual(nearestPickOf([lightAt(100), entityAt(100)]), entityAt(100))
    assert.deepEqual(nearestPickOf([lightAt(100), entityAt(100.5)]), entityAt(100.5))
    assert.deepEqual(nearestPickOf([lightAt(100), playerAt(100)]), playerAt(100))
    assert.deepEqual(nearestPickOf([entityAt(100), playerAt(100)]), entityAt(100))
  })

  void it('leaves a light in front of the model the pick it has', () => {
    // the marker is clearly in front of the model: the author aims at the light, and the model is behind it
    assert.deepEqual(nearestPickOf([lightAt(100), entityAt(110)]), lightAt(100))
    assert.deepEqual(nearestPickOf([lightAt(100), entityAt(105)]), lightAt(100))
  })

  void it('takes a single target, whatever it is', () => {
    assert.deepEqual(nearestPickOf([entityAt(42, 7)]), entityAt(42, 7))
    assert.deepEqual(nearestPickOf([lightAt(42, 7)]), lightAt(42, 7))
    assert.deepEqual(nearestPickOf([playerAt(42)]), playerAt(42))
  })

  void it('gives nothing for an empty ray', () => {
    assert.equal(nearestPickOf([]), undefined)
  })
})
