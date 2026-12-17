import { storedHistoryJsonOf, storedHistoryOfValue, type StoredHistory } from '../../history/mapHistoryStorage.ts'
import { isStoredPose, type StoredPose } from './maps/mapPoses.ts'

/**
 * The folder of the zip the editor keeps its own state in.
 *
 * @remarks
 * The archive is the level and the state of the editor that wrote it: the level files are at the root, the way the game
 * reads them, and everything the editor needs to open the level again the way it was left is under this folder. A reader
 * of a level skips the folder: nothing in it is a level file.
 */
export const EDITOR_FOLDER = 'editor/'

/**
 * The folder of the zip the level the steps of the history were made on is kept in.
 */
export const SOURCE_FOLDER = `${EDITOR_FOLDER}source/`

/**
 * The path of the file the state of the editor is kept in.
 */
export const SETTINGS_PATH = `${EDITOR_FOLDER}settings.json`

/**
 * The path of the `.rooms` source of the level, when the archive carries one.
 */
export const ROOMS_SOURCE_PATH = `${EDITOR_FOLDER}source.rooms`

/**
 * How the `.rooms` source of an archive stands to the level of its files.
 *
 * @remarks
 * A blank level has a source of its own: the source is the whole level, and a build of it replaces the level's faces.
 * A level of the game or of a zip takes the source **on** the faces of its files: the source adds to them (2026-12-13,
 * the owner). The archive records which one it holds, because an editor that opens the archive has to use the same
 * build.
 */
export type RoomsSourceMode = 'additive' | 'own'

/**
 * What the editor knows of a level, beside the level itself.
 */
export type EditorSettings = {
  /**
   * The pose of the camera when the archive was written.
   *
   * @remarks
   * It is the view of the editor, not the spawn of the player: the spawn is the level's own (the `player` of the DLF),
   * and a round of its own may let it be set on the map.
   */
  readonly camera?: StoredPose
  /**
   * The steps of the level, when it has some.
   *
   * @remarks
   * The steps are indices of the level the editor loaded, and that level is in {@link SOURCE_FOLDER}: the two are read
   * together, or neither is used.
   */
  readonly history?: StoredHistory
  /**
   * How the `.rooms` source of the archive stands to the level of its files, when it has one.
   */
  readonly roomsSourceMode?: RoomsSourceMode
}

/**
 * The state of the editor as the settings file holds it.
 */
export type EditorSettingsJson = {
  /**
   * The pose of the camera, in the shape the storage of the browser keeps it.
   */
  readonly camera?: StoredPose
  /**
   * The steps of the level, in the shape the storage of the browser keeps them.
   */
  readonly history?: {
    readonly version: number
    readonly fingerprint: string
    readonly records: readonly unknown[]
    readonly position: number
  }
  /**
   * How the `.rooms` source of the archive stands to the level of its files, when it has one.
   */
  readonly roomsSourceMode?: RoomsSourceMode
}

/**
 * Builds the value the settings file holds.
 *
 * @remarks
 * Both halves are written the way the browser stores them, so an archive and a reload read the same code of the editor:
 * the pose and the steps have one shape and one reader.
 *
 * @param settings What the editor knows of the level.
 *
 * @returns The value to write as JSON; a half that is not there is not written at all.
 */
export function editorSettingsJsonOf(settings: EditorSettings): EditorSettingsJson {
  let history: EditorSettingsJson['history'] | undefined

  if (settings.history !== undefined) {
    history = storedHistoryJsonOf(settings.history)
  }

  const entries: Array<readonly [string, unknown]> = [
    ['camera', settings.camera],
    ['history', history],
    ['roomsSourceMode', settings.roomsSourceMode],
  ]

  return Object.fromEntries(
    entries.filter(([, value]) => {
      return value !== undefined
    }),
  )
}

/**
 * Reads a parsed settings file.
 *
 * @remarks
 * A file of another build, or a broken one, is dropped instead of being guessed at: the level opens as the archive's own
 * files say, without a pose and without steps. A half that does not read is dropped alone, so a camera the camera can
 * not take does not take the steps of the level with it.
 *
 * @param value The value the file held, parsed as JSON.
 *
 * @returns The state, or `undefined` when the value is not a settings file.
 */
export function editorSettingsOfValue(value: unknown): EditorSettings | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined
  }

  const { camera, history, roomsSourceMode } = value as Record<string, unknown>
  let pose: StoredPose | undefined
  let mode: RoomsSourceMode | undefined

  if (isStoredPose(camera)) {
    pose = camera
  }

  if (roomsSourceMode === 'own' || roomsSourceMode === 'additive') {
    mode = roomsSourceMode
  }

  return { camera: pose, history: storedHistoryOfValue(history), roomsSourceMode: mode }
}
