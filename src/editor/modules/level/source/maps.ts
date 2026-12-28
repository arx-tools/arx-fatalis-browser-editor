/**
 * The maps the editor can open: the blank presets it brings, the original levels of the data directory, and the zips
 * that were opened in the session.
 *
 * @remarks
 * The header shows them in one list (`Maps to open (N)`), grouped by where they come from. A level is chosen here, and
 * switching one **replaces the map in the store** — the page does not load again, so the layout and the camera controls
 * survive the change. The choice goes into the url (`?map=`) and into the browser, so a reload starts from the map of
 * the last visit, and the camera from the pose that map was left at (see {@link moveCameraToPoseOfOpen}).
 */

import JSZip from 'jszip'
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import { cameraAngle, cameraPosition } from '../../../components/widgets/camera/cameraState.ts'
import { cameraStore } from '../../../components/widgets/camera/cameraStore.ts'
import { history } from '../../history/history.ts'
import { historyOfMap, mapHistoryRecords, type HistorySnapshot } from '../../history/mapHistory.ts'
import { readStoredHistory, withoutRoomsSourceSteps, writeStoredHistory } from '../../history/mapHistoryStorage.ts'
import type { StorageLike } from '../../persistedRef/storage.ts'
import { getUrlAdapter, writeUrlValue } from '../../persistedRef/url.ts'
import { FLAT_PRESET, MINIMAL_PRESET, type NewLevelPreset } from '../blankLevel.ts'
import { redoLastStep, restoreMapHistory, saveMapHistory, undoLastStep } from '../edit/editing.ts'
import { prepareLoadedMap } from '../edit/lighting.ts'
import { levelStore } from '../edit/levelStore.ts'
import type { EditorGroup } from '../../editorFiles.ts'
import { seedFaceGroupsOf } from '../../groups/groupStorage.ts'
import { seedRoomNamesOf, type StoredRoomNames } from '../../rooms/roomNamesStorage.ts'
import { loadRoomNamesOf } from '../../rooms/roomNamesStart.ts'
import { readRoomsDraft, writeRoomsDraft } from '../../roomsDsl/roomsDraft.ts'
import { rebuildLevelFromRooms } from '../../roomsDsl/liveRooms.ts'
import type { LevelManifest } from '../../../../generator/manifest.ts'
import type { EditorSettings } from './editorSettings.ts'
import { clearDataDirScan, readDataFile, scanLevelNumbers } from './dataDir.ts'
import { currentMapId, DEFAULT_MAP_ID, MAP_PARAMETER, mapSlugOf, rememberMapId } from './maps/mapId.ts'
import { addCustomMap, customMapOf, customMaps } from './maps/customMaps.ts'
import {
  cameraPoseOf,
  isStoredPose,
  poseForOpenOf,
  poseKeyOf,
  readMapPoses,
  writeMapPoses,
  type StoredPose,
} from './maps/mapPoses.ts'
import { trackPoseOf } from './maps/poseTracking.ts'
import {
  createBlankLevelSource,
  createOriginalLevelSource,
  ZIP_URL_PARAMETER,
  type LevelFiles,
  type LevelSource,
} from './levelSource.ts'
import { createZipLevelSource, isZipLevelSource } from './zipSource.ts'

export { currentMapId, DEFAULT_MAP_ID } from './maps/mapId.ts'
export { customMaps, loadCustomMaps, removeCustomMap, renameCustomMap } from './maps/customMaps.ts'
export type { CustomMap } from './maps/customMaps.ts'

/**
 * The group of a map, in the order the list shows them.
 */
export type MapGroup = 'blank' | 'arx' | 'custom'

/**
 * One map the editor can open.
 */
export type MapEntry = {
  /**
   * The value of the list, like `blank:minimal` or `arx:8`.
   */
  readonly id: string
  readonly group: MapGroup
  readonly label: string
  /**
   * Whether the map has steps on it (a change that can be taken back).
   *
   * @remarks
   * The select no longer shows it (a native `<option>` can not carry a color, and the dot it did carry read as a
   * character of the name — TODO 120), but the list keeps the value: a marker of the header can read it.
   */
  readonly edited: boolean
}

/**
 * The name of the group of a map, the way the header writes it before the name of the map (`Blank: Flat Plane`).
 *
 * @remarks
 * The rows of the list do not carry it (the `<optgroup>` of a section says where the map comes from), the **chosen**
 * map does: the header shows `Blank: Flat Plane` with the select, and the list under it only `Minimal`, `Flat Plane`.
 */
export const MAP_GROUP_PREFIXES: Readonly<Record<MapGroup, string>> = {
  blank: 'Blank',
  arx: 'Arx',
  custom: 'Custom',
}

/**
 * Writes a name in Pascal Case: `lalee-s_minigame.zip` → `Lalee S Minigame`.
 *
 * @remarks
 * The maps of the session are named after the zip they came from, and a file name is lowercase with dashes more often
 * than not. The extension goes, and the name is cut into words at the dashes, the underscores, the dots and the spaces;
 * every word keeps its own letters (only the first one is upper), so a name that was written with care survives.
 *
 * @param name The name of the file or the map.
 *
 * @returns The name in Pascal Case, or an empty string when it has no letter or number in it.
 */
