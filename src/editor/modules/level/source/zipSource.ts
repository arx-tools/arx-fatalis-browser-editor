import {
  EDITOR_GROUPS_PATH,
  EDITOR_ROOMS_PATH,
  groupsOfEditorFile,
  roomNamesOfEditorFile,
  type EditorGroup,
} from '../../editorFiles.ts'
import type { StoredRoomNames } from '../../rooms/roomNamesStorage.ts'
import { MANIFEST_NAME, manifestOf, type LevelManifest } from '../../../../generator/manifest.ts'
import { t as tr } from '../../i18n/i18n.ts'
import {
  EDITOR_FOLDER,
  editorSettingsOfValue,
  ROOMS_SOURCE_PATH,
  SETTINGS_PATH,
  SOURCE_FOLDER,
  type EditorSettings,
} from './editorSettings.ts'
import type { LevelFiles, LevelSource } from './levelSource.ts'
import { closeArchiveOf, openArchive, type Archive, type ArchiveEntry } from './archive.ts'

/**
 * The extensions of the three files a level is made of.
 *
 * @remarks
 * An archive of a level is not only the level: it carries the textures, the sounds, the scripts and the models of the
 * level too (a sample has 193 files), so the three are found by their extension and their name, not on a fixed path.
 */
const LEVEL_EXTENSIONS = ['dlf', 'fts', 'llf'] as const

/**
 * One of the three file extensions of a level.
 */
type LevelExtension = (typeof LEVEL_EXTENSIONS)[number]

/**
 * The three files of a level, and the paths they came from.
 */
type LevelFileSelection = {
  readonly files: LevelFiles
  readonly paths: readonly string[]
}

/**
 * A level read out of an archive.
 */
export type ZipLevel = {
  /**
   * What the level is called: the name of the manifest, or the name of the archive.
   */
  readonly label: string
  readonly files: LevelFiles
  /**
   * The manifest of the archive, when it has one.
   */
  readonly manifest: LevelManifest | undefined
  /**
   * The state the editor kept in the archive, when it kept one.
   */
  readonly settings: EditorSettings | undefined
  /**
   * The names of the rooms the archive carried, when it carried them.
   */
  readonly rooms: StoredRoomNames | undefined
  /**
   * The groups of the faces the archive carried, when it carried them.
   */
  readonly groups: readonly EditorGroup[] | undefined
  /**
   * The `.rooms` source the archive carried, when it carried one.
   */
  readonly roomsSource: string | undefined
}

/**
 * The paths of the level files the archive of a screen carried, by the bytes of the archive.
 *
 * @remarks
 * The export keeps the other files of the source archive, and must not keep the old copies of the three level files
 * beside the result it writes. The reader of the level found which three entries of the archive it read; the export
 * reads them back from here, so it can leave them out when the level gets another index.
 */
const sourceLevelPaths = new WeakMap<ArrayBuffer, readonly string[]>()

/**
 * The paths of the level files of an archive, once its level was read.
 *
 * @param data The bytes of the archive.
 *
 * @returns The paths of the three level files, or an empty list when the archive has not been read as a level.
 */
export function sourceLevelPathsOf(data: ArrayBuffer): readonly string[] {
  return sourceLevelPaths.get(data) ?? []
}

/**
 * Reads the name of a file of an archive path.
 *
 * @param path The path inside the archive.
 *
 * @returns The part after the last slash.
 */
function baseNameOf(path: string): string {
  return path.split('/').at(-1) ?? path
}

/**
 * Reads the name of the folder an archive path is in.
 *
 * @param path The path inside the archive.
 *
 * @returns The name of the folder that holds the file, or an empty string when it is at the root.
 */
function folderNameOf(path: string): string {
  return path.split('/').at(-2) ?? ''
}

/**
 * Tells whether a path is under a folder of the archive.
 *
 * @param path The path inside the archive.
 * @param folder The folder, with its trailing slash, like `editor/`.
 *
 * @returns True when the path is in the folder, at the root or under a top-level folder.
 */
function isUnderFolderOf(path: string, folder: string): boolean {
  const lower = path.toLowerCase()
  const wanted = folder.toLowerCase()

  return lower.startsWith(wanted) || lower.includes(`/${wanted}`)
}

