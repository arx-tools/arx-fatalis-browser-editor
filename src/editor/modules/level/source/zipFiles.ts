import JSZip from 'jszip'
import { TEXTURE_EXTENSIONS } from './dataDir/url.ts'

/**
 * The files of a zip, read by a path or a name.
 */
export type ZipFiles = {
  /**
   * Reads a file of the zip.
   *
   * @remarks
   * A zip of a level is written by the tools of the community, and the paths inside it are not the paths of the data
   * directory: the exact path is tried first, then the **suffix** of it (a zip may keep the game's tree under a folder of
   * its own), and last the **name** of the file (a flat zip, or a file the tool renamed). The match is case-insensitive,
   * the way the data directory of the game is on Windows.
   *
   * @param path The path of the file, like `graph/obj3d/interactive/npc/human_base/human_base.ftl`.
   *
   * @returns The bytes of the file, or `undefined` when the zip has no such file.
   */
  readonly read: (path: string) => Promise<ArrayBuffer | undefined>
  /**
   * Reads a file of the zip by its **path**: the exact one, or the end of it.
   *
   * @remarks
   * The name of a file is not enough when the zip holds more than one of them: the instance script of an entity sits
   * under the folder of its identifier and carries the name of the model (`marker_0001/marker.asl` beside
   * `marker/marker.asl`), and a zip with the instances only made the main script of every entity the script of the
   * first instance (2026-12-13, the owner). A file found by its name is the last resort of {@link ZipFiles.read}, and
   * this reader leaves it out.
   *
   * @param path The path of the file, like `graph/obj3d/interactive/system/marker/marker.asl`.
   *
   * @returns The bytes of the file, or `undefined` when the zip has no such path.
   */
  readonly readByPath: (path: string) => Promise<ArrayBuffer | undefined>
}

/**
 * The extensions a texture file may carry: the game stores a `.bmp` of an FTL as a `.jpg` of the data directory.
 */
const TEXTURE_EXTENSION_END = /\.(?:jpe?g|bmp|png|tga)$/iu

/**
 * Reads the name of a file of a zip path.
 *
 * @param path The path inside the zip.
 *
 * @returns The last segment of the path.
 */
function baseNameOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

/**
 * Finds the file of a zip a path asks for, by the path alone.
 *
 * @remarks
 * The exact path is tried first, then the end of it (a zip may keep the game's tree under a folder of its own). A file
 * of the same name in another folder is not this file.
 *
 * @param wanted The lower case path.
 * @param byPath The files of the zip, by their lower case path.
 *
 * @returns The file, or `undefined` when the zip has no such path.
 */
function entryOfPath(wanted: string, byPath: ReadonlyMap<string, JSZip.JSZipObject>): JSZip.JSZipObject | undefined {
  const exact = byPath.get(wanted)

  if (exact !== undefined) {
    return exact
  }

  const suffix = `/${wanted}`

  for (const [candidate, found] of byPath) {
    if (candidate.endsWith(suffix)) {
      return found
    }
  }

  return undefined
}

/**
 * Finds the file of a zip a path asks for.
 *
 * @remarks
 * The exact path is tried first, then the suffix of it (a zip may keep the game's tree under a folder of its own), and
 * last the name of the file (a flat zip, or a file the tool renamed).
 *
 * @param wanted The lower case path.
 * @param byPath The files of the zip, by their lower case path.
 * @param byName The files of the zip, by their lower case name.
 *
 * @returns The file, or `undefined` when the zip has none.
 */
function entryOf(
  wanted: string,
  byPath: ReadonlyMap<string, JSZip.JSZipObject>,
  byName: ReadonlyMap<string, JSZip.JSZipObject>,
): JSZip.JSZipObject | undefined {
  const byItsPath = entryOfPath(wanted, byPath)

  if (byItsPath !== undefined) {
    return byItsPath
  }

  const name = baseNameOf(wanted)
  const byNameHit = byName.get(name)

  if (byNameHit !== undefined) {
    return byNameHit
  }

  // a texture of the game is a `.jpg` on the disk and a `.bmp` in the FTL: the stem finds it, the way the data
  // directory does (`pathsOf` with the extensions)
  if (!TEXTURE_EXTENSION_END.test(name)) {
    return undefined
  }

  const stem = name.replace(TEXTURE_EXTENSION_END, '')

  for (const extension of TEXTURE_EXTENSIONS) {
    const candidate = byName.get(`${stem}${extension}`)

    if (candidate !== undefined) {
      return candidate
    }
  }

  return undefined
}

/**
 * Opens a zip, and gives a reader of its files.
 *
 * @remarks
 * The archive is read once, and the index of the files is built once: the models of a level ask for their FTL and every
 * texture container of them, so a reader that opened the zip for each of them would parse it a hundred times.
 *
 * @param data The bytes of the zip.
 *
 * @returns The reader of the files of the zip.
 */
export async function zipFilesOf(data: ArrayBuffer): Promise<ZipFiles> {
  const archive = await JSZip.loadAsync(data)
  const byPath = new Map<string, JSZip.JSZipObject>()
  const byName = new Map<string, JSZip.JSZipObject>()

  for (const entry of Object.values(archive.files)) {
    if (entry.dir) {
      continue
    }

    const path = entry.name.toLowerCase()

    byPath.set(path, entry)

    const name = baseNameOf(path)

    // the first file of a name wins: two files of one name are a zip the tools do not write
    if (!byName.has(name)) {
      byName.set(name, entry)
    }
  }

  return {
    read: async (path: string): Promise<ArrayBuffer | undefined> => {
      const entry = entryOf(path.toLowerCase(), byPath, byName)

      if (entry === undefined) {
        return undefined
      }

      return await entry.async('arraybuffer')
    },
    readByPath: async (path: string): Promise<ArrayBuffer | undefined> => {
      const entry = entryOfPath(path.toLowerCase(), byPath)

      if (entry === undefined) {
        return undefined
      }

      return await entry.async('arraybuffer')
    },
  }
}