export function pascalCaseOf(name: string): string {
  const withoutExtension = name.replace(/\.[^.]*$/u, '')
  const words = withoutExtension.split(/[^\p{Letter}\p{Number}]+/u).filter((word) => {
    return word.length > 0
  })

  return words
    .map((word) => {
      return word.charAt(0).toUpperCase() + word.slice(1)
    })
    .join(' ')
}

/**
 * Finds the map of the list by its value.
 *
 * @param id The value of the map, like `blank:flat`.
 * @param groups The groups of the list.
 *
 * @returns The entry, or `undefined` when the list has no such map.
 */
export function mapEntryOf(id: string, groups: readonly MapGroupEntry[]): MapEntry | undefined {
  for (const group of groups) {
    for (const entry of group.entries) {
      if (entry.id === id) {
        return entry
      }
    }
  }

  return undefined
}

/**
 * One group of the list.
 */
export type MapGroupEntry = {
  readonly group: MapGroup
  readonly label: string
  /**
   * The maps of the group, in order.
   */
  readonly entries: MapEntry[]
}

/**
 * The blank presets the list brings, by the name of the preset.
 *
 * @remarks
 * The two the generator defines: the `Minimal` one (a single quad under the player) and the `Flat Plane` one (the 11×11
 * floor the editor opens with nothing in the url). The name in the list is only the name, because the row of the list is
 * under the `<optgroup>` of its group and the header puts the `Blank:` before the chosen one (2026-11-06).
 */
const BLANK_PRESETS: ReadonlyArray<{ id: string; label: string; preset: NewLevelPreset }> = [
  { id: 'minimal', label: 'Minimal', preset: MINIMAL_PRESET },
  { id: 'flat', label: 'Flat Plane', preset: FLAT_PRESET },
]

/**
 * Tells whether a map id is one of the blank presets the editor brings.
 *
 * @param id The value of the map, like `blank:flat`.
 *
 * @returns True when the map is a blank level.
 */
export function isBlankMapOf(id: string): boolean {
  return BLANK_PRESETS.some((candidate) => {
    return `blank:${candidate.id}` === id
  })
}

/**
 * The `.rooms` source the editor built a level of the list from.
 *
 * @remarks
 * The two blank levels are the only ones the editor makes from a source of its own: the rows of the list carry the
 * preset, and the preset carries the source (2026-12-05). A level of the game, a zip and a map of the game have none, so
 * the `.rooms` editor of one opens on a page the author writes.
 *
 * @param id The value of the map, like `blank:flat`.
 *
 * @returns The source of the blank level, or `undefined` when the map is not one of them.
 */
export function roomsSourceOfMap(id: string): string | undefined {
  const entry = BLANK_PRESETS.find((candidate) => {
    return `blank:${candidate.id}` === id
  })

  return entry?.preset.source
}

/**
 * Tells whether the `.rooms` source of a map adds to the level of its files.
 *
 * @remarks
 * A blank level has a source of its own: the source is the whole level, and a build of it replaces the faces. A level
 * of the game or of a zip takes the source on the faces of its files: the source adds to them. A zip of a blank level
 * keeps its own source with the source mode the archive carries (TODO 451, 2026-12-17, the owner).
 *
 * @param id The value of the map.
 * @param settings The settings the zip carried, when the map came from one.
 *
 * @returns True when the source adds to the level of the files; false when it is the whole level.
 */
export function isAdditiveRoomsSourceOf(id: string, settings: EditorSettings | undefined): boolean {
  if (roomsSourceOfMap(id) !== undefined) {
    return false
  }

  return settings?.roomsSourceMode !== 'own'
}

/**
 * The original levels of the data directory, from 0.
 *
 * @remarks
 * Empty without a data directory: the list of the game's levels is what the folder has, and a folder that is not there
 * has none.
 */
export const arxLevels = ref<number[]>([])

/**
 * How many levels the editor has put on the screen with their stored steps replayed.
 *
 * @remarks
 * The store publishes a map before the steps of the level come back on it (`openMap` replays them after the change), and a
 * sidecar of the level — the groups of the faces, whose values are polygon indices — only lines up with the map once the
 * replay is done. This counter is the signal of that moment: a module that keeps such a sidecar reads the level then, not
 * when the map lands.
 */
export const levelOpened = ref(0)

/**
 * The source the editor started with.
 *
 * @remarks
 * A data directory that arrives **after** the start (the folder of the header) has to load the level the url named: the
 * url does not keep that name (the list of the maps carries it), so the source of the start is kept here.
 */
let startup: LevelSource | undefined

/**
 * Remembers the source the editor started with.
 *
 * @param source The source of the level of the session.
 */
export function setStartupSource(source: LevelSource): void {
  startup = source
}

/**
 * The source the editor started with, for a level that could not load without a data directory.
 *
 * @returns The source, or `undefined` when the editor has not started one.
 */
export function startupSource(): LevelSource | undefined {
  return startup
}