/**
 * Tells whether an archive path has an extension, ignoring the case.
 *
 * @param path The path inside the archive.
 * @param extension The extension to look for, without the dot.
 *
 * @returns True when the path ends with the extension.
 */
function hasExtension(path: string, extension: LevelExtension): boolean {
  return path.toLowerCase().endsWith(`.${extension}`)
}

/**
 * Decodes bytes of a text file.
 *
 * @param bytes The bytes of the file.
 *
 * @returns The UTF-8 text of the file.
 */
function textOf(bytes: ArrayBuffer): string {
  return new TextDecoder().decode(bytes)
}

/**
 * Reads the manifest of an archive.
 *
 * @remarks
 * A manifest that is not there, or one that is not a JSON object, is **not** an error: the loader finds the three
 * files without it, and the manifest only makes the level self-describing.
 *
 * @param archive The archive to read.
 *
 * @returns The manifest, or `undefined` when the archive has none.
 */
async function readManifest(archive: Archive): Promise<LevelManifest | undefined> {
  const entry = archive.entries.find((file) => {
    return baseNameOf(file.path).toLowerCase() === MANIFEST_NAME
  })

  if (entry === undefined) {
    return undefined
  }

  const bytes = await archive.readByPath(entry.path)

  if (bytes === undefined) {
    return undefined
  }

  let parsed: unknown

  try {
    parsed = JSON.parse(textOf(bytes))
  } catch {
    return undefined
  }

  return manifestOf(parsed)
}

/**
 * Reads the files of an archive that may hold a level, in a stable order.
 *
 * @param archive The archive to read.
 *
 * @returns The entries that are not folders and not the editor's own, sorted by their path, so the same archive always
 * gives the same level.
 */
function entriesOf(archive: Archive): ArchiveEntry[] {
  return archive.entries
    .filter((entry) => {
      return !isUnderFolderOf(entry.path, EDITOR_FOLDER)
    })
    .toSorted((one, other) => {
      return one.path.localeCompare(other.path)
    })
}

/**
 * Reads the candidates of one of the three files of a level.
 *
 * @remarks
 * An archive of a level may hold more than one level, and the game keeps the very scene under a `levels` folder, so the
 * candidates there come first. The manifest decides between those: its `files` list is what the generator wrote down as
 * the level, so the files it names win over the ones it does not.
 *
 * @param entries The files of the archive.
 * @param extension The extension to look for.
 * @param mentioned The base names the manifest lists, in lower case.
 *
 * @returns The matching files, the best first.
 */
function candidatesOf(
  entries: readonly ArchiveEntry[],
  extension: LevelExtension,
  mentioned: ReadonlySet<string>,
): ArchiveEntry[] {
  const matching = entries.filter((entry) => {
    return hasExtension(entry.path, extension)
  })
  const inLevels = matching.filter((entry) => {
    return entry.path.toLowerCase().includes('/levels/')
  })
  const inManifest = matching.filter((entry) => {
    return mentioned.has(baseNameOf(entry.path).toLowerCase())
  })

  // the order of the preference is the order of the filters: a level under `levels` that the manifest names first,
  // then whatever the manifest names, then the rest under `levels`, then the plain extension match
  const named = inLevels.filter((entry) => {
    return inManifest.includes(entry)
  })

  return [...named, ...inManifest, ...inLevels, ...matching]
}

/**
 * Picks the file of a level: the one the name of the level asks for, or the best candidate.
 *
 * @param candidates The files with the extension of the one to pick, the best first.
 * @param name The name of the level (the folder of its scene), or `undefined` when there is none yet.
 *
 * @returns The file, or `undefined` when the archive has none with that extension.
 */
function pick(candidates: readonly ArchiveEntry[], name: string | undefined): ArchiveEntry | undefined {
  if (name === undefined) {
    return candidates[0]
  }

  const named = candidates.find((entry) => {
    return baseNameOf(entry.path).toLowerCase().startsWith(`${name.toLowerCase()}.`)
  })

  return named ?? candidates[0]
}

/**
 * Reads the bytes of an entry of an archive.
 *
 * @param archive The archive to read.
 * @param entry The entry to read.
 *
 * @returns The bytes of the file.
 *
 * @throws When the archive no longer has the file it listed.
 */
