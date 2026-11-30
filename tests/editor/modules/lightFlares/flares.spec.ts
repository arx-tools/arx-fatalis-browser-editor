import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ArxLightFlags, type ArxLight } from 'arx-convert/types'
import {
  flareColorOf,
  flareLightsOf,
  flareSizeOf,
  hasFlareOf,
  nextFlareFader,
} from '../../../../src/editor/modules/lightFlares/flares.ts'

/**
 * A light of the test, with the flags and the flare size the test names.
 *
 * @param flags The bits of the LLF flags.
 * @param exFlareSize The size the light names, or 0.
 *
 * @returns The light, with every field of the LLF.
 */
function lightOf(flags: number, exFlareSize = 0): ArxLight {
  return {
    position: { x: 0, y: 0, z: 0 },
    color: { r: 255, g: 128, b: 64, a: 255 },
    fallStart: 100,
    fallEnd: 200,
    intensity: 1,
    exFlicker: { r: 0, g: 0, b: 0, a: 255 },
    exRadius: 0,
    exFrequency: 0.7,
    exSize: 0.8,
    exSpeed: 0.7,
    exFlareSize,
    flags,
  }
}

void describe('hasFlareOf', () => {
  void it('sees the flare of an explicit flag and of a fire', () => {
    assert.equal(hasFlareOf(lightOf(ArxLightFlags.Flare)), true)
    assert.equal(hasFlareOf(lightOf(ArxLightFlags.SpawnFire)), true)
    assert.equal(hasFlareOf(lightOf(ArxLightFlags.SemiDynamic)), false)
  })
})

void describe('flareSizeOf', () => {
  void it('takes the size of the light that names it', () => {
    assert.equal(flareSizeOf(lightOf(ArxLightFlags.Flare | ArxLightFlags.SemiDynamic, 40)), 40)
    assert.equal(flareSizeOf(lightOf(ArxLightFlags.Flare | ArxLightFlags.SemiDynamic, -40)), 40)
  })

  void it('gives the game default to the flare a fire brings', () => {
    assert.equal(flareSizeOf(lightOf(ArxLightFlags.SpawnFire | ArxLightFlags.SemiDynamic)), 80)
    assert.equal(
      flareSizeOf(lightOf(ArxLightFlags.SpawnFire | ArxLightFlags.SemiDynamic | ArxLightFlags.Fireplace)),
      95,
    )
  })

  void it('gives nothing to a light without a flare', () => {
    assert.equal(flareSizeOf(lightOf(ArxLightFlags.SemiDynamic)), 0)
  })
})

void describe('flareLightsOf', () => {
  void it('keeps the burning lights that have a flare', () => {
    const explicit = lightOf(ArxLightFlags.Flare | ArxLightFlags.SemiDynamic, 40)
    const fire = lightOf(ArxLightFlags.SpawnFire | ArxLightFlags.SemiDynamic)
    const staticLight = lightOf(ArxLightFlags.Flare)
    const extinguished = lightOf(ArxLightFlags.Flare | ArxLightFlags.SemiDynamic | ArxLightFlags.StartExtinguished)
    const noSize = lightOf(ArxLightFlags.Flare | ArxLightFlags.SemiDynamic, 0)
    const lights = flareLightsOf([explicit, fire, staticLight, extinguished, noSize])

    assert.deepEqual(lights, [explicit, fire])
  })
})

void describe('nextFlareFader', () => {
  void it('fades in while the light is on the screen and not hidden', () => {
    assert.equal(nextFlareFader(0, 100, true, false), 0.4)
  })

  void it('fades out when the light is off the screen', () => {
    assert.equal(nextFlareFader(0.4, 100, false, false), 0)
  })

  void it('loses the base and the occlusion when a wall stands in front of it', () => {
    assert.equal(nextFlareFader(0.8, 100, true, true), 0)
    assert.ok(Math.abs(nextFlareFader(0.8, 50, true, true) - 0.2) < 1e-9)
  })

  void it('stops at the top of the game', () => {
    assert.equal(nextFlareFader(0.8, 100, true, false), 0.8)
  })
})

void describe('flareColorOf', () => {
  void it('scales the flicker color with the fader', () => {
    assert.deepEqual(flareColorOf({ r: 200, g: 100, b: 50 }, 0.5), { r: 100, g: 50, b: 25 })
  })
})