/**
 * The map the url named at the start of the visit.
 *
 * @remarks
 * The url is a map and a pose **pair**: the pose in it belongs to the map it names beside itself, so the value is read
 * once, at the start, before the editor writes its own map into the address bar. A pose without a map is the pose of the
 * map the editor opens.
 */
let startupMapId: string | undefined

/**
 * Whether no map has opened in this visit yet.
 *
 * @remarks
 * The pose of the url is the view of the visit, and it is about the map that opens first (the link is the state of the
 * screen it was copied from). After that first map the url carries the live pose of the screen, not a pose to apply.
 */
let isFirstOpen = true

/**
 * Remembers the map the url named, so its pose goes to it.
 *
 * @param id The value of the map the url named, or `undefined` when it named none.
 */
export function rememberStartupMapId(id: string | undefined): void {
  startupMapId = id
}

/**
 * The pose the url carried at the start of the visit, when it carried a usable one.
 */
let startupPose: StoredPose | undefined

/**
 * Remembers the pose the url carries, before a map is on the screen.
 *
 * @remarks
 * The pose has to be read while the url is still the only thing that wrote the camera refs: the walkable view reports its
 * own pose as soon as a level lands, and a read after that would take the pose of the view for the pose of the link. That
 * is also why a link of a level that needs the data dir keeps its pose while the notice waits.
 */
export function rememberStartupPose(): void {
  const position = cameraPosition.value
  const rotation = cameraAngle.value

  if (position === undefined || rotation === undefined) {
    startupPose = undefined

    return
  }

  const pose = { position, rotation }

  if (!isStoredPose(pose)) {
    startupPose = undefined

    return
  }

  startupPose = pose
}

/**
 * The state the editor kept in the zip the map on the screen came from.
 *
 * @remarks
 * The editor's state is the pose of its camera (which is not the spawn of the level) and the steps of the level: an
 * archive of an editor carries both, in its `editor/settings.json`.
 */
export const currentMapSettings = shallowRef<EditorSettings | undefined>(undefined)

/**
 * The manifest of the zip the map on the screen came from.
 *
 * @remarks
 * The manifest is the one the zip carried: the export writes it back over the base of the generator, so the name, the
 * version, the description, the author and the url of a mod survive an editor round. A map that did not come from a zip
 * (a level of the game, a blank map) has none.
 */
export const currentMapManifest = shallowRef<LevelManifest | undefined>(undefined)

/**
 * Builds the level from the draft of the source of the map on the screen.
 *
 * @remarks
 * A zip import calls this before the history is replayed: the source is the level the steps of the history were made on,
 * and a rebuild after the replay would drop the steps of the level (TODO 451, 2026-12-17, the owner). The rebuild keeps
 * the signature of the source, so the rebuild the widgets start after the level opened finds it unchanged and leaves
 * the steps alone.
 */
export async function applyRoomsDraftOfLevel(): Promise<void> {
  const map = levelStore.map.value

  if (map === undefined) {
    return
  }

  const draft = readRoomsDraft(map.fingerprint)

  if (draft === '') {
    return
  }

  const additive = isAdditiveRoomsSourceOf(currentMapId.value, currentMapSettings.value)

  await rebuildLevelFromRooms(map, draft, { additive })
}

/**
 * Reads the manifest a source carries, once it is loaded.
 *
 * @param source The source the map was opened from.
 *
 * @returns The manifest of the zip, or `undefined` when the source is not a zip, or its zip has none.
 */
export function zipManifestOf(source: LevelSource): LevelManifest | undefined {
  if (!isZipLevelSource(source)) {
    return undefined
  }

  return source.manifest()
}

/**
 * Reads the state the editor kept in a zip, once it is loaded.
 *
 * @param source The source the map was opened from.
 *
 * @returns The state, or `undefined` when the source is not a zip, or its zip has none.
 */
export function zipSettingsOf(source: LevelSource): EditorSettings | undefined {
  if (!isZipLevelSource(source)) {
    return undefined
  }

  return source.settings()
}

/**
 * Reads the names of the rooms a zip carried, once it is loaded.
 *
 * @param source The source the map was opened from.
 *
 * @returns The names, or `undefined` when the source is not a zip, or its zip has none.
 */
export function zipRoomsOf(source: LevelSource): StoredRoomNames | undefined {
  if (!isZipLevelSource(source)) {
    return undefined
  }

  return source.rooms()
}

/**
 * Reads the groups of the faces a zip carried, once it is loaded.
 *
 * @param source The source the map was opened from.
 *
 * @returns The groups, or `undefined` when the source is not a zip, or its zip has none.
 */
export function zipGroupsOf(source: LevelSource): readonly EditorGroup[] | undefined {
  if (!isZipLevelSource(source)) {
    return undefined
  }

  return source.groups()
}

