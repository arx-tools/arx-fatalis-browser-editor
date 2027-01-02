import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import {
  DEFAULT_ROTATION_SNAP_DEGREES,
  nearestSnapPair,
  nextRotationSnapOf,
  rotationSnapDegrees,
  rotationSnapFor,
  rotationSnapStepOf,
  snapAxesOf,
  snapModifierOfEvent,
} from '../../../../../src/editor/components/widgets/shared/snapping.ts'

void describe('nextRotationSnapOf', () => {
  void it('cycles through 1, 15 and 45 degrees', () => {
    assert.equal(nextRotationSnapOf(1), 15)
    assert.equal(nextRotationSnapOf(15), 45)
    assert.equal(nextRotationSnapOf(45), 1)
  })

  void it('starts from the default when the stored step is unknown', () => {
    assert.equal(nextRotationSnapOf(10), DEFAULT_ROTATION_SNAP_DEGREES)
  })
})

void describe('rotationSnapFor', () => {
  afterEach(() => {
    rotationSnapDegrees.value = DEFAULT_ROTATION_SNAP_DEGREES
  })

  void it('uses the stored step when Shift is not held', () => {
    rotationSnapDegrees.value = 15

    assert.equal(rotationSnapFor(false), 15)
  })

  void it('shows the next step while Shift is held', () => {
    rotationSnapDegrees.value = 1
    assert.equal(rotationSnapFor(false), 1)
    assert.equal(rotationSnapFor(true), 15)

    rotationSnapDegrees.value = 15
    assert.equal(rotationSnapFor(false), 15)
    assert.equal(rotationSnapFor(true), 45)

    rotationSnapDegrees.value = 45
    assert.equal(rotationSnapFor(false), 45)
    assert.equal(rotationSnapFor(true), 1)
  })
})

void describe('rotationSnapStepOf', () => {
  void it('takes the three steps for faces, with Shift showing the next one', () => {
    rotationSnapDegrees.value = 15
    assert.equal(rotationSnapStepOf(true, false), 15)
    assert.equal(rotationSnapStepOf(true, true), 45)

    rotationSnapDegrees.value = 45
    assert.equal(rotationSnapStepOf(true, false), 45)
    assert.equal(rotationSnapStepOf(true, true), 1)

    rotationSnapDegrees.value = 1
    assert.equal(rotationSnapStepOf(true, false), 1)
    assert.equal(rotationSnapStepOf(true, true), 15)
  })

  void it('gives the point-like kinds only the coarse 45 degree step', () => {
    rotationSnapDegrees.value = 15
    assert.equal(rotationSnapStepOf(false, false), undefined)
    assert.equal(rotationSnapStepOf(false, true), 45)

    rotationSnapDegrees.value = 45
    assert.equal(rotationSnapStepOf(false, false), 45)
    assert.equal(rotationSnapStepOf(false, true), undefined)

    rotationSnapDegrees.value = 1
    assert.equal(rotationSnapStepOf(false, false), undefined)
    assert.equal(rotationSnapStepOf(false, true), undefined)
  })
})

void describe('snapModifierOfEvent', () => {
  void it('follows the Shift of the window', () => {
    assert.equal(snapModifierOfEvent({ tagName: 'DIV' }, true), true)
    assert.equal(snapModifierOfEvent({ tagName: 'DIV' }, false), false)
    assert.equal(snapModifierOfEvent(null, true), true)
  })

  void it('lets the key go while a text field has the focus', () => {
    assert.equal(snapModifierOfEvent({ tagName: 'INPUT' }, true), false)
    assert.equal(snapModifierOfEvent({ tagName: 'TEXTAREA' }, true), false)
    assert.equal(snapModifierOfEvent({ tagName: 'SELECT' }, true), false)
    assert.equal(snapModifierOfEvent({ isContentEditable: true }, true), false)
  })
})

void describe('snapAxesOf', () => {
  void it('reads the axes of a handle', () => {
    assert.deepEqual(snapAxesOf('X'), ['x'])
    assert.deepEqual(snapAxesOf('yz'), ['y', 'z'])
    assert.deepEqual(snapAxesOf('XZ'), ['x', 'z'])
  })

  void it('gives no axis to the screen-space handle', () => {
    assert.deepEqual(snapAxesOf(undefined), [])
    assert.deepEqual(snapAxesOf('E'), [])
  })
})

void describe('nearestSnapPair', () => {
  void it('takes the closest corner-to-vertex pair within the threshold', () => {
    const pair = nearestSnapPair(
      [
        { x: 0, y: 0 },
        { x: 40, y: 0 },
      ],
      [
        { x: 5, y: 0 },
        { x: 42, y: 0 },
      ],
    )

    assert.deepEqual(pair, { corner: 1, target: 1, distance: 2 })
  })

  void it('gives nothing when every pair is farther than the threshold', () => {
    const pair = nearestSnapPair([{ x: 0, y: 0 }], [{ x: 20, y: 0 }], 12)

    assert.equal(pair, undefined)
  })
})