async function bytesOfEntryOf(archive: Archive, entry: ArchiveEntry): Promise<ArrayBuffer> {
  const bytes = await archive.readByPath(entry.path)

  if (bytes === undefined) {
    throw new Error(tr('ui.modules.level.source.zipSource.theArchiveHasNoP0', { p0: entry.path }))
  }

  return bytes
}

/**
 * Reads the three files of the level out of an archive.
 *
 * @param archive The archive to read.
 * @param entries The files of the archive to read the level from.
 * @param mentioned The base names the manifest lists, in lower case.
 * @param label The name of the archive, for the error messages.
 *
 * @returns The three packed files and their paths.
 *
 * @throws When the entries have no file with one of the three extensions: the three are what a level is, and an
 * archive without one of them is not a level.
 */
async function levelFilesOf(
  archive: Archive,
  entries: readonly ArchiveEntry[],
  mentioned: ReadonlySet<string>,
  label: string,
): Promise<LevelFileSelection> {
  const candidates = new Map<LevelExtension, ArchiveEntry[]>()

  for (const extension of LEVEL_EXTENSIONS) {
    candidates.set(extension, candidatesOf(entries, extension, mentioned))
  }

  const scene = candidates.get('fts')?.[0]

  if (scene === undefined) {
    throw new Error(tr('ui.modules.level.source.zipSource.theArchiveP0HasNoFtsFileItIsNotALevelOfArx', { p0: label }))
  }

  // the folder of the scene is the name of the level: the generator writes `levels/<level>/fast.fts` and
  // `levels/<level>/<level>.dlf`, so the name of the folder is the name of the two files beside it
  const name = folderNameOf(scene.path)
  const dlf = pick(candidates.get('dlf') ?? [], name)
  const llf = pick(candidates.get('llf') ?? [], name)

  if (dlf === undefined) {
    throw new Error(
      tr('ui.modules.level.source.zipSource.theArchiveP0HasNoDlfFileALevelNeedsADlfAnFtsAndAnLlf', { p0: label }),
    )
  }

  if (llf === undefined) {
    throw new Error(
      tr('ui.modules.level.source.zipSource.theArchiveP0HasNoLlfFileALevelNeedsADlfAnFtsAndAnLlf', { p0: label }),
    )
  }

  const [dlfData, ftsData, llfData] = await Promise.all([
    bytesOfEntryOf(archive, dlf),
    bytesOfEntryOf(archive, scene),
    bytesOfEntryOf(archive, llf),
  ])

  return {
    files: { dlf: dlfData, fts: ftsData, llf: llfData },
    paths: [scene.path, dlf.path, llf.path],
  }
}

/**
 * Reads the source the editor kept in the archive, when it kept one.
 *
 * @remarks
 * The folder holds the level the steps were made on, under the paths of the installed game: it is the level the editor
 * opens when it has the steps too, so the replay lands on the level it was made for. A folder without the three files
 * says nothing, and the level of the archive is read instead.
 *
 * @param archive The archive to read.
 * @param entries The files of the archive, the editor's own folder among them.
 * @param label The name of the archive, for the error messages.
 *
 * @returns The three packed files of the source, or `undefined` when the archive carries none.
 *
 * @throws When the folder has files but not the three of a level.
 */
async function sourceFilesOf(
  archive: Archive,
  entries: readonly ArchiveEntry[],
  label: string,
): Promise<LevelFiles | undefined> {
  const source = entries.filter((entry) => {
    return isUnderFolderOf(entry.path, SOURCE_FOLDER)
  })

  if (source.length === 0) {
    return undefined
  }

  const selection = await levelFilesOf(archive, source, new Set(), label)

  return selection.files
}

/**
 * Reads the state the editor kept in the archive.
 *
 * @remarks
 * The file holds the pose of the camera and the steps of the level, in the shape the browser stores them, so the same
 * reader reads an archive and a reload. A file of another build (or a broken one) is dropped: the level opens on the
 * files of the archive, without a pose and without steps.
 *
 * @param archive The archive to read.
 *
 * @returns The state, or `undefined` when the archive has none.
 */
async function readSettings(archive: Archive): Promise<EditorSettings | undefined> {
  const bytes = await archive.readByPath(SETTINGS_PATH)

  if (bytes === undefined) {
    return undefined
  }

  let parsed: unknown

  try {
    parsed = JSON.parse(textOf(bytes))
  } catch {
    return undefined
  }

  return editorSettingsOfValue(parsed)
}