/**
 * Seeds the browser with the names and the groups a zip carried, so the level opens with them.
 *
 * @remarks
 * The two stores read the browser when their level is whole: the names when the level opens, the groups when the steps
 * of the level are replayed. The archive is read before that, so its files are the state the level opens with; a name the
 * author types afterwards wins over the file, and the next export writes the newer one.
 *
 * The files of the archive hold the indices and the room ids of the level the archive carries, so they are seeded under
 * the fingerprint of that level: a zip of another version of the same level number keeps its own names and groups.
 *
 * The `.rooms` source the zip carries is seeded the same way, under the draft of the level: a local draft the author
 * already has wins over the one of the archive, and the archive only fills an empty draft (TODO 451, 2026-12-17, the
 * owner).
 *
 * @param id The value of the map.
 * @param source The source the map came from.
 * @param fingerprint The fingerprint of the loaded level, or `undefined` when it did not load.
 */
export function adoptEditorFilesOf(id: string, source: LevelSource, fingerprint: string | undefined): void {
  if (fingerprint === undefined || !isZipLevelSource(source)) {
    return
  }

  const roomsSource = source.roomsSource()

  if (roomsSource !== undefined && roomsSource !== '' && readRoomsDraft(fingerprint) === '') {
    writeRoomsDraft(fingerprint, roomsSource)
  }

  // a zip of an older editor kept the names in its manifest; the file is the newer shape, and the two say the same
  const rooms = source.rooms() ?? source.manifest()?.roomNames

  if (rooms !== undefined) {
    seedRoomNamesOf(id, fingerprint, rooms)
  }

  const groups = source.groups()

  if (groups === undefined) {
    return
  }

  let highest = 0

  for (const group of groups) {
    highest = Math.max(highest, group.id)
  }

  seedFaceGroupsOf({ id, fingerprint, title: source.label, version: { nextId: highest + 1, groups } })
}

/**
 * Takes the steps a zip carries, so the level it opened has them.
 *
 * @remarks
 * An archive of the editor keeps the steps with the level they were made on, and the caller replays them onto that
 * source (see {@link restorePersistedHistory}): the steps become the steps of the map under its value, which is how the
 * map gets its undo chain back. A zip without them leaves the map as it is, and so does a level that came from anywhere
 * else.
 *
 * @param id The value of the map the source was opened as.
 * @param source The source the map came from.
 * @param fingerprint The fingerprint of the loaded level, when it is known.
 */
export function adoptHistoryOf(id: string, source: LevelSource, fingerprint?: string): void {
  if (!isZipLevelSource(source)) {
    return
  }

  const history = source.settings()?.history

  if (history === undefined) {
    return
  }

  // a local draft of the source wins over the source of the archive: the steps of the source of the archive no longer
  // stand on that text, so they go with the source they came from (TODO 451, 2026-12-17, the owner)
  if (fingerprint !== undefined && readRoomsDraft(fingerprint) !== '') {
    writeStoredHistory(id, withoutRoomsSourceSteps(history))

    return
  }

  writeStoredHistory(id, history)
}

/**
 * Reads the pose the browser stored for a map.
 *
 * @param id The value of the map.
 *
 * @returns The pose, or `undefined` when the browser has none for the map.
 */
export function poseOfMap(id: string): StoredPose | undefined {
  return readMapPoses()[poseKeyOf(id, customMaps.value)]
}

/**
 * Puts the camera where the map that just opened was left, or where the url says.
 *
 * @remarks
 * The rule of the pose is {@link poseForOpenOf}: the url's pose wins at the first open of the visit, and only for the
 * map it names; otherwise the browser's pose of the map decides, and the map opens on its spawn when it has none. The
 * pose goes into the url too, so a link copied from the screen carries the pair, and the view that mounts later finds
 * it there.
 *
 * The pose the map takes is written down as the pose of that map, so the pose of a link survives a visit that has no
 * link, even when no view was there to report it.
 *
 * A map without a pose opens on the spawn: the camera refs are cleared, because the numbers left in them are the pose of
 * the map that went away, and a view that mounts later would take them as this map's own.
 *
 * @param id The value of the map that opened.
 * @param atSpawn Whether the map opens on its spawn, whatever the url or the storage says.
 */
export function moveCameraToPoseOfOpen(id: string, atSpawn = false): void {
  const key = poseKeyOf(id, customMaps.value)
  const pose = poseForOpenOf({
    id,
    key,
    urlPose: startupPose,
    urlMapId: startupMapId,
    storedPoses: readMapPoses(),
    archivePose: currentMapSettings.value?.camera,
    isFirstOpen,
    atSpawn,
  })

  isFirstOpen = false
  trackPoseOf(key)

  if (pose === undefined) {
    cameraPosition.value = undefined
    cameraAngle.value = undefined
    cameraStore.moveToSpawn()

    return
  }

  writeMapPoses({ [key]: pose })
  cameraPosition.value = pose.position
  cameraAngle.value = pose.rotation
  cameraStore.moveCamera(cameraPoseOf(pose))
}

/**
 * Reads the maps that have changes on them.
 *
 * @remarks
 * A map that was put away keeps its steps in the store; the map on the screen is the live history, and its saved list
 * is from the last time it was put away, so the two are read together: the live one wins for the current map (an undo
 * of every step makes the map clean again).
 *
 * @param saved The steps of every map that was put away.
 * @param currentId The value of the map on the screen.
 * @param currentEdited Whether the map on the screen has a step that can be taken back.
 *
 * @returns The values of the maps that have changes on them.
 */
