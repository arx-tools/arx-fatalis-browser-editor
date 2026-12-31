import { ArxPolygonFlags } from 'arx-convert/types'
import type { PolygonBlendMode } from '../../../../generator/polygons.ts'
import { t as tr } from '../../i18n/i18n.ts'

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
  Object.freeze({
    bit: ArxPolygonFlags.NoShadow,
    get label(): string {
      return tr('ui.modules.level.edit.faceAppearance.noShadow')
    },
  }),
  Object.freeze({
    bit: ArxPolygonFlags.DoubleSided,
    get label(): string {
      return tr('ui.modules.level.edit.faceAppearance.doubleSided')
    },
  }),
  Object.freeze({
    bit: ArxPolygonFlags.Transparent,
    get label(): string {
      return tr('ui.modules.level.edit.faceAppearance.transparent')
    },
  }),
  Object.freeze({
    bit: ArxPolygonFlags.Water,
    get label(): string {
      return tr('ui.modules.level.edit.faceAppearance.water')
    },
  }),
  Object.freeze({
    bit: ArxPolygonFlags.Glow,
    get label(): string {
      return tr('ui.modules.level.edit.faceAppearance.glow')
    },
  }),
  Object.freeze({
    bit: ArxPolygonFlags.Ignore,
    get label(): string {
      return tr('ui.modules.level.edit.faceAppearance.ignore')
    },
  }),
  Object.freeze({
    bit: ArxPolygonFlags.Tiled,
    get label(): string {
      return tr('ui.modules.level.edit.faceAppearance.tiled')
    },
  }),
  Object.freeze({
    bit: ArxPolygonFlags.Metal,
    get label(): string {
      return tr('ui.modules.level.edit.faceAppearance.metal')
    },
  }),
  Object.freeze({
    bit: ArxPolygonFlags.Hide,
    get label(): string {
      return tr('ui.modules.level.edit.faceAppearance.hide')
    },
  }),
  Object.freeze({
    bit: ArxPolygonFlags.Stone,
    get label(): string {
      return tr('ui.modules.level.edit.faceAppearance.stone')
    },
  }),
  Object.freeze({
    bit: ArxPolygonFlags.Wood,
    get label(): string {
      return tr('ui.modules.level.edit.faceAppearance.wood')
    },
  }),
  Object.freeze({
    bit: ArxPolygonFlags.Gravel,
    get label(): string {
      return tr('ui.modules.level.edit.faceAppearance.gravel')
    },
  }),
  Object.freeze({
    bit: ArxPolygonFlags.Earth,
    get label(): string {
      return tr('ui.modules.level.edit.faceAppearance.earth')
    },
  }),
  Object.freeze({
    bit: ArxPolygonFlags.NoCollision,
    get label(): string {
      return tr('ui.modules.level.edit.faceAppearance.noCollision')
    },
  }),
  Object.freeze({
    bit: ArxPolygonFlags.Lava,
    get label(): string {
      return tr('ui.modules.level.edit.faceAppearance.lava')
    },
  }),
  Object.freeze({
    bit: ArxPolygonFlags.Climbable,
    get label(): string {
      return tr('ui.modules.level.edit.faceAppearance.climbable')
    },
  }),
  Object.freeze({
    bit: ArxPolygonFlags.Falling,
    get label(): string {
      return tr('ui.modules.level.edit.faceAppearance.falling')
    },
  }),
  Object.freeze({
    bit: ArxPolygonFlags.NoPath,
    get label(): string {
      return tr('ui.modules.level.edit.faceAppearance.noPath')
    },
  }),
  Object.freeze({
    bit: ArxPolygonFlags.NoDraw,
    get label(): string {
      return tr('ui.modules.level.edit.faceAppearance.noDraw')
    },
  }),
  Object.freeze({
    bit: ArxPolygonFlags.PrecisePath,
    get label(): string {
      return tr('ui.modules.level.edit.faceAppearance.precisePath')
    },
  }),
  Object.freeze({
    bit: ArxPolygonFlags.LateMip,
    get label(): string {
      return tr('ui.modules.level.edit.faceAppearance.lateMip')
    },
  }),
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
