import JSZip from 'jszip'
import { t as tr } from '../../i18n/i18n.ts'
import { TEXTURE_EXTENSIONS } from './dataDir/url.ts'

/**
 * One file of an archive.
 */
export type ArchiveEntry = {
  /**
   * The path of the file inside the archive, with slashes and without a common top-level folder.
   */
  readonly path: string
  /**
   * The size of the file in bytes; zero when the archive does not say it before reading.
   */
  readonly size: number
}

/**
 * A reader of an archive and its files.
 */
export type Archive = {
  /**
   * The files of the archive, in the order the archive keeps them.
   */
  readonly entries: readonly ArchiveEntry[]
  /**
   * Reads a file of the archive, by its path, the end of its path, or its name.
   *
   * @param path The path of the file, like `graph/obj3d/textures/[stone]_wall1.jpg`.
   *
   * @returns The bytes of the file, or `undefined` when the archive has none.
   */
  readonly read: (path: string) => Promise<ArrayBuffer | undefined>
  /**
   * Reads a file of the archive by its path: the exact one, or the end of it.
   *
   * @param path The path of the file, like `graph/obj3d/interactive/npc/human_base/human_base.asl`.
   *
   * @returns The bytes of the file, or `undefined` when the archive has no such path.
   */
  readonly readByPath: (path: string) => Promise<ArrayBuffer | undefined>
  /**
   * Closes the reader of the archive.
   *
   * @remarks
   * A ZIP is read by JSZip and has nothing to close; a RAR, 7z or TAR is read by the worker of libarchive, which is
   * released when its files were extracted or when the archive is dropped.
   */
  readonly close: () => Promise<void>
}

/**
 * The archive formats the editor reads.
 */
export type ArchiveFormat = '7z' | 'gzip' | 'rar' | 'tar' | 'unknown' | 'zip'

/**
 * The extensions a texture file may carry: the game stores a `.bmp` of an FTL as a `.jpg` of the data directory.
 */
const TEXTURE_EXTENSION_END = /\.(?:jpe?g|bmp|png|tga)$/iu

/**
 * The folders that are the root of a mod's data directory.
 *
 * @remarks
 * A RAR or ZIP of a mod may keep the data tree under one folder of its own (`The Ylsid Cathedral/graph/…`). That folder
 * is not a part of the data directory, so it is stripped from the paths of the files; the folders the game reads from
 * are kept.
 */
const DATA_ROOT_FOLDERS = new Set(['game', 'graph', 'localisation', 'editor'])

/**
 * A file of an archive, before the common folder of the archive is stripped.
 */
type RawArchiveEntry = {
  /**
   * The path of the file as the archive has it, with slashes.
   */
  readonly path: string
  /**
   * The size of the file in bytes.
   */
  readonly size: number
  /**
   * Reads the bytes of the file.
   *
   * @returns The bytes, or `undefined` when the archive no longer has it.
   */
  readonly read: () => Promise<ArrayBuffer | undefined>
}

/**
 * The module of libarchive.js, with the few methods the reader uses.
 */
type LibArchiveModule = {
  readonly Archive: {
    readonly init?: (options: { readonly workerUrl: string }) => unknown
    readonly open: (file: File) => Promise<LibArchiveReader>
  }
}

/**
 * A libarchive reader of an opened archive.
 */
type LibArchiveReader = {
  /**
   * Lists the files of the archive.
   *
   * @returns The entries, with the path of the folder and the file.
   */
  readonly getFilesArray: () => Promise<LibArchiveFile[]>
  /**
   * Extracts every file of the archive and releases the worker.
   *
   * @returns The extracted files, nested by their path.
   */
  readonly extractFiles: () => Promise<unknown>
  /**
   * Releases the worker of the archive.
   */
  readonly close: () => Promise<void>
}

/**
 * One entry libarchive lists.
 */
type LibArchiveFile = {
  /**
   * The folder of the file inside the archive, ending with a slash (or empty at the root).
   */
  readonly path: string
  /**
   * The file itself: a compressed entry before extraction, and a `File` after it.
   */
  readonly file: {
    readonly name: string
    readonly size?: number
    readonly arrayBuffer?: () => Promise<ArrayBuffer>
  }
}

/**
 * The archives already opened, by the bytes they were read from.
 *
 * @remarks
 * The readers of a level (the models, the textures, the scripts, the minimap, the export) ask for the same archive many
 * times. A ZIP read by JSZip only lists its index once, and a RAR read by libarchive starts a worker once; the bytes of
 * the archive are the handle the readers share, so they are the key of the cache.
 */