export function editedMapIdsOf(
  saved: ReadonlyMap<string, HistorySnapshot>,
  currentId: string,
  currentEdited: boolean,
): ReadonlySet<string> {
  const ids = new Set<string>()

  for (const [id, snapshot] of saved) {
    // a map whose every step was taken back is the level of its files again: it has no changes to show
    if (snapshot.position > 0) {
      ids.add(id)
    }
  }

  if (currentEdited) {
    ids.add(currentId)
  } else {
    ids.delete(currentId)
  }

  return ids
}

/**
 * The maps that have changes on them.
 */
export const editedMapIds = computed<ReadonlySet<string>>(() => {
  return editedMapIdsOf(mapHistoryRecords.value, currentMapId.value, history.edited.value)
})

/**
 * Whether a map has a step to take back, and one to make again.
 */
export type MapHistoryState = {
  readonly canUndo: boolean
  readonly canRedo: boolean
}

/**
 * Reads the undo and redo state of a map.
 *
 * @param id The value of the map, like `arx:8` or `custom:0`.
 *
 * @returns Whether the map has a step on either side of its history.
 */
export function mapHistoryStateOf(id: string): MapHistoryState {
  if (id === currentMapId.value) {
    return { canUndo: history.canUndo.value, canRedo: history.canRedo.value }
  }

  const snapshot = historyOfMap(id) ?? readStoredHistory(id)

  if (snapshot === undefined) {
    return { canUndo: false, canRedo: false }
  }

  return { canUndo: snapshot.position > 0, canRedo: snapshot.position < snapshot.records.length }
}

/**
 * The groups of the list, in the order the header shows them.
 */
export const mapGroups = computed<MapGroupEntry[]>(() => {
  const edited = editedMapIds.value
  const blanks: MapEntry[] = BLANK_PRESETS.map((entry) => {
    const id = `blank:${entry.id}`

    return { id, group: 'blank', label: entry.label, edited: edited.has(id) }
  })
  const arx: MapEntry[] = arxLevels.value.map((level) => {
    const id = `arx:${level}`

    return { id, group: 'arx', label: `Level ${level}`, edited: edited.has(id) }
  })
  const custom: MapEntry[] = customMaps.value.map((entry) => {
    return { id: entry.id, group: 'custom', label: entry.name, edited: edited.has(entry.id) }
  })

  const groups: MapGroupEntry[] = [
    { group: 'blank', label: 'Blank maps', entries: blanks },
    { group: 'arx', label: 'Original Arx levels', entries: arx },
    { group: 'custom', label: 'Custom maps', entries: custom },
  ]

  return groups.filter((group) => {
    return group.entries.length > 0
  })
})

/**
 * The label of a map of the list, like `Level 11`.
 *
 * @remarks
 * A place of the editor that says where something came from (the Clipboard Inspector, TODO 303) keeps the **id** of the
 * map, because the map itself may be gone by the time the line is read: a copy on another level names the level it left
 * behind. The list gives the id a label the header shows; an id the list no longer has (a custom map the author closed)
 * stays as it is, so the line never says nothing.
 *
 * @param id The id of the map, like `arx:11` or `custom:0`.
 *
 * @returns The label of the map, or the id when the list has none.
 */
export function mapLabelOf(id: string): string {
  for (const group of mapGroups.value) {
    for (const entry of group.entries) {
      if (entry.id === id) {
        return entry.label
      }
    }
  }

  return id
}

/**
 * The level a map of the data dir names, when the editor has no folder to open it from.
 *
 * @remarks
 * A link may name a level of the game (`arx-fatalis-level-11`), and without the data dir the list has none of them: the
 * editor opens the blank level, so the author has something to work on, and the notice over the view says why the map
 * of the link is not there. A map the folder simply does not have (a stale link, a level the game does not ship) is not
 * this case, and neither is a link to a blank map.
 *
 * @param requested The map the url names, when it names one.
 * @param isAvailable Whether the list of the maps has that map.
 * @param hasFolder Whether the editor has a data dir.
 * @param isRestorable Whether the browser remembers the folder, so one press brings it back (the notice is for a folder
 * that is really gone).
 *
 * @returns The label of the level, like `Level 11`, or `undefined` when nothing is missing.
 */
export function missingDataDirMapOf(
  requested: string | undefined,
  isAvailable: boolean,
  hasFolder: boolean,
  isRestorable = false,
): string | undefined {
  if (requested === undefined || isAvailable || hasFolder || isRestorable || !requested.startsWith('arx:')) {
    return undefined
  }

  return `Level ${requested.slice('arx:'.length)}`
}

/**
 * The map of a link that the editor could not open, because the data dir of the game is not set.
 */
export type MissingMap = {
  /**
   * The label of the level, like `Level 11`.
   */
  readonly label: string
  /**
   * The name of the map with its group, like `Arx: Level 11`, the way the header writes it.
   */
  readonly name: string
  /**
   * Whether the map has steps from a previous visit, which are waiting for the level.
   */
  readonly hasChanges: boolean
}

/**
 * The level a link names that the editor could not open, because the data dir of the game is not set.
 *
 * @remarks
 * The notice over the walkable view reads it, and a map that opens clears it: one level, one reason.
 */
