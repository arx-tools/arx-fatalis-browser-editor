import type { ArxFTL } from 'arx-convert/types'
import { Color, DoubleSide, MeshBasicMaterial, type Material, type Texture } from 'three'
import { applyBlend, transColorOf } from '../../../../../generator/meshes.ts'
import { decodeTextureBitmap } from '../../../textures/image.ts'
import { createLevelTexture, loadMissingTexture } from '../../edit/levelTextures/load.ts'
import { ALPHA_CUTOUT } from '../../edit/levelTextures/paint.ts'
import { readDataFile } from '../../source/dataDir.ts'
import type { ZipFiles } from '../../source/zipFiles.ts'
import { hasPlaceholderFace, modelSlotsOf, type ModelMaterialSlot } from './geometry.ts'

/**
 * The color of a face of a model whose texture the browser can not read.
 */
const MODEL_COLOR = 0x8a_7a_66

/**
 * The placeholder the faces of a model without a texture draw with, kept between the loads of the levels.
 *
 * @remarks
 * The texture is the editor's own (`jorge-[stone].jpg`, the file a new map of the generator stands on) and it is shared by
 * every model and by the paint of the level: a model frees its own maps only (see `disposeMaterial`).
 */
let placeholderTexture: Texture | undefined

/**
 * Builds the material of a slot of a model.
 *
 * @remarks
 * The map is the texture of the container of the slot, the placeholder for the faces the model has no texture for, or no
 * map at all when the data directory has no file: then the material draws the flat color of the model at the brightness
 * of the face. The alpha cut stays on every material (the game cuts the holes of a texture whatever it does with it), and
 * the blend mode is the one of the game (see `applyBlend`).
 *
 * @param slot The texture, the blend mode and the brightness the faces of the slot draw with.
 * @param textures The texture of every container of the model, when the data directory has it.
 * @param placeholder The placeholder the faces without a texture draw with, when there is one.
 *
 * @returns The material that draws the faces of the slot, with the texture, the alpha cut and the blend of its faces.
 */
function materialOfSlot(
  slot: ModelMaterialSlot,
  textures: ReadonlyArray<Texture | undefined>,
  placeholder: Texture | undefined,
): MeshBasicMaterial {
  let map = placeholder

  if (slot.textureIdx < textures.length) {
    map = textures[slot.textureIdx]
  }

  const material = new MeshBasicMaterial({ map: map ?? null, side: DoubleSide })

  // The game cuts the holes of a texture with the alpha it has (`PopOneTriangleList` in `AnimationRender.cpp`), and a
  // BMP's black pixels are the color key of the file (`applyColorKey`): without the cut, the ring handle of the
  // door draws the black panel of its texture atlas instead of the wood behind it.
  material.alphaTest = ALPHA_CUTOUT
  applyBlend(material, slot)

  if (map === undefined) {
    material.color.copy(transColorOf(slot.trans)).multiply(new Color(MODEL_COLOR))
  }

  return material
}

/**
 * Reads the bytes of a texture of a model: from the zip of the level first, then from the data directory.
 *
 * @remarks
 * A custom level carries the textures its models draw with, and the file of the zip wins over the game's own: a model
 * the author re-textured draws the new texture, not the one of the installed game (2026-11-30, the owner).
 *
 * @param filename The name of the file the container stores.
 * @param fetchImpl The fetch to read the data directory with.
 * @param zipFiles The files of the zip the level came from, when it came from one.
 *
 * @returns The bytes of the file, or `undefined` when neither has it.
 */
async function textureBytesOf(
  filename: string,
  fetchImpl: typeof fetch,
  zipFiles: ZipFiles | undefined,
): Promise<ArrayBuffer | undefined> {
  if (zipFiles !== undefined) {
    const fromZip = await zipFiles.read(filename)

    if (fromZip !== undefined) {
      return fromZip
    }
  }

  return await readDataFile(`graph/obj3d/textures/${filename}`, fetchImpl)
}

/**
 * Loads the textures of the model, and builds one material for each of them.
 *
 * @remarks
 * The FTL names its textures the way the game reads them (`[wood]_palace_double_door01.bmp`), and the files themselves
 * are in the texture folder of the data directory: the face's own `textureIdx` picks the material, so the panels and
 * the metal of the door keep their own texture. A material is made for a **slot** and not for a container alone (see
 * {@link modelSlotsOf}): the faces of a model with a blend mode (a blood decal, a flame) are drawn in a material of
 * their own, the way the game batches them.
 *
 * @param ftl The model of the entity.
 * @param fetchImpl The fetch to read the data directory with.
 * @param textureUrls The urls of the files the build carries, by the name the containers store.
 * @param zipFiles The files of the zip the level came from, when it came from one: its textures win over the game's own.
 *
 * @returns A material for each slot of the model, in the order of {@link modelSlotsOf}.
 */
export async function materialsOf(
  ftl: ArxFTL,
  fetchImpl: typeof fetch,
  textureUrls: Readonly<Record<string, string>> = {},
  zipFiles?: ZipFiles,
): Promise<MeshBasicMaterial[]> {
  const textures: Array<Texture | undefined> = []

  for (const container of ftl.textureContainers) {
    let bytes = await textureBytesOf(container.filename, fetchImpl, zipFiles)
    const url = textureUrls[container.filename]

    if (bytes === undefined && url !== undefined) {
      const response = await fetchImpl(url)

      if (response.ok) {
        bytes = await response.arrayBuffer()
      }
    }

    let map: Texture | undefined

    if (bytes !== undefined) {
      try {
        map = createLevelTexture(await decodeTextureBitmap(container.filename, bytes))
      } catch {
        // a texture the browser can not read stays the flat color of the model
      }
    }

    textures.push(map)
  }

  // the faces the model has no texture for draw with the placeholder of the generator. The material of the slot is
  // always there, even when the file of the placeholder is not (a build without it): a group whose material index is out
  // of range has no material, and the pick of the entities reads the `side` of that nothing
  let placeholder: Texture | undefined

  if (hasPlaceholderFace(ftl)) {
    try {
      placeholderTexture = await loadMissingTexture()
      placeholder = placeholderTexture
    } catch {
      // the editor draws a flat color instead, the way it does for a texture it can not read
      placeholder = undefined
    }
  }

  return modelSlotsOf(ftl).map((slot) => {
    return materialOfSlot(slot, textures, placeholder)
  })
}

/**
 * Disposes a material of the model, and the texture it draws with.
 *
 * @param material The material of a face of the model.
 */
export function disposeMaterial(material: Material): void {
  // the placeholder of the generator is the editor's own texture, shared by every model and by the paint of the level:
  // the dispose of a model frees its own maps only
  if (material instanceof MeshBasicMaterial && material.map !== placeholderTexture) {
    material.map?.dispose()
  }

  material.dispose()
}
