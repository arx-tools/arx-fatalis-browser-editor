/**
 * Where the textures of a level come from, and how a file becomes a texture.
 *
 * @remarks
 * A level names the textures it draws with (`[stone]_human_wall1.bmp`), but the files themselves come from two places:
 * the **zip** of the level (the textures its author added) and the **data directory** of the game (the ones the level
 * uses from the game itself). This module is the first half of that: it finds the files in a zip, lists the images the
 * zip carries, and decodes the bytes into `three` textures. The second half — what a texture does on a face — is
 * [`paint.ts`](paint.ts), and the module that puts the two together is the facade
 * [`../levelTextures.ts`](../levelTextures.ts).
 */

import { RepeatWrapping, SRGBColorSpace, Texture } from 'three'
import { BLANK_LEVEL_TEXTURE, GENERATOR_ASSETS } from '../../../../../generator/assets.ts'
import { hasGameFlatColor, registerFlatColor } from '../../../../../generator/flatColors.ts'
import { averageColorOfImage, decodeTextureBitmap } from '../../../textures/image.ts'
import { openArchive, type Archive, type ArchiveEntry } from '../../source/archive.ts'
import { t as tr } from '../../../i18n/i18n.ts'

/**
 * The extensions of the image files a zip may carry.
 *
 * @remarks
 * A zip of a level holds its files, its scripts and its sounds as well as its textures: the list of the textures it
 * brings is the list of its images.
 */
const IMAGE_EXTENSIONS = /\.(?:bmp|jpe?g|png|tga)$/iu

/**
 * The anisotropic filtering the textures of a level ask for.
 *
 * @remarks
 * A level is looked at along the floor and the walls, at a grazing angle where an unfiltered texture turns into a
 * shimmer of noise (a wall of bricks reads as a mess). The hardware filters along the direction of the view up to a
 * limit of its own, and three clamps the value to that limit, so a number that is high enough for every card asks for
 * the best a machine has.
 */
const ANISOTROPY = 16

/**
 * Reads the name of a file of a zip path.
 *
 * @param path The path inside the zip.
 *
 * @returns The part after the last slash.
 */
function baseNameOf(path: string): string {
  return path.split('/').at(-1) ?? path
}

/**
 * Reads the names the manifest of a zip lists, in lower case.
 *
 * @param archive The zip to read.
 *
 * @returns The base names of the files the manifest wrote down, or `undefined` when the zip has no usable manifest.
 */
async function listedNamesOf(archive: Archive): Promise<Set<string> | undefined> {
  const entry = archive.entries.find((file) => {
    return baseNameOf(file.path).toLowerCase() === 'manifest.json'
  })

  if (entry === undefined) {
    return undefined
  }

  const bytes = await archive.readByPath(entry.path)

  if (bytes === undefined) {
    return undefined
  }

  try {
    const manifest: unknown = JSON.parse(new TextDecoder().decode(bytes))

    if (typeof manifest !== 'object' || manifest === null) {
      return undefined
    }

    const { files } = manifest as { files?: unknown }

    if (!Array.isArray(files)) {
      return undefined
    }

    return new Set(
      files
        .filter((file): file is string => {
          return typeof file === 'string'
        })
        .map((path) => {
          return baseNameOf(path).toLowerCase()
        }),
    )
  } catch {
    // a manifest that is not JSON does not stop the textures: the names of the containers find them anyway
    return undefined
  }
}

/**
 * The extensions a texture may have.
 *
 * @remarks
 * The game's textures are BMP, JPG and PNG files, and a level may name one without its extension (`[glass]_windows2`),
 * so the name alone is tried first and the extensions after it.
 */
const TEXTURE_EXTENSIONS = ['', '.jpg', '.bmp', '.png', '.jpeg'] as const

/**
 * Finds the file of a texture, by the name the level calls it.
 *
 * @param byName The files of the zip, by their base name in lower case.
 * @param name The name the level calls the texture.
 *
 * @returns The file, or `undefined` when the zip has none of the names tried.
 */
function entryOf(byName: ReadonlyMap<string, ArchiveEntry>, name: string): ArchiveEntry | undefined {
  const lower = name.toLowerCase()

  for (const extension of TEXTURE_EXTENSIONS) {
    const entry = byName.get(`${lower}${extension}`)

    if (entry !== undefined) {
      return entry
    }
  }

  return undefined
}

/**
 * Finds the files of the textures of a level in the zip of the level.
 *
 * @remarks
 * The level names its textures the way the game reads them (`[stone]_human_wall1.bmp`), and the zip keeps them under
 * the folders of the installed game, so the **base name** is what matches. The manifest of the zip lists the files it
 * wrote with absolute machine paths, so it can not be matched against the paths inside the zip either; the names it
 * lists are what a texture is checked against when there is a manifest — a zip may carry a texture the level no longer
 * uses, and the manifest is what says which files belong to it.
 *
 * @param data The bytes of the zip.
 * @param names The names of the texture containers of the level.
 *
 * @returns The bytes of every texture the zip holds, by the name of the container.
 */
export async function findTextureFiles(data: ArrayBuffer, names: readonly string[]): Promise<Map<string, ArrayBuffer>> {
  const archive = await openArchive(data)
  const byName = new Map<string, ArchiveEntry>()

  for (const entry of archive.entries) {
    const name = baseNameOf(entry.path).toLowerCase()

    if (!byName.has(name)) {
      byName.set(name, entry)
    }
  }

  const listed = await listedNamesOf(archive)
  const files = new Map<string, ArrayBuffer>()

  for (const name of names) {
    const entry = entryOf(byName, name)

    if (entry === undefined) {
      continue
    }

    // the manifest lists the file with its extension, and a container may name it without one
    if (listed !== undefined && !listed.has(baseNameOf(entry.path).toLowerCase())) {
      continue
    }

    const bytes = await archive.readByPath(entry.path)

    if (bytes !== undefined) {
      files.set(name, bytes)
    }
  }

  return files
}