export const mapNeedingDataDir = shallowRef<MissingMap | undefined>(undefined)

/**
 * Whether a map has steps that can be taken back: the changes of a visit before.
 *
 * @remarks
 * The steps of a level are written down (the history survives a reload), so a map that is not on the screen can still
 * have changes, and its steps are read from the storage: the memory holds the maps the session has already put away, and
 * a level that never opened in this session is not one of them.
 *
 * @param id The value of the map.
 * @param storage The storage to read, the `localStorage` of the page by default.
 *
 * @returns True when the map has steps to take back.
 */
export function hasChangesOf(id: string, storage?: StorageLike): boolean {
  const stored = readStoredHistory(id, storage)

  return stored !== undefined && stored.position > 0
}

/**
 * The map a link asked for, when the editor could not open it.
 *
 * @remarks
 * The folder may arrive later than the page (the author picks it, or a reload of the previous visit gets it back), and
 * then the map of the link has to open. This is what the editor was asked for, so the opening does not depend on the
 * address bar: it is read once, at the start, and it is dropped when a map opens.
 */
export const requestedMapId = shallowRef<string | undefined>(undefined)

/**
 * How many maps the list has.
 */
export const mapCount = computed(() => {
  return mapGroups.value.reduce((sum, group) => {
    return sum + group.entries.length
  }, 0)
})

/**
 * Reads the levels the data directory has.
 *
 * @remarks
 * A level is a folder with the three files of it: the scene (`fast.fts`), the dlf and the llf. The number of a level is
 * its folder's, so the list can say `Level 8` and open it by that.
 *
 * @returns The numbers of the levels, in order.
 */
export async function scanArxLevels(): Promise<number[]> {
  const levels = await scanLevelNumbers()

  arxLevels.value = levels

  return levels
}

/**
 * Forgets the levels of the data directory (a folder that was taken away).
 */
export function forgetArxLevels(): void {
  arxLevels.value = []
  clearDataDirScan()
}

/**
 * Tells whether two buffers hold the same bytes.
 *
 * @param left One buffer.
 * @param right The other one.
 *
 * @returns True when every byte is the same.
 */
function sameBytesOf(left: ArrayBuffer, right: ArrayBuffer): boolean {
  if (left.byteLength !== right.byteLength) {
    return false
  }

  const first = new Uint8Array(left)
  const second = new Uint8Array(right)

  for (let index = 0; index < first.length; index = index + 1) {
    if (first[index] !== second[index]) {
      return false
    }
  }

  return true
}

/**
 * Remembers a zip the editor opened, so the list can go back to it.
 *
 * @remarks
 * The same zip in the list is the same map: the reload of a `fromZip` link and a second import keep the id of the
 * first one instead of adding another copy.
 *
 * @param label The name of the zip.
 * @param data The bytes of the zip.
 *
 * @returns The value of the map in the list.
 */
export function rememberCustomMap(label: string, data: ArrayBuffer): string {
  const existing = customMaps.value.find((entry) => {
    return entry.label === label && sameBytesOf(entry.data, data)
  })

  if (existing !== undefined) {
    return existing.id
  }

  return addCustomMap({ label, data, name: pascalCaseOf(label) })
}

/**
 * Packs the three files of a level into the archive a custom map holds.
 *
 * @param files The three packed files of the level.
 *
 * @returns The zip of the three files.
 */
async function levelArchiveOf(files: LevelFiles): Promise<ArrayBuffer> {
  const folder = 'graph/levels/copy'
  const archive = new JSZip()

  archive.file(`${folder}/fast.fts`, files.fts)
  archive.file(`${folder}/copy.dlf`, files.dlf)
  archive.file(`${folder}/copy.llf`, files.llf)

  return await archive.generateAsync({ type: 'arraybuffer' })
}

/**
 * Builds the source of a map of the list.
 *
 * @param id The value of the map, like `arx:8`.
 *
 * @returns The source, or `undefined` when the list has no such map.
 */
function sourceOf(id: string): LevelSource | undefined {
  const [group, value] = id.split(':', 2)

  if (group === 'blank') {
    const preset = BLANK_PRESETS.find((entry) => {
      return entry.id === value
    })

    if (preset === undefined) {
      return undefined
    }

    return createBlankLevelSource(preset.preset)
  }

  if (group === 'arx') {
    const level = Number(value)

    if (!Number.isSafeInteger(level)) {
      return undefined
    }

    return createOriginalLevelSource(level)
  }

  if (group === 'custom') {
    const entry = customMapOf(id)

    if (entry === undefined) {
      return undefined
    }

    return createZipLevelSource(entry.label, entry.data)
  }

  return undefined
}

/**
 * The name of a copy: `Copy of <name>`, numbered when the source is already a copy.
 *
 * @remarks
 * A copy of `Copy of Hall` is `Copy of Hall (1)`, and a copy of that one is `Copy of Hall (2)`. The next number is the
 * highest one the custom maps already carry for the same base, so copying any of the numbered copies continues the
 * series instead of making the same name twice. A copy of a plain map still gets the plain `Copy of <name>` name; when
 * that name is already taken, the same numbering starts at one.
 *
 * @param name The name of the map to copy.
 *
 * @returns The name the new copy takes in the custom list.
 */
