import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { mergeLightsOf } from '../../../src/generator/roomsDsl/lights.ts'
import { light } from '../../support/historyRecords.ts'

void describe('mergeLightsOf', () => {
  void it('keeps the light of the level that stands on the place of the source light', () => {
    const source = [light({ position: { x: 10, y: 0, z: 10 } })]
    const existing = [light({ position: { x: 10, y: 0, z: 10 }, intensity: 2.5, fallStart: 42 })]

    const merged = mergeLightsOf(source, existing)

    assert.equal(merged.length, 1)
    assert.equal(merged[0], existing[0])
  })

  void it('keeps a light the level moved, by the place of it in the list', () => {
    const source = [light({ position: { x: 10, y: 0, z: 10 } })]
    const existing = [light({ position: { x: 60, y: 0, z: 10 }, intensity: 0.5 })]

    const merged = mergeLightsOf(source, existing)

    assert.deepEqual(merged, [existing[0]])
  })

  void it('adds a light the source has and the level does not', () => {
    const source = [light({ position: { x: 10, y: 0, z: 10 } }), light({ position: { x: 90, y: 0, z: 10 } })]
    const existing = [light({ position: { x: 10, y: 0, z: 10 }, intensity: 2.5 })]

    const merged = mergeLightsOf(source, existing)

    assert.equal(merged.length, 2)
    assert.equal(merged[0], existing[0])
    assert.deepEqual(merged[1], source[1])
  })

  void it('takes the light out that the source no longer has', () => {
    const source = [light({ position: { x: 10, y: 0, z: 10 } })]
    const existing = [light({ position: { x: 10, y: 0, z: 10 } }), light({ position: { x: 90, y: 0, z: 10 } })]

    const merged = mergeLightsOf(source, existing)

    assert.deepEqual(merged, [existing[0]])
  })

  void it('follows the order of the source, and takes the values with the place', () => {
    const source = [light({ position: { x: 90, y: 0, z: 10 } }), light({ position: { x: 10, y: 0, z: 10 } })]
    const existing = [
      light({ position: { x: 10, y: 0, z: 10 }, intensity: 2 }),
      light({ position: { x: 90, y: 0, z: 10 }, intensity: 3 }),
    ]

    const merged = mergeLightsOf(source, existing)

    assert.deepEqual(merged, [existing[1], existing[0]])
  })

  void it('reads a source without a light as a level without one', () => {
    assert.deepEqual(mergeLightsOf([], [light()]), [])
    assert.deepEqual(mergeLightsOf([], []), [])
  })

  void it('moves the light when the source light moved, even when the level moved it too', () => {
    const previousSource = [light({ position: { x: 10, y: 0, z: 10 }, fallEnd: 200 })]
    const source = [light({ position: { x: 10, y: 40, z: 10 }, fallEnd: 300 })]
    const existing = [light({ position: { x: 60, y: 0, z: 10 }, intensity: 2.5, fallEnd: 150 })]

    const merged = mergeLightsOf(source, existing, previousSource)

    assert.deepEqual(merged[0]?.position, { x: 10, y: 40, z: 10 })
    // the values the author edited on the level stay
    assert.equal(merged[0]?.intensity, 2.5)
    assert.equal(merged[0]?.fallEnd, 150)
  })

  void it('follows the source values the author did not change, and keeps the manual place', () => {
    const previousSource = [light({ position: { x: 10, y: 0, z: 10 }, fallEnd: 200 })]
    const source = [light({ position: { x: 10, y: 0, z: 10 }, intensity: 0.5, fallEnd: 300 })]
    const existing = [light({ position: { x: 60, y: 0, z: 10 }, fallEnd: 200 })]

    const merged = mergeLightsOf(source, existing, previousSource)

    // the source still puts the light on the same place: the manual move stays
    assert.deepEqual(merged[0]?.position, { x: 60, y: 0, z: 10 })
    // the author did not edit these values: the source follows
    assert.equal(merged[0]?.intensity, 0.5)
    assert.equal(merged[0]?.fallEnd, 300)
  })

  void it('follows a reordered source and takes the light of the place', () => {
    const previousSource = [light({ position: { x: 10, y: 0, z: 10 } }), light({ position: { x: 90, y: 0, z: 10 } })]
    const source = [light({ position: { x: 90, y: 0, z: 10 } }), light({ position: { x: 10, y: 0, z: 10 } })]
    const existing = [
      light({ position: { x: 10, y: 0, z: 10 }, intensity: 2 }),
      light({ position: { x: 90, y: 0, z: 10 }, intensity: 3 }),
    ]

    const merged = mergeLightsOf(source, existing, previousSource)

    assert.equal(merged[0], existing[1])
    assert.equal(merged[1], existing[0])
  })

  void it('adds a new source light and takes out the one the source no longer has', () => {
    const previousSource = [light({ position: { x: 10, y: 0, z: 10 } })]
    const source = [light({ position: { x: 10, y: 0, z: 10 } }), light({ position: { x: 90, y: 0, z: 10 } })]
    const existing = [light({ position: { x: 10, y: 0, z: 10 }, intensity: 2 })]

    const merged = mergeLightsOf(source, existing, previousSource)

    assert.equal(merged.length, 2)
    assert.equal(merged[0], existing[0])
    assert.deepEqual(merged[1], source[1])
  })

  void it('keeps the same light object when the source and the level agree', () => {
    const previousSource = [light({ position: { x: 10, y: 0, z: 10 } })]
    const source = [light({ position: { x: 10, y: 0, z: 10 } })]
    const existing = [light({ position: { x: 10, y: 0, z: 10 } })]

    const merged = mergeLightsOf(source, existing, previousSource)

    assert.equal(merged[0], existing[0])
  })

  void it('follows every source value the author did not change', () => {
    const previous = light({
      position: { x: 10, y: 0, z: 10 },
      color: { r: 1, g: 2, b: 3, a: 4 },
      fallStart: 10,
      fallEnd: 20,
      intensity: 0.5,
      exFlicker: { r: 5, g: 6, b: 7, a: 8 },
      exRadius: 9,
      exFrequency: 0.1,
      exSize: 0.2,
      exSpeed: 0.3,
      exFlareSize: 40,
      flags: 1,
    })
    const previousSource = [previous]
    const source = [
      light({
        position: { x: 10, y: 0, z: 10 },
        color: { r: 11, g: 12, b: 13, a: 14 },
        fallStart: 100,
        fallEnd: 200,
        intensity: 2,
        exFlicker: { r: 15, g: 16, b: 17, a: 18 },
        exRadius: 90,
        exFrequency: 0.4,
        exSize: 0.5,
        exSpeed: 0.6,
        exFlareSize: 400,
        flags: 2,
      }),
    ]
    const existing = [structuredClone(previous)]

    const merged = mergeLightsOf(source, existing, previousSource)

    assert.deepEqual(merged[0], source[0])
  })

  void it('keeps every value the author changed on the level light', () => {
    const previous = light({
      position: { x: 10, y: 0, z: 10 },
      color: { r: 1, g: 2, b: 3, a: 4 },
      fallStart: 10,
      fallEnd: 20,
      intensity: 0.5,
      exFlicker: { r: 5, g: 6, b: 7, a: 8 },
      exRadius: 9,
      exFrequency: 0.1,
      exSize: 0.2,
      exSpeed: 0.3,
      exFlareSize: 40,
      flags: 1,
    })
    const previousSource = [previous]
    const source = [
      light({
        position: { x: 20, y: 0, z: 10 },
        color: { r: 11, g: 12, b: 13, a: 14 },
        fallStart: 100,
        fallEnd: 200,
        intensity: 2,
        exFlicker: { r: 15, g: 16, b: 17, a: 18 },
        exRadius: 90,
        exFrequency: 0.4,
        exSize: 0.5,
        exSpeed: 0.6,
        exFlareSize: 400,
        flags: 2,
      }),
    ]
    const existing = [
      light({
        position: { x: 60, y: 0, z: 10 },
        color: { r: 21, g: 22, b: 23, a: 24 },
        fallStart: 110,
        fallEnd: 210,
        intensity: 3,
        exFlicker: { r: 25, g: 26, b: 27, a: 28 },
        exRadius: 91,
        exFrequency: 0.14,
        exSize: 0.25,
        exSpeed: 0.35,
        exFlareSize: 410,
        flags: 3,
      }),
    ]

    const merged = mergeLightsOf(source, existing, previousSource)

    // the source moved the light: that wins over the manual place (TODO 476); every other value is the author's
    assert.deepEqual(merged[0], { ...existing[0], position: source[0]?.position })
  })
})
