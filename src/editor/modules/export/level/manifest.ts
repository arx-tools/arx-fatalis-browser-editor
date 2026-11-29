import type { ArxPolygon } from 'arx-convert/types'
import type { LevelManifest, ManifestAuthor, ManifestEditor, ManifestProject } from '../../../../generator/manifest.ts'
import { roomRenumberingOf } from '../../../../generator/rooms.ts'
import type { ExportOptions } from './options.ts'

/**
 * The build of the editor, without the moment the archive was written.
 */
export type EditorBuild = Omit<ManifestEditor, 'exportedAt'>

/**
 * The build of the editor, as the manifest of an archive carries it.
 *
 * @remarks
 * The name, the version, the commit and the day come from the build (`vite.config.ts`), so the archive says which
 * program wrote its files, and where that program's code lives. A unit test runs outside that build, and then the block
 * says what a source tree can say.
 *
 * @returns The keys of the editor block, without the moment of the export.
 */
export function editorBuildOf(): EditorBuild {
  if (typeof EDITOR_INFO === 'undefined') {
    return {
      name: 'arx-fatalis-browser-editor',
      version: 'local',
      commit: 'local',
      builtAt: 'local',
      url: 'https://github.com/arx-tools/arx-fatalis-browser-editor',
    }
  }

  return EDITOR_INFO
}

/**
 * What the manifest of an archive is built from.
 */
export type ExportManifestParts = {
  /**
   * The seed the level of the dialog has, as the text the user typed.
   */
  readonly seed: string | undefined
  /**
   * The author the dialog read, when it has one.
   */
  readonly author: ManifestAuthor | undefined
  /**
   * The page the dialog read, when it has one.
   */
  readonly project: ManifestProject | undefined
  /**
   * The names of the rooms, when the author gave some.
   */
  readonly roomNames: Readonly<Record<string, string>> | undefined
  /**
   * The paths of the files the archive holds, in the order they were written into it.
   */
  readonly files: readonly string[]
  /**
   * The manifest of the zip the level came from, when it came from one.
   */
  readonly metadata: LevelManifest | undefined
  /**
   * The build of the editor that writes the archive.
   */
  readonly editor: EditorBuild
  /**
   * The moment the archive is written, as an ISO timestamp.
   */
  readonly exportedAt: string
}

/**
 * Reads the seed of a manifest: a number when the text is all digits, the text itself otherwise.
 *
 * @param text The seed of the dialog, or the one the base manifest carries.
 *
 * @returns The seed, or `undefined` when there is none.
 */
function seedOf(text: string | number | undefined): number | string | undefined {
  if (typeof text === 'number') {
    return text
  }

  const value = text?.trim() ?? ''

  if (value === '') {
    return undefined
  }

  if (/^\d+$/u.test(value)) {
    return Number.parseInt(value, 10)
  }

  return value
}

/**
 * Builds the manifest of the archive.
 *
 * @remarks
 * The manifest is the base the level generator issues, with the block of the editor written over it:
 *
 * - the keys of the level (seed, name, version, description, author, url) are the ones the archive came with, so a mod
 * that is exported again stays the mod it was, and the seed the dialog shows when the level has none
 * - the block of the editor says which build wrote the archive, and when: one signing key, the editor's
 * - the files are every file the archive holds, the manifest itself excepted, so the list is the content and not a
 * part of it
 *
 * The pose of the camera is not here: it is the state of the editor, and it goes into the settings of the archive.
 *
 * A key that has no value is left out, so the manifest of an archive made from a level of the game says what it knows
 * and nothing else. The seed of the dialog wins over the one of the base: the dialog is the last look at the level.
 *
 * @param parts What the archive holds and what the level is.
 *
 * @returns The manifest, ready to be written as JSON.
 */
export function buildExportManifest(parts: ExportManifestParts): LevelManifest {
  const base = parts.metadata
  const editor: ManifestEditor = { ...parts.editor, exportedAt: parts.exportedAt }

  return {
    seed: seedOf(parts.seed) ?? seedOf(base?.seed),
    name: base?.name,
    version: base?.version,
    description: base?.description,
    author: parts.author ?? base?.author,
    project: parts.project ?? base?.project,
    roomNames: parts.roomNames ?? base?.roomNames,
    editor,
    files: [...parts.files],
  }
}

/**
 * The names of the rooms the archive writes, from the dialog or from the zip it came from.
 *
 * @param options The values of the dialog.
 *
 * @returns The names by the id the editor shows, or `undefined` when neither names one.
 */
export function namesOfExport(options: ExportOptions): Readonly<Record<string, string>> | undefined {
  if (options.roomNames !== undefined) {
    return options.roomNames
  }

  return options.manifest?.roomNames
}

/**
 * The names of the rooms, keyed by the ids the archive writes.
 *
 * @remarks
 * The export renumbers the rooms of a level without the holes (166/5), and the names are keyed by the id: a name has to
 * follow its room, or the archive would name another one. A level whose rooms are already numbered is unchanged, and so
 * are its names.
 *
 * @param names The names of the rooms, by the id the editor shows.
 * @param polygons The polygons of the level.
 *
 * @returns The names by the ids of the file, or `undefined` when the level has no name.
 */
export function renumberedRoomNamesOf(
  names: Readonly<Record<string, string>> | undefined,
  polygons: readonly ArxPolygon[],
): Record<string, string> | undefined {
  if (names === undefined || Object.keys(names).length === 0) {
    return undefined
  }

  const renumbering = roomRenumberingOf(
    polygons.map((polygon) => {
      return polygon.room
    }),
  )
  const renamed: Record<string, string> = {}

  for (const [room, name] of Object.entries(names)) {
    const id = Number.parseInt(room, 10)

    if (!Number.isSafeInteger(id)) {
      continue
    }

    renamed[(renumbering.get(id) ?? id).toString()] = name
  }

  return renamed
}
