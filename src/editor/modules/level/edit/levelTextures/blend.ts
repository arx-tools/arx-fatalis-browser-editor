import {
  Color,
  CustomBlending,
  OneFactor,
  OneMinusSrcColorFactor,
  SRGBColorSpace,
  SrcColorFactor,
  ZeroFactor,
  type MeshBasicMaterial,
} from 'three'
import type { PolygonBlendMode } from '../../../../../generator/polygons.ts'

/**
 * What a material of a face needs of its key: how the face is blended, and how bright it is.
 */
export type BlendKey = {
  /**
   * How the game blends the faces.
   */
  readonly blend: PolygonBlendMode
  /**
   * The brightness the game multiplies the texture with.
   */
  readonly trans: number
}

/**
 * The gray the game multiplies the texture of a face with.
 *
 * @remarks
 * The game sets the vertex color of a blended face to `gray(trans)` (`ComputePortalVertexBuffer`), which is why a light
 * ray is dim and a torch's flame is not. The value is an **sRGB** gray: the game works on the bytes of the texture, and
 * the texture of the renderer is sRGB too.
 *
 * @param trans The brightness of the key.
 *
 * @returns The color of the material.
 */
export function transColorOf(trans: number): Color {
  const gray = Math.min(1, Math.max(0, trans))

  return new Color().setRGB(gray, gray, gray, SRGBColorSpace)
}

/**
 * Puts the blend mode of a key on a material.
 *
 * @remarks
 * The modes are the ones of the game:
 *
 * - `opaque` draws as it is;
 * - `alpha` blends with the alpha of the texture, which is the color key of the BMP (its black pixels are the holes);
 * - `additive` adds the texture to what is behind it (a light ray, a glow) — black adds nothing, so it is invisible;
 * - `multiplicative` multiplies the two;
 * - `subtractive` darkens what is behind it with the texture (`dst * (1 - src)`), the way a flame darkens a wall, and
 * the way the blood of the game stains one: a decal of the game is a `POLY_TRANS` face with a **negative** `transval`,
 * whose texture says what it takes away (2026-11-28, the owner).
 *
 * A blended face writes no depth: what stands behind it must stay visible through its holes.
 *
 * @param material The material to set up.
 * @param key The key it draws.
 */
export function applyBlend(material: MeshBasicMaterial, key: BlendKey): void {
  material.color.copy(transColorOf(key.trans))

  if (key.blend === 'opaque') {
    return
  }

  material.transparent = true
  material.depthWrite = false

  if (key.blend === 'alpha') {
    return
  }

  material.blending = CustomBlending

  if (key.blend === 'additive') {
    material.blendSrc = OneFactor
    material.blendDst = OneFactor

    return
  }

  if (key.blend === 'multiplicative') {
    material.blendSrc = ZeroFactor
    material.blendDst = SrcColorFactor

    return
  }

  material.blendSrc = ZeroFactor
  material.blendDst = OneMinusSrcColorFactor
}