/**
 * The folder the 3D textures of a level are under, inside its zip.
 *
 * @remarks
 * The zip of a level carries its interface as well (the background of the menu, the icons, the minimap of the level's
 * folder): those are images, but not textures a face of the level draws with, so the list of the level's textures does
 * not offer them.
 */
const TEXTURE_FOLDER = 'graph/obj3d/'

/**
 * Reads the file names of the images a zip carries under the 3D folders.
 *
 * @remarks
 * A level names the textures it uses, and the zip of the level may carry more images than that (a texture the author
 * kept, an unused wall): the editor lists them as the textures of the level too, so a face can be painted with them. Only
 * the images are listed, and only the ones under `graph/obj3d` — the zip of a level has its files, its scripts, its
 * sounds and its interface as well.
 *
 * @param data The bytes of the zip.
 *
 * @returns The base names of the images, without a repeat, in the order of the zip.
 */
export async function zipImageNames(data: ArrayBuffer): Promise<string[]> {
  const archive = await openArchive(data)
  const names = new Set<string>()

  for (const file of archive.entries) {
    const path = `/${file.path.toLowerCase()}`

    if (!path.includes(`/${TEXTURE_FOLDER}`)) {
      continue
    }

    const name = baseNameOf(file.path)

    if (IMAGE_EXTENSIONS.test(name)) {
      names.add(name)
    }
  }

  return [...names]
}

/**
 * Makes the texture of a decoded image.
 *
 * @remarks
 * The image becomes a texture the way the game reads it: the colors are sRGB (`SRGBColorSpace`), and the texture
 * repeats (`RepeatWrapping`), because the coordinates of an Arx polygon run past one on a wall. Every texture of the
 * editor comes through here — the ones of a zip, the ones of the data directory and the ones the user drops — so the
 * filtering is the same wherever the file came from.
 *
 * @param image The decoded image.
 *
 * @returns The texture, ready to be drawn.
 */
export function createLevelTexture(image: TexImageSource): Texture {
  const texture = new Texture(image)

  texture.colorSpace = SRGBColorSpace
  texture.wrapS = RepeatWrapping
  texture.wrapT = RepeatWrapping
  texture.anisotropy = ANISOTROPY
  texture.needsUpdate = true

  return texture
}

/**
 * Learns the flat color of a texture the table of the game does not know, from the average of its own pixels.
 *
 * @remarks
 * A level may bring its own textures (the zip of a custom level, a file the user drops, a texture of a modded data
 * directory): the table of the game has no color for those, so the editor reads the average of the decoded image and
 * registers it. The wireframe takes the color of the texture from the registry (see `flatColors.ts`), and the level
 * writes its lines again when a color it did not have arrives (the caller of this function is the texture loading).
 *
 * A texture the table knows keeps the color of the table: the files of the game are what the table was made from, and
 * a level of the game loads dozens of them.
 *
 * @param name The name the level calls the texture.
 * @param image The decoded image.
 *
 * @returns True when a color was registered, so the caller can write the colors of the wireframe again.
 */
export function learnFlatColorOfTexture(name: string, image: CanvasImageSource): boolean {
  if (hasGameFlatColor(name)) {
    return false
  }

  const average = averageColorOfImage(image)

  if (average === undefined) {
    return false
  }

  registerFlatColor(name, average)

  return true
}

/**
 * Decodes the texture files of a level.
 *
 * @param files The bytes of the textures, by the name the level calls them.
 * @param onDecoded Called after every file, so the load can report how far the textures are.
 *
 * @returns The textures the browser decoded, by the name the level calls them.
 */
export async function decodeTextures(
  files: ReadonlyMap<string, ArrayBuffer>,
  onDecoded?: () => void,
): Promise<Map<string, Texture>> {
  const textures = new Map<string, Texture>()

  for (const [name, bytes] of files) {
    try {
      const bitmap = await decodeTextureBitmap(name, bytes)

      learnFlatColorOfTexture(name, bitmap)

      textures.set(name, createLevelTexture(bitmap))
    } catch {
      // a texture the browser can not read stays flat: the level is still complete
    }

    onDecoded?.()
  }

  return textures
}

/**
 * The placeholder the faces without a texture draw with, kept between the paints of a level.
 *
 * @remarks
 * It is loaded once and kept: a level is painted many times (every edit re-groups the faces) but the placeholder is
 * always the same file.
 */
let missingTexture: Texture | undefined

/**
 * Loads the placeholder the faces without a texture draw with.
 *
 * @remarks
 * The textures of the game itself are not in a zip of the generator, so a level opened from a zip would show a flat
 * gray where they belong. The placeholder of the generator (`jorge-[stone].jpg`, the texture `Texture.missingTexture`
 * of the Arx Level Generator puts under a new map) says "a texture belongs here" and tiles over the surface, so the
 * level reads as a level and not as a patchwork of gray.
 *
 * @returns The texture of {@link BLANK_LEVEL_TEXTURE}.
 *
 * @throws When the file of the generator can not be loaded.
 */
export async function loadMissingTexture(): Promise<Texture> {
  if (missingTexture !== undefined) {
    return missingTexture
  }

  const url = GENERATOR_ASSETS[BLANK_LEVEL_TEXTURE]

  if (url === undefined) {
    throw new Error(
      tr('ui.modules.level.edit.levelTextures.load.theGeneratorHasNoFileForP0', { p0: BLANK_LEVEL_TEXTURE }),
    )
  }

  const image = new Image()

  image.src = url
  await image.decode()

  missingTexture = createLevelTexture(image)

  return missingTexture
}