/**
 * Reads one json file the editor keeps in the archive.
 *
 * @remarks
 * A missing file, or one that is not JSON, says nothing: the level opens without what the file would have said, and the
 * caller drops the value with its own reader (a version or a shape the build does not know).
 *
 * @param archive The archive to read.
 * @param path The path of the file inside the archive.
 *
 * @returns The parsed value, or `undefined` when the file is not there or is not JSON.
 */
async function readEditorJson(archive: Archive, path: string): Promise<unknown> {
  const bytes = await archive.readByPath(path)

  if (bytes === undefined) {
    return undefined
  }

  try {
    return JSON.parse(textOf(bytes)) as unknown
  } catch {
    return undefined
  }
}

/**
 * Reads one text file the editor keeps in the archive.
 *
 * @param archive The archive to read.
 * @param path The path of the file inside the archive.
 *
 * @returns The text, or `undefined` when the file is not there.
 */
async function readEditorText(archive: Archive, path: string): Promise<string | undefined> {
  const bytes = await archive.readByPath(path)

  if (bytes === undefined) {
    return undefined
  }

  return textOf(bytes)
}

/**
 * Reads a level out of an archive.
 *
 * @remarks
 * The archive keeps the layout of the installed game (the scene under `game/graph/levels`, the description beside it) and
 * carries assets that are not a level of their own: the textures, the sounds, the scripts and the models. Only the
 * three level files are read here; the rest is left in the archive for the export.
 *
 * @param data The bytes of the archive.
 * @param label The name of the archive, which the manifest can override with the name of the level.
 *
 * @returns The three files and what the manifest said about them.
 *
 * @throws When the archive can not be read, or when it has no .dlf, .fts and .llf in it.
 */
export async function readLevelFromZip(data: ArrayBuffer, label: string): Promise<ZipLevel> {
  let archive: Archive

  try {
    archive = await openArchive(data)
  } catch {
    throw new Error(tr('ui.modules.level.source.zipSource.theFileP0IsNotASupportedArchive', { p0: label }))
  }

  try {
    const manifest = await readManifest(archive)
    const mentioned = new Set(
      (manifest?.files ?? []).map((path) => {
        return baseNameOf(path.replaceAll('\\', '/')).toLowerCase()
      }),
    )
    const selection = await levelFilesOf(archive, entriesOf(archive), mentioned, label)

    sourceLevelPaths.set(data, selection.paths)

    const settings = await readSettings(archive)
    const rooms = roomNamesOfEditorFile(await readEditorJson(archive, EDITOR_ROOMS_PATH))
    const groups = groupsOfEditorFile(await readEditorJson(archive, EDITOR_GROUPS_PATH))
    const roomsSource = await readEditorText(archive, ROOMS_SOURCE_PATH)

    // the source and the steps are one idea: the steps are indices of the source, so the editor opens the source only
    // when the steps that belong to it are there. An additive `.rooms` source needs the level of its files the same way:
    // the source adds to that level, so the archive carries it beside the result
    const source = await sourceFilesOf(archive, archive.entries, label)

    if (source !== undefined && (settings?.history !== undefined || settings?.roomsSourceMode === 'additive')) {
      return { label: manifest?.name ?? label, files: source, manifest, settings, rooms, groups, roomsSource }
    }

    return { label: manifest?.name ?? label, files: selection.files, manifest, settings, rooms, groups, roomsSource }
  } catch (error) {
    await closeArchiveOf(data)
    throw error
  }
}

/**
 * The source of a level that comes from a zip the user opened.
 *
 * @remarks
 * The zip is read when the level is loaded and not when it is opened, so an unusable zip fails in the load, where the
 * error of the level store catches it.
 *
 * @param name The name of the zip, as the user sees it.
 * @param data The bytes of the zip.
 *
 * @returns The source, which needs no network.
 */
