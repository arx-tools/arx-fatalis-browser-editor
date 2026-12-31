import JSZip from 'jszip'
import type { ArxMap } from '../../../../../generator/ArxMap.ts'
import { editedScriptTextsOf, scriptEditStore } from '../../../asl/scriptEdits.ts'
import { rememberMapHistory, type HistorySnapshot } from '../../../history/mapHistory.ts'
import { writeStoredHistory } from '../../../history/mapHistoryStorage.ts'
import { exportLevelZip } from '../../../export/exportLevel.ts'
import { exportTexturesFor } from '../../../export/exportTextures.ts'
import { normaliseTextureOf } from '../../../export/normaliseTexture.ts'
import { faceGroupsJsonOf } from '../../../groups/groupPersistence.ts'
import { roomNamesJson } from '../../../rooms/roomNames.ts'
import { flushRoomsDrafts, readRoomsDraft } from '../../../roomsDsl/roomsDraft.ts'
import { bytesOf, entryOfName, levelTextureSources } from '../../../textures/textureCatalog.ts'
import { isDynamicLightsVisible, isStaticLightOn } from '../../edit/dynamicLights.ts'
import { snapshotOfHistory } from '../../edit/editing.ts'
import { levelStore } from '../../edit/levelStore.ts'
import type { RoomsSourceMode } from '../editorSettings.ts'
import { levelZipData } from '../levelZip.ts'
import type { LevelFiles } from '../levelSource.ts'
import {
  currentMapId,
  currentMapManifest,
  currentMapSettings,
  levelSourceOfMap,
  mapEntryOf,
  mapGroups,
  mapHistoryStateOf,
  openMap,
  poseOfMap,
  roomsSourceOfMap,
  type MapEntry,
} from '../maps.ts'
import { sourceLevelPathsOf } from '../zipSource.ts'
import { t } from '../../../i18n/i18n.ts'
import { addCustomMap, customMapOf, customMaps } from './customMaps.ts'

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
  const prefix = t('maps.copyPrefix')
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
 * Reads the file of a texture the split of the batches copied.
 *
 * @param from The name of the texture the level has.
 *
 * @returns The bytes and the extension of the file, or `undefined` when the editor has no file for it.
 */
async function readTextureFileOf(
  from: string,
): Promise<{ readonly bytes: ArrayBuffer; readonly extension: string } | undefined> {
  const entry = entryOfName(from)

  if (entry === undefined) {
    return undefined
  }

  const dot = entry.name.lastIndexOf('.')

  if (dot <= 0) {
    return undefined
  }

  const bytes = await bytesOf(entry)

  if (bytes === undefined) {
    return undefined
  }

  return { bytes, extension: entry.name.slice(dot) }
}

/**
 * The archive of the current state of a map, with the history it carries.
 */
type CurrentMapArchive = {
  readonly data: ArrayBuffer
  readonly history: HistorySnapshot
  readonly fingerprint: string
}

/**
 * Packs the current state of the map on the screen, with the steps of its history, into the archive of a custom map.
 *
 * @param map The map on the screen.
 *
 * @returns The bytes of the archive, the history it carries and the fingerprint of the level.
 */
async function currentMapArchiveOf(map: ArxMap): Promise<CurrentMapArchive> {
  flushRoomsDrafts()

  const presetSource = roomsSourceOfMap(currentMapId.value) ?? ''
  const draft = readRoomsDraft(map.fingerprint, currentMapId.value)
  let roomsSource = presetSource

  if (draft !== '') {
    roomsSource = draft
  }

  let roomsSourceMode: RoomsSourceMode | undefined

  if (roomsSource !== '') {
    roomsSourceMode = 'additive'

    if (presetSource !== '' || currentMapSettings.value?.roomsSourceMode === 'own') {
      roomsSourceMode = 'own'
    }
  }

  const textures = await exportTexturesFor(map, levelTextureSources(), undefined, {
    isKnown: (name) => {
      return map.arxTextureNames.has(name) || entryOfName(name) !== undefined
    },
    normalise: normaliseTextureOf,
  })
  const sourceArchiveData = levelZipData.value
  const history = snapshotOfHistory()
  const { data } = await exportLevelZip(map, undefined, {
    staticLights: isStaticLightOn(),
    dynamicLights: isDynamicLightsVisible.value,
    seed: map.settings.seed,
    manifest: currentMapManifest.value,
    camera: poseOfMap(currentMapId.value),
    roomNames: roomNamesJson(),
    groups: faceGroupsJsonOf(),
    history,
    roomsSource,
    roomsSourceMode,
    scriptEdits: editedScriptTextsOf(scriptEditStore, map.fingerprint),
    textures: textures.textures,
    placeholderNames: new Set(textures.missing),
    readTextureFile: readTextureFileOf,
    ...(sourceArchiveData !== undefined && {
      sourceArchive: sourceArchiveData,
      sourceLevelPaths: sourceLevelPathsOf(sourceArchiveData),
    }),
  })

  return { data, history, fingerprint: map.fingerprint }
}

/**
 * Adds the copy and its history to the custom maps.
 *
 * @param name The name of the new map.
 * @param archive The archive and history of the copy.
 *
 * @returns The id of the new custom map.
 */
function addCopyOfMap(name: string, archive: CurrentMapArchive): string {
  const id = addCustomMap({ label: name, name, data: archive.data })

  rememberMapHistory(id, archive.history)
  writeStoredHistory(id, {
    fingerprint: archive.fingerprint,
    records: archive.history.records,
    position: archive.history.position,
  })

  return id
}

/**
 * Copies the source of a map, without the current state of its history.
 *
 * @param entry The map to copy.
 *
 * @returns The bytes of the archive, or `undefined` when the source is gone.
 */
async function sourceArchiveDataOf(entry: MapEntry): Promise<ArrayBuffer | undefined> {
  if (entry.group === 'custom') {
    const source = customMapOf(entry.id)

    if (source === undefined) {
      return undefined
    }

    return structuredClone(source.data)
  }

  const source = levelSourceOfMap(entry.id)

  if (source === undefined) {
    return undefined
  }

  return await levelArchiveOf(await source.load())
}

/**
 * Copies a map into the custom group, under the name `Copy of ...`.
 *
 * @remarks
 * The copy of the map on the screen carries the state the author has now, and the steps of its history, so the undo of
 * the copy can take the changes of the original back. A map that is not on the screen is opened for the copy and the
 * editor returns to the map it was on. A map without steps keeps the light copy of its source archive.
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

  if (id === currentMapId.value) {
    const map = levelStore.map.value

    if (map !== undefined) {
      try {
        return addCopyOfMap(name, await currentMapArchiveOf(map))
      } catch {
        // the source copy below is the fallback when the current level can not be packed
      }
    }
  }

  if (id !== currentMapId.value) {
    const state = mapHistoryStateOf(id)

    if (state.canUndo || state.canRedo) {
      const previous = currentMapId.value
      let archive: CurrentMapArchive | undefined

      try {
        await openMap(id)

        const map = levelStore.map.value

        if (map !== undefined) {
          archive = await currentMapArchiveOf(map)
        }
      } catch {
        // the source copy below is the fallback when the map can not be opened or packed
      } finally {
        try {
          await openMap(previous)
        } catch {
          // the store keeps the error of the load, the map stays on the screen
        }
      }

      if (archive !== undefined) {
        return addCopyOfMap(name, archive)
      }
    }
  }

  const data = await sourceArchiveDataOf(entry)

  if (data === undefined) {
    return undefined
  }

  return addCustomMap({ label: name, name, data })
}
