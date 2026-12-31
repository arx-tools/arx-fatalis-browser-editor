import { GENERATOR_ASSETS } from '../../../generator/assets.ts'
import { t as tr } from '../i18n/i18n.ts'

/**
 * The folder the game reads the textures of a level from, in the data directory.
 *
 * @remarks
 * A level names its textures by the file name only (`[stone]_human_wall1.bmp`, `jorge-[stone].jpg`), and the game looks
 * for them under this folder of its data directory, or in the PAK it replaces: an archive of a mod writes its own
 * textures here, beside the level files, so a texture the game does not have comes with the level.
 */
export const TEXTURE_FOLDER = 'graph/obj3d/textures'

/**
 * The texture a level shows for a texture its sources do not have.
 *
 * @remarks
 * It is the placeholder of the generator ({@link GENERATOR_ASSETS}), and the texture the level takes when a name has no
 * file in the zip, in the assets of the generator or in the data directory: the game draws the placeholder instead of a
 * hole, and the archive reports the names it stands for (2026-12-09, the owner).
 */
export const PLACEHOLDER_TEXTURE = 'jorge-[stone].jpg'

/**
 * The level the textures are read from: the containers of its FTS hold the names.
 *
 * @remarks
 * The shape is the one of `map.fts.textureContainers` (an `ArxMap` satisfies it), so a reader of the names does not need
 * the whole map, and a test stands a list of its own.
 */
export type TextureOwner = {
  readonly fts: {
    readonly textureContainers: ReadonlyArray<{ readonly filename: string; readonly id?: number }>
    /**
     * The faces of the level, when the caller has them: the `Tiled` flag of a face tells that its texture repeats.
     */
    readonly polygons?: ReadonlyArray<{ readonly textureContainerId: number; readonly flags: number }>
  }
}

/**
 * One texture of the archive: the path inside the zip and the bytes of the file.
 */
export type ExportTexture = {
  /**
   * Where the file goes in the archive, like `graph/obj3d/textures/jorge-[stone].jpg`.
   */
  readonly path: string
  readonly bytes: ArrayBuffer
}

/**
 * The world outside the editor the reading of the textures asks about.
 */
export type ExportTextureOptions = {
  /**
   * Tells whether the game has the file of a name; the data directory of the editor answers it.
   */
  readonly isKnown?: (name: string) => boolean
  /**
   * Reads a picture again, the way the engine of the game loads it (a tileable texture at a power of two, a baseline
   * JPEG); the dialog passes the one of the browser, the tests their own.
   */
  readonly normalise?: (bytes: ArrayBuffer, name: string, isTiled: boolean) => ArrayBuffer | Promise<ArrayBuffer>
}

/**
 * What the archive takes from the textures of the level.
 */
export type ExportTextures = {
  /**
   * The textures the archive carries.
   */
  readonly textures: readonly ExportTexture[]
  /**
   * The names the archive leaves out, because the game has them (a texture of the data directory).
   */
  readonly skipped: readonly string[]
  /**
   * The names no source of the editor has, which the level shows with {@link PLACEHOLDER_TEXTURE}.
   */
  readonly missing: readonly string[]
}

/**
 * Reads the bytes of an asset of the build, by its url.
 *
 * @param url The url of the file in the build.
 *
 * @returns The bytes of the file.
 *
 * @throws When the file can not be read.
 */
async function readAssetOf(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url)

  if (!response.ok) {
    throw new Error(
      tr('ui.modules.export.exportTextures.theTextureCouldNotBeReadP0P1', { p0: url, p1: response.status }),
    )
  }

  return await response.arrayBuffer()
}

/**
 * The flag of a face whose texture repeats over it, in the format of the game.
 *
 * @remarks
 * It is the one the builder of a `.rooms` source sets for a texture that does not stretch, and the game reads it as the
 * tiling of the picture (the `Tiled` of the engine's polygons, 2). A face without it stretches its texture over itself.
 */
const TILED_FLAG = 2

/**
 * The containers of a level whose texture repeats over its faces.
 *
 * @param map The level to read.
 *
 * @returns The ids of the containers, each once.
 */
function tiledContainerIdsOf(map: TextureOwner): Set<number> {
  const ids = new Set<number>()

  for (const polygon of map.fts.polygons ?? []) {
    if ((polygon.flags & TILED_FLAG) !== 0) {
      ids.add(polygon.textureContainerId)
    }
  }

  return ids
}

