import type JSZip from 'jszip'
import { MANIFEST_NAME } from '../../../generator/manifest.ts'
import { EDITOR_FOLDER } from '../level/source/editorSettings.ts'
import { openArchive } from '../level/source/archive.ts'

/**
 * What the export kept of the source archive of a level.
 */
export type SourceArchiveInfo = {
  /**
   * How many files of the source archive the archive carries unchanged.
   */
  readonly preserved: number
  /**
   * The paths of the files of the source archive the editor could not read, and are not in the archive.
   */
  readonly unreadable: readonly string[]
}

/**
 * What the writer of the source archive reads: the paths the export wrote, and the level files of the source.
 */
export type SourceArchiveWriteOptions = {
  /**
   * The paths the archive holds so far; the writer appends the files it keeps to the list.
   */
  readonly written: string[]
  /**
   * Whether the export writes a minimap, which takes the place of the loaded level's own map.
   */
  readonly minimapWritten: boolean
  /**
   * The paths of the three level files the source archive was opened as.
   *
   * @remarks
   * The export writes the level under the index of the dialog, so the old copies of its three files must not be kept
   * beside the result.
   */
  readonly sourceLevelPaths?: readonly string[]
}

/**
 * Tells whether a path of the source archive belongs to the editor, and is not kept.
 *
 * @remarks
 * The manifest and the `editor/` folder are the state of the editor: the export writes its own copies, and a stale one
 * of the source archive would say the archive holds files it does not, or open the level on an old state.
 *
 * @param path The path of the file inside the archive.
 *
 * @returns True for `manifest.json` and anything under `editor/`.
 */
function isEditorOwnedPathOf(path: string): boolean {
  const lower = path.toLowerCase()
  const name = lower.slice(lower.lastIndexOf('/') + 1)

  if (name === MANIFEST_NAME) {
    return true
  }

  return lower.startsWith(EDITOR_FOLDER) || lower.includes(`/${EDITOR_FOLDER}`)
}

/**
 * The lower case names of the folders the level files of the source archive are under.
 *
 * @param sourceLevelPaths The paths of the three level files.
 *
 * @returns The names of the folders, like `level8`, in lower case.
 */
function sourceLevelFoldersOf(sourceLevelPaths: readonly string[]): Set<string> {
  const folders = new Set<string>()

  for (const path of sourceLevelPaths) {
    const segments = path.toLowerCase().split('/')
    const folder = segments.at(-2)

    if (folder !== undefined) {
      folders.add(folder)
    }
  }

  return folders
}

/**
 * Tells whether a path is the minimap of the loaded source level.
 *
 * @remarks
 * The game keeps a level's map under `graph/levels/level<N>/map.bmp`, which a mod archive may store under a `game/`
 * prefix too. The folder of the map is compared with the folder of the level files the archive was read as, so a map
 * of another level stays a file of the mod.
 *
 * @param path The lower case path of the file inside the archive.
 * @param folders The lower case folders of the level files of the source level.
 *
 * @returns True when the path is the map of one of the level folders, under a `levels` folder.
 */
function isSourceLevelMapOf(path: string, folders: ReadonlySet<string>): boolean {
  const segments = path.split('/')
  const file = segments.at(-1)
  const folder = segments.at(-2)
  const parent = segments.at(-3)

  if (file !== 'map.bmp' || folder === undefined || !folders.has(folder)) {
    return false
  }

  return parent === 'levels'
}

/**
 * Copies the files of the source archive the export does not write itself into the archive.
 *
 * @remarks
 * A level that came from an archive carries more than its three files: the custom models, scripts, sounds, localisation
 * and interface files of the mod. The export writes the level, its textures, its minimap and its own state, and keeps
 * every other file of the source archive byte for byte, with its path as the archive had it (TODO 510). A path the
 * export wrote wins, ignoring case; the manifest and the `editor/` folder are never kept, and the three files of the
 * level the source archive was read as are left out, because the export writes the level under the index of the dialog.
 * When the export writes a minimap, the loaded level's own `map.bmp` is left out too: the export's map is the one that
 * stands for the level.
 *
 * @param archive The archive the export writes into.
 * @param sourceArchive The bytes of the archive the level came from, or `undefined` when it did not come from one.
 * @param options The paths the export wrote, and the level files of the source.
 *
 * @returns What the writer kept and what it could not read, or `undefined` when the level has no source archive.
 *
 * @throws When the source archive can not be opened.
 */
export async function writeSourceArchiveOf(
  archive: JSZip,
  sourceArchive: ArrayBuffer | undefined,
  options: SourceArchiveWriteOptions,
): Promise<SourceArchiveInfo | undefined> {
  if (sourceArchive === undefined) {
    return undefined
  }

  const reader = await openArchive(sourceArchive)
  const skip = new Set<string>()

  for (const path of options.written) {
    skip.add(path.toLowerCase())
  }

  for (const path of options.sourceLevelPaths ?? []) {
    skip.add(path.toLowerCase())
  }

  const levelFolders = sourceLevelFoldersOf(options.sourceLevelPaths ?? [])
  const unreadable: string[] = []
  let preserved = 0
  let reads = 0

  try {
    for (const entry of reader.entries) {
      const lower = entry.path.toLowerCase()
      const isSourceMap = options.minimapWritten && isSourceLevelMapOf(lower, levelFolders)

      if (isSourceMap || skip.has(lower) || isEditorOwnedPathOf(entry.path)) {
        continue
      }

      reads = reads + 1

      let bytes: ArrayBuffer | undefined

      try {
        bytes = await reader.readByPath(entry.path)
      } catch {
        bytes = undefined
      }

      if (bytes === undefined) {
        unreadable.push(entry.path)

        continue
      }

      archive.file(entry.path, bytes)
      options.written.push(entry.path)
      preserved = preserved + 1
    }
  } finally {
    // a RAR, 7z or TAR releases its worker once its files were extracted, and closing the shared reader before a read
    // would break the other readers of the archive: the archive is closed only when a read happened
    if (reads > 0) {
      await reader.close()
    }
  }

  return { preserved, unreadable }
}