export type ZipLevelSource = LevelSource & {
  /**
   * The bytes of the zip, once it is loaded.
   *
   * @remarks
   * The textures of the level are in the same zip, and the editor paints them on the map **before** the views get it
   * (`levelStore.openLevel`'s prepare step), so the bytes are kept here instead of downloading the zip twice.
   *
   * @returns The bytes, or `undefined` when the zip has not been read yet.
   */
  readonly data: () => ArrayBuffer | undefined
  /**
   * The manifest of the zip, once it is loaded.
   *
   * @remarks
   * The manifest is read while the level is loaded, so a caller that opens the map finds the pose of the view and the
   * level's own keys here: the export writes the base the zip came with back into the archive it makes.
   *
   * @returns The manifest, or `undefined` when the zip has none (or has not been read yet).
   */
  readonly manifest: () => LevelManifest | undefined
  /**
   * The state the editor kept in the zip, once it is loaded.
   *
   * @remarks
   * It is the pose of the camera and the steps of the level: the steps are indices of the level the zip carries with
   * them, so when they are there, the level the source loads is the source they were made on, and the caller replays them
   * onto it.
   *
   * @returns The state, or `undefined` when the zip was not written by an editor that keeps one (or has not been read
   * yet).
   */
  readonly settings: () => EditorSettings | undefined
  /**
   * The names of the rooms the zip carried, once it is loaded.
   *
   * @returns The names, or `undefined` when the zip has no file of them (or has not been read yet).
   */
  readonly rooms: () => StoredRoomNames | undefined
  /**
   * The groups of the faces the zip carried, once it is loaded.
   *
   * @returns The groups, or `undefined` when the zip has no file of them (or has not been read yet).
   */
  readonly groups: () => readonly EditorGroup[] | undefined
  /**
   * The `.rooms` source the zip carried, once it is loaded.
   *
   * @returns The source, or `undefined` when the zip has no file of it (or has not been read yet).
   */
  readonly roomsSource: () => string | undefined
}

/**
 * The source of a level from a zip the editor already has.
 *
 * @param name The name of the zip, for the messages.
 * @param data The bytes of the zip.
 *
 * @returns The source, which reads the level out of the bytes it was given.
 */
export function createZipLevelSource(name: string, data: ArrayBuffer): ZipLevelSource {
  let manifest: LevelManifest | undefined
  let settings: EditorSettings | undefined
  let rooms: StoredRoomNames | undefined
  let groups: readonly EditorGroup[] | undefined
  let roomsSource: string | undefined

  return {
    label: name,
    data: (): ArrayBuffer => {
      return data
    },
    manifest: (): LevelManifest | undefined => {
      return manifest
    },
    settings: (): EditorSettings | undefined => {
      return settings
    },
    rooms: (): StoredRoomNames | undefined => {
      return rooms
    },
    groups: (): readonly EditorGroup[] | undefined => {
      return groups
    },
    roomsSource: (): string | undefined => {
      return roomsSource
    },
    load: async (): Promise<LevelFiles> => {
      const level = await readLevelFromZip(data, name)

      manifest = level.manifest
      settings = level.settings
      rooms = level.rooms
      groups = level.groups
      roomsSource = level.roomsSource

      return level.files
    },
  }
}

/**
 * The route the development server serves a zip of the disk on.
 *
 * @remarks
 * The page can not read a `file://` url: the browser forbids it to a page that came from http. The development server
 * of the editor can read the disk, so it serves the file under this route (see `vite.config.ts`), and the editor asks
 * for it there. The shipped editor has no server: a zip of the disk is chosen in the picker of the header there.
 */
const LOCAL_ZIP_ROUTE = '/__local-zip'

/**
 * The path of a `file://` url.
 *
 * @param value The value of the parameter, which may be a file url.
 *
 * @returns The path of the file the url names, or `undefined` when it is not a file url.
 */
function pathOfFileUrl(value: string): string | undefined {
  if (!value.startsWith('file://')) {
    return undefined
  }

  try {
    return decodeURIComponent(new URL(value).pathname)
  } catch {
    return undefined
  }
}

/**
 * The url the page should download the zip of the `fromZip` parameter from.
 *
 * @remarks
 * The value may be a url the browser can fetch (`https://…/level.zip`, or a path relative to the page), a `file://`
 * url, or an absolute path (`/home/lali/maps/level.zip`). The last two are read by the development server, which
 * serves the file under {@link LOCAL_ZIP_ROUTE}.
 *
 * A `file://` url is an error **outside** the development server: the shipped editor has no server to read the disk of
 * the user with. A plain absolute path is read as a file only on the development server; outside it is a path of the
 * site itself (`/editor/level.zip`), so it is fetched as a url.
 *
 * @param value The value of the parameter.
 * @param isDev Whether the editor runs on the development server.
 *
 * @returns The url to fetch.
 *
 * @throws When the value names a file of the disk and the editor has no server to read it with.
 */
