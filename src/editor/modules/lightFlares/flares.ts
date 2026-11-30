import { ArxLightFlags, type ArxLight } from 'arx-convert/types'
import { MathUtils } from 'three'
import { isBurningLight } from '../level/edit/dynamicLights/model/build.ts'
import type { DynamicLightColor } from '../level/edit/dynamicLights/model/types.ts'

/**
 * The strongest a flare fades in to: the game keeps the fader of a light under `0.8`.
 */
export const FLARE_MAX_FADER = 0.8

/**
 * How much the fader of a flare changes in a millisecond of the frame, before the visibility of the light is read.
 */
export const FLARE_FADE_PER_MILLISECOND = 0.004

/**
 * The flare size the game gives a fire that has no flare size of its own.
 */
const FLARE_DEFAULT_SIZE = 80

/**
 * The flare size of a fireplace that has no flare size of its own.
 */
const FLARE_FIREPLACE_SIZE = 95

/**
 * Tells whether a light has a flare, explicitly or through its fire.
 *
 * @remarks
 * The game turns the flare on for a `SpawnFire` light that does not have the flag yet (`LoadLevel.cpp`): a fire can not
 * burn without its halo. A light that only has `Flare` has the halo without the fire.
 *
 * @param light The light of the LLF.
 *
 * @returns True when the light draws a flare.
 */
export function hasFlareOf(light: ArxLight): boolean {
  if ((light.flags & ArxLightFlags.Flare) !== 0) {
    return true
  }

  return (light.flags & ArxLightFlags.SpawnFire) !== 0
}

/**
 * The size of the flare of a light, in the units of the game.
 *
 * @remarks
 * A light that names the flare has its own `exFlareSize`; a fire that only implies the flare takes the default of the
 * game, 80, or 95 when it is a fireplace (2026-11-30, the owner).
 *
 * @param light The light of the LLF.
 *
 * @returns The size, or 0 when the light has no flare.
 */
export function flareSizeOf(light: ArxLight): number {
  if ((light.flags & ArxLightFlags.Flare) !== 0) {
    return Math.abs(light.exFlareSize)
  }

  if ((light.flags & ArxLightFlags.SpawnFire) === 0) {
    return 0
  }

  if ((light.flags & ArxLightFlags.Fireplace) !== 0) {
    return FLARE_FIREPLACE_SIZE
  }

  return FLARE_DEFAULT_SIZE
}

/**
 * Tells whether the size of a light's flare is tied to the world instead of the screen.
 *
 * @param light The light of the LLF.
 *
 * @returns True when the `FixFlareSize` flag is set.
 */
export function fixesFlareSizeOf(light: ArxLight): boolean {
  return (light.flags & ArxLightFlags.FixFlareSize) !== 0
}

/**
 * The lights that draw a flare now.
 *
 * @param lights The lights of the level.
 *
 * @returns The burning lights with a flare of a size above zero.
 */
export function flareLightsOf(lights: readonly ArxLight[]): ArxLight[] {
  return lights.filter((light) => {
    return isBurningLight(light) && hasFlareOf(light) && flareSizeOf(light) > 0
  })
}

/**
 * The next fader of a flare.
 *
 * @remarks
 * The game takes a part away from the fader on every frame, and gives twice as much back while the light is on the
 * screen and the ray to it is free; a light behind a wall loses three parts (the base and the occlusion). The result is
 * kept between zero and {@link FLARE_MAX_FADER}.
 *
 * @param fader The fader of the frame before.
 * @param elapsedMilliseconds The time of the frame.
 * @param onScreen Whether the light is in front of the camera and inside the view.
 * @param occluded Whether the level or an entity stands between the camera and the light.
 *
 * @returns The fader of this frame.
 */
export function nextFlareFader(
  fader: number,
  elapsedMilliseconds: number,
  onScreen: boolean,
  occluded: boolean,
): number {
  const step = elapsedMilliseconds * FLARE_FADE_PER_MILLISECOND
  let next = fader - step

  if (onScreen) {
    if (occluded) {
      const penalty = step * 2

      next = next - penalty
    } else {
      const reward = step * 2

      next = next + reward
    }
  }

  return MathUtils.clamp(next, 0, FLARE_MAX_FADER)
}

/**
 * The color of a flare: the flicker color of the light, scaled by the fader.
 *
 * @param color The color of the light in the frame of the flicker, from 0 to 255.
 * @param fader The multiplier the color takes.
 *
 * @returns The color of the sprite, from 0 to 255.
 */
export function flareColorOf(color: DynamicLightColor, fader: number): DynamicLightColor {
  return { r: color.r * fader, g: color.g * fader, b: color.b * fader }
}
