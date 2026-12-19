import { ArxPolygonFlags } from 'arx-convert/types'
import type { PolygonBlendMode } from '../../../../generator/polygons.ts'

/**
 * One flag of a face, with the words the inspector shows.
 */
export type FaceFlag = {
  /**
   * The bit in {@link ArxPolygonFlags}.
   */
  readonly bit: number
  /**
   * The name of the flag.
   */
  readonly label: string
}

/**
 * The flags the inspector offers, in the order of the bits of the game.
 *
 * @remarks
 * The `Quad` bit is the shape of the face, not a setting, so it is left out. The rest are the flags of the game the
 * editor reads.
 */
export const FACE_FLAGS: readonly FaceFlag[] = Object.freeze([
  Object.freeze({ bit: ArxPolygonFlags.NoShadow, label: 'No shadow' }),
  Object.freeze({ bit: ArxPolygonFlags.DoubleSided, label: 'Double sided' }),
  Object.freeze({ bit: ArxPolygonFlags.Transparent, label: 'Transparent' }),
  Object.freeze({ bit: ArxPolygonFlags.Water, label: 'Water' }),
  Object.freeze({ bit: ArxPolygonFlags.Glow, label: 'Glow' }),
  Object.freeze({ bit: ArxPolygonFlags.Ignore, label: 'Ignore' }),
  Object.freeze({ bit: ArxPolygonFlags.Tiled, label: 'Tiled' }),
  Object.freeze({ bit: ArxPolygonFlags.Metal, label: 'Metal' }),
  Object.freeze({ bit: ArxPolygonFlags.Hide, label: 'Hide' }),
  Object.freeze({ bit: ArxPolygonFlags.Stone, label: 'Stone' }),
  Object.freeze({ bit: ArxPolygonFlags.Wood, label: 'Wood' }),
  Object.freeze({ bit: ArxPolygonFlags.Gravel, label: 'Gravel' }),
  Object.freeze({ bit: ArxPolygonFlags.Earth, label: 'Earth' }),
  Object.freeze({ bit: ArxPolygonFlags.NoCollision, label: 'No collision' }),
  Object.freeze({ bit: ArxPolygonFlags.Lava, label: 'Lava' }),
  Object.freeze({ bit: ArxPolygonFlags.Climbable, label: 'Climbable' }),
  Object.freeze({ bit: ArxPolygonFlags.Falling, label: 'Falling' }),
  Object.freeze({ bit: ArxPolygonFlags.NoPath, label: 'No path' }),
  Object.freeze({ bit: ArxPolygonFlags.NoDraw, label: 'No draw' }),
  Object.freeze({ bit: ArxPolygonFlags.PrecisePath, label: 'Precise path' }),
  Object.freeze({ bit: ArxPolygonFlags.LateMip, label: 'Late mip' }),
])

/**
 * The `transval` the inspector writes for a blend mode, and whether the face gets the `Transparent` bit.
 *
 * @remarks
 * The game reads the mode from the bit and the `transval`: the alpha of the texture is `0.5`, the additive light `1.5`,
 * the multiplicative `2` and the subtractive the negative `-0.95` of the game's decals.
 */
export const BLEND_VALUES: Readonly<
  Record<PolygonBlendMode, { readonly transparent: boolean; readonly transval: number }>
> = Object.freeze({
  opaque: Object.freeze({ transparent: false, transval: 0 }),
  alpha: Object.freeze({ transparent: true, transval: 0.5 }),
  additive: Object.freeze({ transparent: true, transval: 1.5 }),
  multiplicative: Object.freeze({ transparent: true, transval: 2 }),
  subtractive: Object.freeze({ transparent: true, transval: -0.95 }),
})

/**
 * The flags of a blend mode.
 *
 * @param flags The flags the face has now.
 * @param mode The blend mode to set.
 *
 * @returns The flags with the `Transparent` bit of the mode.
 */
export function flagsOfBlend(flags: number, mode: PolygonBlendMode): number {
  if (BLEND_VALUES[mode].transparent) {
    return flags | ArxPolygonFlags.Transparent
  }

  return flags & ~ArxPolygonFlags.Transparent
}

/**
 * Turns one flag of a face on or off.
 *
 * @param flags The flags of the face.
 * @param bit The bit to set or clear.
 * @param on Whether the bit should be set.
 *
 * @returns The flags with the bit changed.
 */
export function flagsWithBit(flags: number, bit: number, on: boolean): number {
  if (on) {
    return flags | bit
  }

  return flags & ~bit
}