export function zipFetchUrl(value: string, isDev: boolean): string {
  const filePath = pathOfFileUrl(value)
  let local = filePath

  if (local === undefined && isDev && value.startsWith('/')) {
    local = value
  }

  if (local === undefined) {
    if (filePath !== undefined) {
      throw new Error(
        tr('ui.modules.level.source.zipSource.theEditorCanNotReadP0AFileOfTheDiskNeedsItsDevelopmentServer', {
          p0: value,
        }),
      )
    }

    return value
  }

  if (!isDev) {
    throw new Error(
      tr('ui.modules.level.source.zipSource.theEditorCanNotReadP0AFileOfTheDiskNeedsItsDevelopmentServer_2', {
        p0: local,
      }),
    )
  }

  return `${LOCAL_ZIP_ROUTE}?path=${encodeURIComponent(local)}`
}

/**
 * Whether the editor runs on its development server.
 *
 * @remarks
 * The route of the local zips is a plugin of that server only, and the tests of the sources run in node, where
 * `import.meta.env` is not there at all.
 */
const IS_DEVELOPMENT = (import.meta as { env?: { DEV?: boolean } }).env?.DEV === true

/**
 * The name of the zip, for the messages.
 *
 * @param value The value of the `fromZip` parameter.
 *
 * @returns The last part of its path.
 */
function fileNameOf(value: string): string {
  const path = pathOfFileUrl(value) ?? value.split(/[#?]/u, 1)[0] ?? value

  return path.split('/').at(-1) ?? 'level.zip'
}

/**
 * The source of a level from the url of a zip.
 *
 * @remarks
 * The `fromZip` parameter of the url (`?fromZip=file:///home/lali/maps/level.zip`): the editor downloads the zip and
 * opens the level in it, so a hand test is one url instead of a file picker. The textures of the zip are painted on
 * the level the same way the picker paints them.
 *
 * @param url The url of the zip, or the path of a file of the disk on the development server.
 * @param isDev Whether the editor runs on the development server (the tests pass it in; the app takes the build's).
 *
 * @returns The source, which downloads the zip when the level is loaded.
 */
export function createZipUrlLevelSource(url: string, isDev = IS_DEVELOPMENT): ZipLevelSource {
  let data: ArrayBuffer | undefined
  let manifest: LevelManifest | undefined
  let settings: EditorSettings | undefined
  let rooms: StoredRoomNames | undefined
  let groups: readonly EditorGroup[] | undefined
  let roomsSource: string | undefined

  const name = fileNameOf(url)

  return {
    label: name,
    data: (): ArrayBuffer | undefined => {
      return data
    },
    manifest: (): LevelManifest | undefined => {
      return manifest
    },
    settings: (): EditorSettings | undefined => {
      return settings
    },
    rooms: (): StoredRoomNames | undefined => {
      return rooms
    },
    groups: (): readonly EditorGroup[] | undefined => {
      return groups
    },
    roomsSource: (): string | undefined => {
      return roomsSource
    },
    load: async (fetchImpl: typeof fetch = fetch): Promise<LevelFiles> => {
      const response = await fetchImpl(zipFetchUrl(url, isDev))

      if (!response.ok) {
        throw new Error(
          tr('ui.modules.level.source.zipSource.failedToDownloadP0P1P2', {
            p0: url,
            p1: response.status,
            p2: response.statusText,
          }),
        )
      }

      data = await response.arrayBuffer()

      const level = await readLevelFromZip(data, name)

      manifest = level.manifest
      settings = level.settings
      rooms = level.rooms
      groups = level.groups
      roomsSource = level.roomsSource

      return level.files
    },
  }
}

/**
 * Tells whether a source is a zip.
 *
 * @param source The source of a level.
 *
 * @returns True for the sources of {@link ZipLevelSource}.
 */
export function isZipLevelSource(source: LevelSource): source is ZipLevelSource {
  return 'data' in source
}