/**
 * The names of the textures of a level that repeat over their faces.
 *
 * @param map The level to read.
 *
 * @returns The names of the containers with the `Tiled` flag on a face.
 */
function tiledNamesOf(map: TextureOwner): Set<string> {
  const ids = tiledContainerIdsOf(map)
  const names = new Set<string>()

  for (const container of map.fts.textureContainers) {
    if (container.id !== undefined && ids.has(container.id)) {
      names.add(container.filename)
    }
  }

  return names
}

/**
 * The names of the texture containers of a level, in the order of the FTS, each once.
 *
 * @param map The level to read.
 *
 * @returns The file names of the containers, each once.
 */
function textureNamesOf(map: TextureOwner): string[] {
  return [
    ...new Set(
      map.fts.textureContainers.map((container) => {
        return container.filename
      }),
    ),
  ]
}

/**
 * Collects the textures the archive of a level has to carry.
 *
 * @remarks
 * The archive holds the **textures the game does not have**: the ones the zip of the level carried (the pictures its
 * author added, and whose bytes the paint already read) and the **own assets of the generator** (the placeholder
 * `jorge-[stone].jpg` a level made from nothing draws with). A texture the game's data directory has is left out: the
 * game finds its own file, and copying the whole set of the game's textures into every archive would be hundreds of
 * megabytes. A name neither of the two knows is left out too when the game has it (`isKnown`): the paint shows the
 * placeholder for it, and the game finds its own file. A name **no** source has takes the placeholder
 * ({@link PLACEHOLDER_TEXTURE}: the level draws with it, and the name is in {@link ExportTextures.missing}, so the report
 * of the export can say which textures the author has to give (2026-12-09, the owner).
 *
 * The order is the order of the containers of the level, and a name is written once.
 *
 * @param map The level the archive is written from.
 * @param sources What the paint of the level found about its textures: the bytes of the pictures of the level's zip, by
 * the name the level calls them.
 * @param read Reads the bytes of an asset of the build; the tests give their own.
 * @param options The questions of the caller: whether the game has a name, and how a picture is read again.
 *
 * @returns The textures of the archive, and the names it leaves to the game or stands for with the placeholder.
 */
export async function exportTexturesFor(
  map: TextureOwner,
  sources: { readonly fromZip: ReadonlyMap<string, ArrayBuffer> } | undefined,
  read: (url: string) => Promise<ArrayBuffer> = readAssetOf,
  options: ExportTextureOptions = {},
): Promise<ExportTextures> {
  const names = textureNamesOf(map)
  const tiledNames = tiledNamesOf(map)
  const isKnown =
    options.isKnown ??
    ((): boolean => {
      return false
    })
  const pictureOf =
    options.normalise ??
    ((bytes: ArrayBuffer): ArrayBuffer => {
      return bytes
    })
  const textures: ExportTexture[] = []
  const skipped: string[] = []
  const missing: string[] = []
  const seen = new Set<string>()

  for (const name of names) {
    if (seen.has(name)) {
      continue
    }

    seen.add(name)

    const fromZip = sources?.fromZip.get(name)

    if (fromZip !== undefined) {
      textures.push({ path: `${TEXTURE_FOLDER}/${name}`, bytes: await pictureOf(fromZip, name, tiledNames.has(name)) })

      continue
    }

    const url = GENERATOR_ASSETS[name]

    if (url !== undefined) {
      textures.push({
        path: `${TEXTURE_FOLDER}/${name}`,
        bytes: await pictureOf(await read(url), name, tiledNames.has(name)),
      })

      continue
    }

    if (isKnown(name)) {
      skipped.push(name)

      continue
    }

    missing.push(name)
  }

  // the placeholder is the file a level shows for the names no source has: it goes into the archive with them
  if (missing.length > 0 && !seen.has(PLACEHOLDER_TEXTURE)) {
    const url = GENERATOR_ASSETS[PLACEHOLDER_TEXTURE]

    if (url !== undefined) {
      textures.push({
        path: `${TEXTURE_FOLDER}/${PLACEHOLDER_TEXTURE}`,
        bytes: await pictureOf(await read(url), PLACEHOLDER_TEXTURE, tiledNames.has(PLACEHOLDER_TEXTURE)),
      })
    }
  }

  return { textures, skipped, missing }
}
