import { TEXTURE_EXTENSIONS } from '../source/dataDir/url.ts'
import type { ZipFiles } from '../source/zipFiles.ts'

/**
 * The extensions a texture file may carry: a `.bmp` of an FTL may be a `.jpg` of the data directory.
 */
const TEXTURE_EXTENSION_END = /\.(?:jpe?g|bmp|png|tga)$/iu

/**
 * The alphabet of base64.
 */
const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/**
 * The index of every letter of the base64 alphabet.
 */
const BASE64_VALUES = new Map(
  [...BASE64_ALPHABET].map((character, index) => {
    return [character, index] as const
  }),
)

/**
 * Reads the name of a file of a path.
 *
 * @param path The full path whose last segment names the file.
 *
 * @returns The last segment of the path.
 */
function baseNameOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

/**
 * Reads the bytes of a file, in base64.
 *
 * @remarks
 * The history records are JSON: the bytes of the model and the scripts of a copied entity go into the step in base64,
 * so a reload can replay the step with the files again. The map keeps the decoded bytes, not the text.
 *
 * @param bytes The raw file bytes to encode.
 *
 * @returns The base64 text of those bytes.
 */
export function base64OfBytes(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes)
  let result = ''

  for (let index = 0; index < view.length; index = index + 3) {
    const first = view[index] ?? 0
    const second = view[index + 1] ?? 0
    const third = view[index + 2] ?? 0
    const triplet = (first << 16) | (second << 8) | third

    result = result + BASE64_ALPHABET[(triplet >> 18) & 0x3f]
    result = result + BASE64_ALPHABET[(triplet >> 12) & 0x3f]

    if (index + 1 < view.length) {
      result = result + BASE64_ALPHABET[(triplet >> 6) & 0x3f]
    } else {
      result = result + '='
    }

    if (index + 2 < view.length) {
      result = result + BASE64_ALPHABET[triplet & 0x3f]
    } else {
      result = result + '='
    }
  }

  return result
}

/**
 * Decodes the base64 of a file of a history record.
 *
 * @param base64 The base64 text of a file from a history record.
 *
 * @returns The raw file bytes that the text encoded.
 */
export function bytesOfBase64(base64: string): ArrayBuffer {
  const clean = [...base64]
    .filter((character) => {
      return BASE64_VALUES.has(character)
    })
    .join('')
  const bytes = new Uint8Array(Math.ceil((clean.length * 3) / 4))
  let buffer = 0
  let bits = 0
  let index = 0

  for (const character of clean) {
    const value = BASE64_VALUES.get(character)

    if (value === undefined) {
      continue
    }

    buffer = (buffer << 6) | value
    bits = bits + 6

    if (bits >= 8) {
      bits = bits - 8
      bytes[index] = (buffer >> bits) & 0xff
      index = index + 1
      buffer = buffer & ((1 << bits) - 1)
    }
  }

  return bytes.slice(0, index).buffer
}

/**
 * Wraps the reader of the zip of a level with the assets of the level.
 *
 * @remarks
 * A level has its files in the zip it came from, and the editor can add more to it: a cross-level copy of an entity
 * brings its model and its scripts, and the map holds them in its assets (TODO 463). The two are read as one file
 * system: the files of the map win over the zip, the way the zip wins over the data directory in the readers of the
 * view and of the script dialog.
 *
 * @param zipFiles The reader of the zip of the level, when it came from one.
 * @param assets The assets of the level, by their lower case path.
 *
 * @returns The combined reader, or `undefined` when the level has neither a zip nor an asset.
 */
export function zipFilesWithAssetsOf(
  zipFiles: ZipFiles | undefined,
  assets: ReadonlyMap<string, ArrayBuffer>,
): ZipFiles | undefined {
  if (zipFiles === undefined && assets.size === 0) {
    return undefined
  }

  const byPath = new Map<string, ArrayBuffer>()
  const byName = new Map<string, ArrayBuffer>()

  for (const [path, bytes] of assets) {
    const lower = path.toLowerCase()

    byPath.set(lower, bytes)

    const name = baseNameOf(lower)

    if (!byName.has(name)) {
      byName.set(name, bytes)
    }
  }

  /**
   * Reads a file of the assets by its path.
   *
   * @param path The path of the file.
   *
   * @returns The bytes, or `undefined` when the assets have no such path.
   */
  function assetAtPathOf(path: string): ArrayBuffer | undefined {
    const wanted = path.toLowerCase()
    const exact = byPath.get(wanted)

    if (exact !== undefined) {
      return exact
    }

    const suffix = `/${wanted}`

    for (const [candidate, bytes] of byPath) {
      if (candidate.endsWith(suffix)) {
        return bytes
      }
    }

    return undefined
  }

  /**
   * Reads a file of the assets by its path, its name or the stem of its texture.
   *
   * @param path The path or the name of the file.
   *
   * @returns The bytes, or `undefined` when the assets have no such file.
   */
  function assetOf(path: string): ArrayBuffer | undefined {
    const byItsPath = assetAtPathOf(path)

    if (byItsPath !== undefined) {
      return byItsPath
    }

    const name = baseNameOf(path.toLowerCase())
    const byItsName = byName.get(name)

    if (byItsName !== undefined) {
      return byItsName
    }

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

  return {
    read: async (path: string): Promise<ArrayBuffer | undefined> => {
      const fromAssets = assetOf(path)

      if (fromAssets !== undefined) {
        return fromAssets
      }

      if (zipFiles === undefined) {
        return undefined
      }

      return await zipFiles.read(path)
    },
    readByPath: async (path: string): Promise<ArrayBuffer | undefined> => {
      const fromAssets = assetAtPathOf(path)

      if (fromAssets !== undefined) {
        return fromAssets
      }

      if (zipFiles === undefined) {
        return undefined
      }

      return await zipFiles.readByPath(path)
    },
  }
}