function copyMapNameOf(name: string): string {
  const prefix = 'Copy of '
  const suffix = / \((?<number>\d+)\)$/u
  let base = name
  let fromSource = 0
  let numbered = false

  if (name.startsWith(prefix)) {
    base = name.slice(prefix.length)
    const match = suffix.exec(base)

    if (match !== null) {
      numbered = true

      const number = match.groups?.number

      if (number !== undefined) {
        fromSource = Number(number)
      }

      base = base.slice(0, match.index)
    }
  }

  const plainCopy = `${prefix}${base}`
  const plainTaken = customMaps.value.some((entry) => {
    return entry.name === plainCopy
  })

  if (!numbered && name === base && !plainTaken) {
    return plainCopy
  }

  let highest = fromSource

  for (const entry of customMaps.value) {
    if (!entry.name.startsWith(prefix)) {
      continue
    }

    let otherBase = entry.name.slice(prefix.length)
    const match = suffix.exec(otherBase)
    let number = 0

    if (match !== null) {
      const numberText = match.groups?.number

      if (numberText !== undefined) {
        number = Number(numberText)
      }

      otherBase = otherBase.slice(0, match.index)
    }

    if (otherBase === base) {
      highest = Math.max(highest, number)
    }
  }

  return `${prefix}${base} (${highest + 1})`
}

/**
 * Copies a map into the custom group, under the name `Copy of ...`.
 *
 * @param id The map to copy, like `arx:8` or `custom:0`.
 *
 * @returns The id of the new custom map, or `undefined` when the source is not in the list.
 */
export async function duplicateMap(id: string): Promise<string | undefined> {
  const entry = mapEntryOf(id, mapGroups.value)

  if (entry === undefined) {
    return undefined
  }

  const name = copyMapNameOf(entry.label)

  if (entry.group === 'custom') {
    const source = customMapOf(id)

    if (source === undefined) {
      return undefined
    }

    return addCustomMap({ label: name, name, data: structuredClone(source.data) })
  }

  const source = sourceOf(id)

  if (source === undefined) {
    return undefined
  }

  const files = await source.load()

  return addCustomMap({ label: name, name, data: await levelArchiveOf(files) })
}

/**
 * How a map opens.
 */
export type OpenMapOptions = {
  /**
   * Whether the map opens on its spawn, instead of the pose of the url or the one the map was left at.
   *
   * @remarks
   * The author asks for a blank map from the notice of a link that needs the data dir: that is a new start, so the
   * camera of the link (or of the blank map of an earlier visit) does not follow it.
   */
  readonly atSpawn?: boolean
  /**
   * Whether the address bar keeps the map it already names.
   *
   * @remarks
   * A link may name a map the folder of the game does not have: the editor opens its default map, and the url has to
   * keep the link (a map the address bar forgets does not come back when the folder arrives). The write of the map of
   * the screen is skipped then, so the link is the one the folder is asked for later.
   */
  readonly keepUrl?: boolean
}

/**
 * Opens a map of the list, in place.
 *
 * @remarks
 * The map replaces the one in the store, and the steps of the map that goes away are put aside by its value (see
 * {@link saveMapHistory}): the map that comes back is loaded again and its steps are replayed onto it
 * ({@link restoreMapHistory}). The selection is dropped with the map, and the camera goes to the place the map was left
 * at, see {@link moveCameraToPoseOfOpen}.
 *
 * @param id The value of the map, like `arx:8`.
 * @param options How the map opens, the pose of the url by default.
 *
 * @returns A promise that settles when the map is on the screen and painted.
 */