const openArchives = new WeakMap<ArrayBuffer, Promise<Archive>>()

/**
 * Closes an archive that has nothing to close.
 *
 * @returns A promise that is already resolved.
 */
async function closeNothing(): Promise<void> {
  await Promise.resolve()
}

/**
 * Reads the magic bytes of an archive.
 *
 * @param data The bytes of the archive.
 * @param at The offset of the first byte to compare.
 * @param expected The bytes to find.
 *
 * @returns True when the bytes at the offset are the expected ones.
 */
function hasMagicOf(data: ArrayBuffer, at: number, expected: readonly number[]): boolean {
  if (data.byteLength < at + expected.length) {
    return false
  }

  const bytes = new Uint8Array(data, at, expected.length)

  return expected.every((value, index) => {
    return bytes[index] === value
  })
}

/**
 * Tells the format of an archive from its magic bytes.
 *
 * @param data The bytes of the archive.
 *
 * @returns The format, or `unknown` when no signature matches.
 */
export function archiveFormatOf(data: ArrayBuffer): ArchiveFormat {
  const bytes = new Uint8Array(data)
  const first = bytes[0]
  const second = bytes[1]

  if (first === 0x50 && second === 0x4b) {
    return 'zip'
  }

  if (hasMagicOf(data, 0, [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07])) {
    return 'rar'
  }

  if (hasMagicOf(data, 0, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) {
    return '7z'
  }

  if (hasMagicOf(data, 0, [0x1f, 0x8b])) {
    return 'gzip'
  }

  if (hasMagicOf(data, 257, [0x75, 0x73, 0x74, 0x61, 0x72])) {
    return 'tar'
  }

  return 'unknown'
}

/**
 * Normalizes a path inside an archive.
 *
 * @param path The path as the archive writes it.
 *
 * @returns The path with slashes and no empty or climbing segment, or `undefined` when the path escapes its root.
 */
function normalizedPathOf(path: string): string | undefined {
  const parts = path
    .replaceAll('\\', '/')
    .split('/')
    .filter((part) => {
      return part !== '' && part !== '.'
    })

  if (parts.includes('..')) {
    return undefined
  }

  return parts.join('/')
}

/**
 * Strips the common top-level folder of an archive's files.
 *
 * @remarks
 * A mod archived with its own folder (`The Ylsid Cathedral/graph/…`, `The Ylsid Cathedral/game/…`) would otherwise write
 * its files outside the paths the game reads. Only a folder that is not one of the data directories of the game is
 * stripped, so an archive that starts at `graph/` or `game/` keeps its root.
 *
 * @param entries The files of the archive.
 *
 * @returns The files with the common folder removed, when there is one.
 */
function withoutCommonRootOf(entries: readonly RawArchiveEntry[]): RawArchiveEntry[] {
  const first = entries[0]

  if (first === undefined) {
    return []
  }

  const slash = first.path.indexOf('/')

  if (slash <= 0) {
    return [...entries]
  }

  const root = first.path.slice(0, slash)

  if (DATA_ROOT_FOLDERS.has(root.toLowerCase())) {
    return [...entries]
  }

  const prefix = `${root}/`

  if (
    entries.some((entry) => {
      return !entry.path.startsWith(prefix)
    })
  ) {
    return [...entries]
  }

  return entries.map((entry) => {
    return { ...entry, path: entry.path.slice(prefix.length) }
  })
}

/**
 * Reads the name of a file of an archive path.
 *
 * @param path The path inside the archive.
 *
 * @returns The last segment of the path.
 */
function baseNameOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

/**
 * Finds a file of an archive by its path alone.
 *
 * @param wanted The lower case path.
 * @param byPath The files of the archive, by their lower case path.
 *
 * @returns The file, or `undefined` when the archive has no such path.
 */
function entryOfPath(wanted: string, byPath: ReadonlyMap<string, RawArchiveEntry>): RawArchiveEntry | undefined {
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
 * Finds a file of an archive by its path, its name, or the stem of its texture.
 *
 * @param wanted The lower case path.
 * @param byPath The files of the archive, by their lower case path.
 * @param byName The files of the archive, by their lower case name.
 *
 * @returns The file, or `undefined` when the archive has none.
 */
function entryOf(
  wanted: string,
  byPath: ReadonlyMap<string, RawArchiveEntry>,
  byName: ReadonlyMap<string, RawArchiveEntry>,
): RawArchiveEntry | undefined {
  const byItsPath = entryOfPath(wanted, byPath)

  if (byItsPath !== undefined) {
    return byItsPath
  }

  const name = baseNameOf(wanted)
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

/**
 * Builds the reader of an archive from its files.
 *
 * @param rawEntries The files of the archive.
 * @param close Closes the underlying reader.
 *
 * @returns The reader, with the index of the files and the common folder removed.
 */
function readerOf(rawEntries: readonly RawArchiveEntry[], close: () => Promise<void>): Archive {
  const entries = withoutCommonRootOf(rawEntries)
  const byPath = new Map<string, RawArchiveEntry>()
  const byName = new Map<string, RawArchiveEntry>()

  for (const entry of entries) {
    const path = entry.path.toLowerCase()

    if (byPath.has(path)) {
      continue
    }

    byPath.set(path, entry)

    const name = baseNameOf(path)

    if (!byName.has(name)) {
      byName.set(name, entry)
    }
  }

  return {
    entries: entries
      .filter((entry) => {
        return byPath.get(entry.path.toLowerCase()) === entry
      })
      .map((entry) => {
        return { path: entry.path, size: entry.size }
      }),
    read: async (path: string): Promise<ArrayBuffer | undefined> => {
      const normalized = normalizedPathOf(path)

      if (normalized === undefined || normalized === '') {
        return undefined
      }

      const entry = entryOf(normalized.toLowerCase(), byPath, byName)

      if (entry === undefined) {
        return undefined
      }

      return await entry.read()
    },
    readByPath: async (path: string): Promise<ArrayBuffer | undefined> => {
      const normalized = normalizedPathOf(path)

      if (normalized === undefined || normalized === '') {
        return undefined
      }

      const entry = entryOfPath(normalized.toLowerCase(), byPath)

      if (entry === undefined) {
        return undefined
      }

      return await entry.read()
    },
    close,
  }
}

/**
 * Reads the size of a ZIP entry before reading it.
 *
 * @param entry The entry of JSZip.
 *
 * @returns The uncompressed size, or zero when JSZip does not expose it.
 */
function zipSizeOf(entry: JSZip.JSZipObject): number {
  const internal = entry as unknown as { readonly _data?: { readonly uncompressedSize?: number } }

  return internal._data?.uncompressedSize ?? 0
}

/**
 * Opens a ZIP with JSZip.
 *
 * @param data The bytes of the ZIP.
 *
 * @returns The reader of its files.
 */
async function zipArchiveOf(data: ArrayBuffer): Promise<Archive> {
  const archive = await JSZip.loadAsync(data)
  const rawEntries: RawArchiveEntry[] = []
  const seen = new Set<string>()

  for (const entry of Object.values(archive.files)) {
    if (entry.dir) {
      continue
    }

    const path = normalizedPathOf(entry.name)

    if (path === undefined || path === '') {
      continue
    }

    const lower = path.toLowerCase()

    if (seen.has(lower)) {
      continue
    }

    seen.add(lower)
    rawEntries.push({
      path,
      size: zipSizeOf(entry),
      read: async (): Promise<ArrayBuffer> => {
        return await entry.async('arraybuffer')
      },
    })
  }

  return readerOf(rawEntries, closeNothing)
}

/**
 * Tells whether the code runs in a browser, where libarchive starts a Web Worker.
 *
 * @returns True in a browser page, false in the Node tests.
 */
function inBrowser(): boolean {
  return typeof window !== 'undefined' && typeof Worker !== 'undefined'
}

/**
 * The URL of the worker bundle of libarchive in the editor.
 *
 * @returns The URL under the base of the build.
 */
function libarchiveWorkerUrlOf(): string {
  const base = (import.meta as { readonly env?: { readonly BASE_URL?: string } }).env?.BASE_URL ?? '/editor/'
  const root = new URL(base, globalThis.location.origin)
  const worker = new URL('libarchive/worker-bundle.js', root)

  return worker.href
}

/**
 * Loads libarchive.js, the browser build in the page and the Node build in the tests.
 *
 * @returns The module with the archive reader.
 */
async function libArchiveOf(): Promise<LibArchiveModule> {
  if (!inBrowser()) {
    const nodeEntry = ['libarchive.js', 'dist', 'libarchive-node.mjs'].join('/')

    // the comment tells Vite to leave the Node entry alone: it is never imported in the page
    // eslint-disable-next-line jsdoc/no-bad-blocks -- Vite reads the @vite-ignore marker of the dynamic import
    return (await import(/* @vite-ignore */ nodeEntry)) as LibArchiveModule
  }

  const module = (await import('libarchive.js')) as unknown as LibArchiveModule

  module.Archive.init?.({ workerUrl: libarchiveWorkerUrlOf() })

  return module
}

/**
 * Opens a RAR, 7z or TAR archive with libarchive.js.
 *
 * @param data The bytes of the archive.
 *
 * @returns The reader of its files.
 */
async function libArchiveArchiveOf(data: ArrayBuffer): Promise<Archive> {
  const module = await libArchiveOf()
  const reader = await module.Archive.open(new File([data], 'archive', { type: 'application/octet-stream' }))
  const listed = await reader.getFilesArray()
  const seen = new Set<string>()
  let extracted: Map<string, ArrayBuffer> | undefined
  let closed = false

  const listedEntries: Array<{ readonly path: string; readonly size: number; readonly lower: string }> = []

  for (const item of listed) {
    const path = normalizedPathOf(`${item.path}${item.file.name}`)

    if (path === undefined || path === '') {
      continue
    }

    const lower = path.toLowerCase()

    if (seen.has(lower)) {
      continue
    }

    seen.add(lower)
    listedEntries.push({ path, size: item.file.size ?? 0, lower })
  }

  /**
   * Extracts the files of the archive once, and keeps their bytes by path.
   *
   * @returns The bytes of every file, by its lower case path.
   */
  async function extractedFilesOf(): Promise<Map<string, ArrayBuffer>> {
    if (extracted !== undefined) {
      return extracted
    }

    await reader.extractFiles()

    const files = await reader.getFilesArray()
    const bytes = new Map<string, ArrayBuffer>()

    for (const file of files) {
      const filePath = normalizedPathOf(`${file.path}${file.file.name}`)

      if (filePath === undefined || bytes.has(filePath.toLowerCase())) {
        continue
      }

      const content = file.file.arrayBuffer

      if (content === undefined) {
        continue
      }

      bytes.set(filePath.toLowerCase(), await content.call(file.file))
    }

    extracted = bytes
    closed = true
    await reader.close()

    return extracted
  }

  const rawEntries = listedEntries.map((item) => {
    return {
      path: item.path,
      size: item.size,
      read: async (): Promise<ArrayBuffer | undefined> => {
        const bytes = await extractedFilesOf()

        return bytes.get(item.lower)
      },
    }
  })

  return readerOf(rawEntries, async (): Promise<void> => {
    if (closed) {
      return
    }

    closed = true
    await reader.close()
  })
}

/**
 * Opens an archive and gives a reader of its files.
 *
 * @remarks
 * The format is read from the magic bytes, not from a file name: a ZIP keeps JSZip, and a RAR, 7z or TAR (including a
 * `.tar.gz`) is read by libarchive.js in a worker. The archive is cached by its bytes, so a level that reads its
 * models, textures, scripts and minimap opens it once.
 *
 * @param data The bytes of the archive.
 *
 * @returns The reader of the files of the archive.
 *
 * @throws When the bytes are not an archive the editor can read.
 */
export async function openArchive(data: ArrayBuffer): Promise<Archive> {
  const cached = openArchives.get(data)

  if (cached !== undefined) {
    return await cached
  }

  const opening = (async (): Promise<Archive> => {
    const format = archiveFormatOf(data)

    if (format === 'zip') {
      return await zipArchiveOf(data)
    }

    if (format === 'unknown') {
      throw new Error(tr('ui.modules.level.source.archive.theFileIsNotASupportedArchive'))
    }

    return await libArchiveArchiveOf(data)
  })()

  openArchives.set(data, opening)

  return await opening
}

/**
 * Closes an archive and drops it from the cache.
 *
 * @remarks
 * The reader of a level closes the archive when the level can not be read out of it; dropping it from the cache makes
 * a later try open the bytes again, instead of using a reader that was already closed.
 *
 * @param data The bytes of the archive.
 */
export async function closeArchiveOf(data: ArrayBuffer): Promise<void> {
  const opening = openArchives.get(data)

  if (opening === undefined) {
    return
  }

  openArchives.delete(data)

  const archive = await opening.catch((): undefined => {
    return undefined
  })

  if (archive !== undefined) {
    await archive.close()
  }
}