export async function openMap(id: string, options: OpenMapOptions = {}): Promise<void> {
  const source = sourceOf(id)

  if (source === undefined) {
    return
  }

  // the steps of the map on the screen are its own: they are put aside before the map goes away, and the map that comes
  // back gets them again below. A map that never opened (the notice of a level that needs the folder waits while no level
  // is on the screen) has no steps to put aside, and its empty history would overwrite the steps a visit before wrote
  // down for the map of the link (2026-11-12, the owner lost them like that)
  if (levelStore.map.value !== undefined) {
    saveMapHistory(currentMapId.value)
  }

  let zipData: ArrayBuffer | undefined

  if (isZipLevelSource(source)) {
    zipData = source.data()
  }

  await levelStore.openLevel(
    source,
    async (map, onProgress): Promise<void> => {
      await prepareLoadedMap(map, zipData, onProgress)
    },
    () => {
      // the map and its id and source mode change in the same turn: the .rooms editor reads all three when a map opens
      currentMapId.value = id
      currentMapManifest.value = zipManifestOf(source)
      currentMapSettings.value = zipSettingsOf(source)
    },
  )

  // the map of the link is not missing any more: the notice of the view has nothing to say
  mapNeedingDataDir.value = undefined
  requestedMapId.value = undefined

  if (levelStore.status.value !== 'ready') {
    return
  }

  adoptHistoryOf(id, source, levelStore.map.value?.fingerprint)
  adoptEditorFilesOf(id, source, levelStore.map.value?.fingerprint)

  // the names of the level are the room ids of the file it came from: they are read before the stored steps are
  // replayed, so a rename of the history writes them under the version of the file this level was loaded as
  loadRoomNamesOf(id, levelStore.map.value, currentMapManifest.value?.roomNames)

  // the address bar keeps the map of the screen, and a map picked from the list is not the zip of the url any more: the
  // zip of a previous link must not come back on a reload. The map is written here too, not only by the watcher of
  // `startMapPersistence`: a map that is the one the editor started with (a blank level after a link was declined) does
  // not change the value, so the watcher would not fire and the link would come back on the next visit
  const mapUrl = getUrlAdapter(undefined)

  if (mapUrl !== undefined && options.keepUrl !== true) {
    writeUrlValue(mapUrl, ZIP_URL_PARAMETER, undefined)
    writeUrlValue(mapUrl, MAP_PARAMETER, mapSlugOf(id))
  }

  // the map change clears the live history (its steps are indices of the map that went away): the tick lets that
  // happen before the steps of this map are put back
  await nextTick()

  const map = levelStore.map.value

  if (map !== undefined) {
    if (isZipLevelSource(source)) {
      await applyRoomsDraftOfLevel()
    }

    restoreMapHistory(id, map)
  }

  // the replay changes the level (the revision is watched, so the paint follows it), and the camera goes after that; the
  // tick also lets the walkable view rebuild itself around the new map first
  await nextTick()

  moveCameraToPoseOfOpen(id, options.atSpawn ?? false)

  // the level is whole: the map is on the screen and its steps are on it, so the sidecars of the level (the groups of the
  // faces) can line up with it
  levelOpened.value = levelOpened.value + 1
}

/**
 * Puts the stored steps of the map on the screen back on it, after a reload.
 *
 * @remarks
 * It is the reload half of {@link openMap}: the level is on the screen and painted, and the steps that were written down
 * come back on it. The tick is the one of `openMap`: the map change clears the live history first (the steps of the
 * level that went away are not the steps of this one), and only then can the stored ones be replayed; the second tick
 * lets the views follow the replay before anything else happens.
 */
/**
 * Takes one step of a map back from the manager.
 *
 * @remarks
 * A row that is not on the screen switches to the map first, the way the layout manager does: the step belongs to the
 * map and the editor can only take it back while that map is open.
 *
 * @param id The value of the map, like `arx:8`.
 */
export async function undoMapStep(id: string): Promise<void> {
  if (id !== currentMapId.value) {
    await openMap(id)
  }

  undoLastStep()
}

/**
 * Makes one step of a map again from the manager.
 *
 * @param id The value of the map, like `arx:8`.
 */
export async function redoMapStep(id: string): Promise<void> {
  if (id !== currentMapId.value) {
    await openMap(id)
  }

  redoLastStep()
}

export async function restorePersistedHistory(): Promise<void> {
  const map = levelStore.map.value

  if (map === undefined) {
    return
  }

  await nextTick()
  restoreMapHistory(currentMapId.value, map)
  await nextTick()

  levelOpened.value = levelOpened.value + 1
}

/**
 * Reads the map of the url when the list has it.
 *
 * @remarks
 * A blank preset is always there; a level of the game needs its folder to have it (the list of the maps is the levels
 * the data directory was scanned for), and a zip needs the session that opened it. Anything else is not a map the
 * editor can open, so the caller falls back to {@link DEFAULT_MAP_ID}.
 *
 * @param id The map of the url, or `undefined` when it names none.
 * @param levels The levels of the data directory.
 *
 * @returns The value of the map when the list has it, `undefined` when it does not.
 */
export function availableMapIdOf(id: string | undefined, levels: readonly number[]): string | undefined {
  if (id === undefined || sourceOf(id) === undefined) {
    return undefined
  }

  const [group, value] = id.split(':', 2)

  if (group === 'arx' && !levels.includes(Number(value))) {
    return undefined
  }

  return id
}

/**
 * Keeps the map of the screen in the url.
 *
 * @remarks
 * The url is the api of the editor: a link is the whole state, and the map is part of it now. The write goes through
 * `replaceState`, so the back button still leaves the page — the same rule as the other persisted values.
 */
export function startMapPersistence(): void {
  watch(currentMapId, (id) => {
    const url = getUrlAdapter(undefined)

    if (url !== undefined) {
      writeUrlValue(url, MAP_PARAMETER, mapSlugOf(id))
    }

    // the next visit starts from this map, even without a link: the address bar is not the only memory
    rememberMapId(id)
  })
}

/**
 * Reads the data directory again, after the user picked a folder.
 *
 * @returns The numbers of the levels the folder has.
 */
export async function refreshDataDir(): Promise<number[]> {
  return await scanArxLevels()
}

/**
 * Whether the data directory has a file the editor needs, for the messages of the header.
 *
 * @param path The path inside the data directory.
 *
 * @returns True when the folder has it.
 */
export async function hasDataFile(path: string): Promise<boolean> {
  return (await readDataFile(path)) !== undefined
}
