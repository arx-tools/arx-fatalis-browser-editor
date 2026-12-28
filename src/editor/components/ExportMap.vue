<script setup lang="ts">
import { Check, Download, LoaderCircle, X } from 'lucide-vue-next'
import { computed, nextTick, onBeforeUnmount, ref } from 'vue'
import { downloadBinaryAs } from '../modules/export/download.ts'
import { exportLevelZip } from '../modules/export/exportLevel.ts'
import type { ExportMinimap } from '../modules/export/level/options.ts'
import type { SourceArchiveInfo } from '../modules/export/sourceArchive.ts'
import type { ArxMap } from '../../generator/ArxMap.ts'
import { authorName, projectHomepage } from '../modules/export/authorFields.ts'
import { faceGroupsJsonOf } from '../modules/groups/groupPersistence.ts'
import { roomNamesJson } from '../modules/rooms/roomNames.ts'
import { authorOf, exportSeedOf, levelIndexOf, projectOf } from '../modules/export/exportOptions.ts'
import { isDynamicLightsVisible, isStaticLightOn } from '../modules/level/edit/dynamicLights.ts'
import { snapshotOfHistory } from '../modules/level/edit/editing.ts'
import type { HistorySnapshot } from '../modules/history/mapHistory.ts'
import { levelSeed } from '../modules/level/seed.ts'
import { levelStore } from '../modules/level/edit/levelStore.ts'
import {
  MINIMAP_GRID_PIXELS,
  MINIMAP_OFFSETS_PATH,
  MINIMAP_PIXELS_PER_METER,
  blankMinimapOf,
  minimapHasFixedOffsetOf,
  minimapOffsetOf,
  minimapOffsetsTextOf,
  parseMinimapOffsetsOf,
  readLevelFileOf,
  readMinimapImageOf,
} from '../modules/level/minimap/minimap.ts'
import { minimapEnabled, minimapSource } from '../modules/level/minimap/minimapSettings.ts'
import { levelZipData } from '../modules/level/source/levelZip.ts'
import { sourceLevelPathsOf } from '../modules/level/source/zipSource.ts'
import { entitiesWithoutFloorOf, strandedTextOf } from '../../generator/meshes.ts'
import {
  currentMapId,
  currentMapManifest,
  currentMapSettings,
  isBlankMapOf,
  poseOfMap,
  roomsSourceOfMap,
} from '../modules/level/source/maps.ts'
import type { RoomsSourceMode } from '../modules/level/source/editorSettings.ts'
import { flushRoomsDrafts, readRoomsDraft } from '../modules/roomsDsl/roomsDraft.ts'
import { exportTexturesFor } from '../modules/export/exportTextures.ts'
import { bytesOf, entryOfName, levelTextureSources } from '../modules/textures/textureCatalog.ts'
import { normaliseTextureOf } from '../modules/export/normaliseTexture.ts'
import { roomProblemsOf } from '../modules/rooms/roomProblems.ts'
import { roomsSourceDiagnostics } from '../modules/roomsDsl/liveRooms.ts'
import { editedScriptTextsOf, scriptEditStore } from '../modules/asl/scriptEdits.ts'
import Modal from './Modal.vue'
import SectionTitle from './SectionTitle.vue'
import NumberField from './NumberField.vue'
import Button from './Button.vue'

/**
 * The export dialog of the level: the two values a mod is known by, and the export itself.
 *
 * @remarks
 * The button opens the **export dialog** (2026-11-06, the owner's request): the seed the level was made with (the one
 * the url carries) and the index the level takes in the data directory are the last look at the level before the
 * archive is written. The packing runs **in the dialog** — the spinner, the percentage and the bar are here, not in the
 * header — and the archive is built from the map in the memory (see `exportLevel.ts`), so a delete of the editor is in
 * the file and a level opened from a zip or from the data directory comes out the same way.
 */
type ExportState = 'idle' | 'packing' | 'done' | 'failed'

/**
 * How long the mark of the end of an export stays on the button, in milliseconds.
 */
const MARK_LINGER_MS = 2000

const isOpen = ref(false)

const state = ref<ExportState>('idle')

const percent = ref(0)

const failure = ref('')

/**
 * What the export found, as the Notices of the dialog: the faces the square of the map cut, the tile under a spawn
 * without a floor, and the textures the split of a batch copied.
 */
const notices = ref<string[]>([])

/**
 * The problems the export found, beside the ones of the rooms of the level.
 *
 * @remarks
 * Today one: a copy of a texture the split of a big level made (TODO 104) whose bytes are not in the editor, so the
 * faces of its batch will not draw in the game.
 */
const exportProblems = ref<string[]>([])

/**
 * Reads the faces the square of the map left out of the archive, as one short notice.
 *
 * @param clipped How many faces lost a part of themselves to the square of the map.
 * @param dropped How many faces stood outside the square whole.
 *
 * @returns The notice, or an empty text when the map had no face outside it.
 */
function truncatedTextOf(clipped: number, dropped: number): string {
  const count = clipped + dropped

  if (count === 1) {
    return '1 face is truncated from the export due to partially or fully being out of bounds.'
  }

  if (count > 1) {
    return `${count} faces are truncated from the export due to partially or fully being out of bounds.`
  }

  return ''
}

/**
 * The seed of the field: the one of the url when the dialog opens, and whatever the user writes then.
 *
 * @remarks
 * The field writes a **string** (it is a text input), and the value of the url is read as text too: the seed is a number
 * for the generator, and text in the archive and in the address bar.
 */
const seed = ref<string>(levelSeed.value ?? '')

/**
 * Whether the archive carries the corners that put the level in the middle of the game's map.
 *
 * @remarks
 * Off for a level of the game: the two quads that carry them are not faces the author made, and a level of the game
 * must not get them (2026-11-27, the owner). On by default for a blank map (2026-12-24, the owner): the map starts
 * near the middle of the world, and the generated minimap is centered with the same corners already while editing. The
 * dialog sets the value from the map on every open, and the level itself is not touched: the export adds them at the
 * last minute.
 */
const centersMap = ref<boolean>(false)

/**
 * Whether the archive carries the steps of the level, which make it a save of itself.
 *
 * @remarks
 * Off by default (2026-11-28, the owner): the steps are the author's work in the browser, and the big ones are heavy.
 * A level built from an imported mesh has an import record of tens of thousands of polygons, and the settings of the
 * archive grew to 272 MB with it (TODO 335). The archive is the **result** of the level, and a save of it only when
 * the author asks for one.
 */
const withHistory = ref<boolean>(false)

/**
 * The level index of the field: the one the level was opened with, and whatever the user writes then.
 *
 * @remarks
 * `v-model` on a `<input type="number">` writes a **number** when the field parses as one, and an empty string when it
 * is empty: the type says so, and the export reads it as text (`levelIndexOf`).
 */
const levelIndex = ref<string | number>('')

let markTimer: ReturnType<typeof setTimeout> | undefined

const map = computed(() => {
  return levelStore.map.value
})

/**
 * What is wrong with the rooms of the level, the lines the Room Inspector shows as warnings.
 *
 * @remarks
 * A face in no room is a face the game draws nowhere (it has a collision only), so the dialog says it before the archive
 * is written (2026-11-27, the owner). The notices of the panel are consequences of the level and not problems, so they
 * stay out of the way of the export.
 */
const warnings = computed(() => {
  const current = map.value

  if (current === undefined) {
    return []
  }

  return roomProblemsOf(current).filter((problem) => {
    return problem.kind === 'warning'
  })
})

/**
 * What the level says of itself before the archive is written: the fixed objects it left outside its rooms.
 *
 * @remarks
 * The author wants to know this before the archive is written, not after (2026-11-28, the owner): the dialog reads the
 * level when it opens, and the report of the export puts its own lines beside this one.
 *
 * @returns The notice of the leftovers, or an empty text when every fixed object of the level stands in a room.
 */
const strandedNotice = computed<string>(() => {
  const current = map.value

  if (current === undefined) {
    return ''
  }

  return strandedTextOf(
    entitiesWithoutFloorOf(current).map((entity) => {
      return entity.name
    }),
  )
})

/**
 * The lines of the Notices section: what the level says when the dialog opens, and what the export found.
 */
const noticeTexts = computed<string[]>(() => {
  if (strandedNotice.value === '') {
    return notices.value
  }

  return [strandedNotice.value, ...notices.value]
})

/**
 * The line of the `.rooms` source with problems: the level is built from its valid parts, and the archive follows the
 * level (2026-12-07, the owner: the partial level is exported with a warning).
 */
const sourceWarning = computed<string>(() => {
  const count = roomsSourceDiagnostics.value.filter((diagnostic) => {
    return diagnostic.severity === 'error'
  }).length

  if (count === 0) {
    return ''
  }

  if (count === 1) {
    return 'The .rooms source has 1 error: the export contains only the valid parts of the level.'
  }

  return `The .rooms source has ${count} errors: the export contains only the valid parts of the level.`
})

/**
 * The lines of the Warnings section: what is wrong with the rooms, what the export found, and the source with problems.
 */
const warningTexts = computed(() => {
  const texts = [
    ...warnings.value.map((problem) => {
      return problem.text
    }),
    ...exportProblems.value,
  ]

  if (sourceWarning.value !== '') {
    return [...texts, sourceWarning.value]
  }

  return texts
})

const hasLevel = computed(() => {
  return map.value !== undefined
})

/**
 * Reads the bytes of a texture the split of the batches copied.
 *
 * @remarks
 * The copy is a second file of a texture the level already has, so its bytes are the ones of the level's file: the
 * catalog knows where they came from (the zip of the level, the assets of the generator, the data directory) and the
 * extension of the file decides how the game reads the archive's copy.
 *
 * @param from The name of the texture the level has.
 *
 * @returns The bytes and the extension of the file, or `undefined` when no source of the editor has it.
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
 * The steps of the level, when the author wants the archive to be a save of it.
 *
 * @returns The steps, or `undefined` when the archive is only the result of the level.
 */
function historyOfArchive(): HistorySnapshot | undefined {
  if (!withHistory.value) {
    return undefined
  }

  // the archive carries the steps of the source of the `.rooms` editor with the text they stand on (TODO 451): a load
  // seeds the text from the archive, and the steps come back on the stack of the level
  return snapshotOfHistory()
}

const label = computed(() => {
  if (state.value === 'packing') {
    return `Packing… ${percent.value}%`
  }

  if (state.value === 'done') {
    return 'Downloaded'
  }

  if (state.value === 'failed') {
    return 'Failed'
  }

  return 'Export as ZIP'
})
/**
 * The tone of the export button: the plain plate, the finished export or the failed one.
 */
const exportTone = computed<'plain' | 'ok' | 'danger'>(() => {
  if (state.value === 'done') {
    return 'ok'
  }

  if (state.value === 'failed') {
    return 'danger'
  }

  return 'plain'
})

/**
 * What the button of the header says in a tooltip.
 *
 * @returns The text the tooltip shows.
 */
function titleOf(): string {
  if (state.value === 'packing') {
    return 'The level is packed into a zip, the progress is in the dialog'
  }

  return 'Export the level as a zip'
}

/**
 * Opens the dialog on the level of the screen, with the values of the url.
 *
 * @remarks
 * The fields are filled on **every open**, so the dialog says what the level is now: a level that was opened again
 * brings its own index, and the seed of the url is the one the level was made with. A packing that runs is not reset by
 * opening the dialog again: the percentage it shows is the one of the step it is on.
 */
function open(): void {
  const current = map.value

  if (current === undefined) {
    return
  }

  seed.value = levelSeed.value ?? ''
  levelIndex.value = current.dlf.header.levelIdx.toString()
  centersMap.value = isBlankMapOf(currentMapId.value)

  // the author and the page of the level are the ones the zip carries, and only while that zip is the level on the
  // screen: a value left from another map would sign this archive with them (2026-11-28, the owner: a flat level kept
  // the name and the page of the custom map exported before it)
  const inherited = currentMapManifest.value

  authorName.value = inherited?.author?.name ?? ''
  projectHomepage.value = inherited?.project?.homepage ?? ''

  if (state.value !== 'packing') {
    state.value = 'idle'
    percent.value = 0
    failure.value = ''
  }

  isOpen.value = true
}

/**
 * Closes the dialog: a packing that still runs finishes on its own, and the file goes to the browser.
 */
function close(): void {
  isOpen.value = false
}

function showMark(mark: 'done' | 'failed'): void {
  state.value = mark

  if (markTimer !== undefined) {
    clearTimeout(markTimer)
  }

  markTimer = setTimeout(() => {
    state.value = 'idle'
    percent.value = 0
    markTimer = undefined
  }, MARK_LINGER_MS)
}

/**
 * The minimap and offsets the export requests, with the notices they make.
 */
type MinimapExportPlan = {
  /**
   * What the export writes as the minimap, or `undefined` when it writes none.
   */
  readonly minimap: ExportMinimap | undefined
  /**
   * The corrected offsets file, when the generated map needs one.
   */
  readonly minimapOffsets: ArrayBuffer | undefined
  /**
   * What the dialog says about the minimap after the export.
   */
  readonly notices: readonly string[]
}

/**
 * The corrected offsets file and the notice of a generated map.
 */
type MinimapOffsetsPlan = {
  /**
   * The bytes of the full corrected file, when one is needed.
   */
  readonly offsets: ArrayBuffer | undefined
  /**
   * What the dialog says about the offsets.
   */
  readonly notices: readonly string[]
}

/**
 * Reads the offsets file of a generated map, and corrects the line of the level when needed.
 *
 * @param baseBytes The bytes of the existing `mini_offsets.ini`.
 * @param exportLevel The index the exported level gets.
 *
 * @returns The corrected full file, when one is needed, and its notice.
 */
function minimapOffsetsPlanOf(baseBytes: ArrayBuffer, exportLevel: number): MinimapOffsetsPlan {
  const baseText = new TextDecoder('iso-8859-1').decode(baseBytes)
  const offset = minimapOffsetOf(exportLevel, parseMinimapOffsetsOf(baseText))

  if (offset.x === 0 && offset.y === 0) {
    return { offsets: undefined, notices: [] }
  }

  if (minimapHasFixedOffsetOf(exportLevel)) {
    return {
      offsets: undefined,
      notices: [
        `The game fixes the minimap offset of level ${exportLevel} to (${offset.x}, ${offset.y}); the generated map starts at the bounds of the mesh, so the marker may drift.`,
      ],
    }
  }

  const corrected = minimapOffsetsTextOf(baseText, exportLevel)

  if (corrected === undefined) {
    return { offsets: undefined, notices: [] }
  }

  const bytes = new TextEncoder().encode(corrected)

  return {
    offsets: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    notices: [
      `The archive sets the minimap offset of level ${exportLevel} to 0 0 in mini_offsets.ini, so the generated map lines up with the marker.`,
    ],
  }
}

/**
 * Reads the minimap bytes of the export, or asks the export to generate them.
 *
 * @remarks
 * The source of the widget is honoured: an existing map goes in as it is, a generated map is built from the exported
 * mesh, and a missing map falls back to the generated map when the level has a mesh. A generated map starts at the
 * bounds of the mesh, so when the game would use a different offset for the exported level, a full corrected
 * `mini_offsets.ini` goes beside it (the engine fixes four levels, which only a notice can report). Without an existing
 * offsets file in the level sources there is nothing to correct, so no file is written.
 *
 * @param current The level to export.
 * @param exportLevel The index the exported level gets.
 *
 * @returns The minimap request, the offsets file and the notices.
 */
async function minimapPlanOf(current: ArxMap, exportLevel: number): Promise<MinimapExportPlan> {
  const source = minimapSource.value
  const enabled = minimapEnabled.value
  let image: ArrayBuffer | undefined

  if (source !== 'generated') {
    image = await readMinimapImageOf(exportLevel, source, current, levelZipData.value)
  }

  const canGenerate = current.visiblePolygons.length > 0
  const generate = source === 'generated' || (image === undefined && canGenerate)
  let minimap: ExportMinimap | undefined

  if (enabled) {
    if (generate) {
      minimap = { generated: true }
    } else if (image !== undefined) {
      minimap = { bytes: image }
    }
  } else if (generate) {
    minimap = { generated: true, blank: true }
  } else {
    minimap = { bytes: blankMinimapOf(image) }
  }

  let minimapOffsets: ArrayBuffer | undefined
  const messages: string[] = []

  if (enabled && generate) {
    const baseBytes = await readLevelFileOf(MINIMAP_OFFSETS_PATH, current.assets, levelZipData.value)

    if (baseBytes !== undefined) {
      const offsetsPlan = minimapOffsetsPlanOf(baseBytes, exportLevel)

      minimapOffsets = offsetsPlan.offsets
      messages.push(...offsetsPlan.notices)
    }
  }

  return { minimap, minimapOffsets, notices: messages }
}

/**
 * The size and the origin of the exported minimap.
 */
type ExportedMinimapInfo = {
  /**
   * The width of the bitmap in pixels.
   */
  readonly width: number
  /**
   * The height of the bitmap in pixels.
   */
  readonly height: number
  /**
   * Whether the bitmap was generated from the mesh.
   */
  readonly generated: boolean
}

/**
 * What the notices of an export are read from.
 */
type ExportNoticeFields = {
  /**
   * The textures no source of the editor has.
   */
  readonly texturesMissing: readonly string[]
  /**
   * The notice of the faces the square of the map cut, when it is not empty.
   */
  readonly truncated: string
  /**
   * The minimap the export wrote, when it wrote one.
   */
  readonly minimap: ExportedMinimapInfo | undefined
  /**
   * The minimap request and its notices.
   */
  readonly minimapPlan: MinimapExportPlan
  /**
   * Whether the export added a tile under the spawn.
   */
  readonly floor: boolean
  /**
   * How many texture copies the split of the batches made.
   */
  readonly copies: number
  /**
   * What the export kept of the source archive, when the level was opened from one.
   */
  readonly sourceArchive: SourceArchiveInfo | undefined
}

/**
 * Builds the notice of the missing textures.
 *
 * @param missing The textures no source of the editor has.
 *
 * @returns The notice, or `undefined` when every texture is known.
 */
function textureNoticeOf(missing: readonly string[]): string | undefined {
  if (missing.length === 0) {
    return undefined
  }

  return `The level names textures no source has, and shows the placeholder for them: ${missing.join(', ')}.`
}

/**
 * Builds the notice of a generated minimap larger than the game's grid.
 *
 * @param minimap The minimap the export wrote.
 *
 * @returns The notice, or `undefined` when the minimap fits or the export wrote none.
 */
function minimapGridNoticeOf(minimap: ExportedMinimapInfo | undefined): string | undefined {
  if (minimap?.generated !== true || !minimapEnabled.value) {
    return undefined
  }

  if (minimap.width <= MINIMAP_GRID_PIXELS && minimap.height <= MINIMAP_GRID_PIXELS) {
    return undefined
  }

  const widthMeters = Math.round(minimap.width / MINIMAP_PIXELS_PER_METER)
  const heightMeters = Math.round(minimap.height / MINIMAP_PIXELS_PER_METER)

  return `The generated minimap is ${minimap.width} by ${minimap.height} pixels (${widthMeters} by ${heightMeters} meters), larger than the 160 meter minimap grid of the game; the game cuts the outer part off.`
}

/**
 * Builds the notice of the texture copies the split of the batches made.
 *
 * @param copies How many copies the split made.
 *
 * @returns The notice, or `undefined` when no copy was made.
 */
function copiesNoticeOf(copies: number): string | undefined {
  if (copies === 0) {
    return undefined
  }

  let unit = 'textures are'

  if (copies === 1) {
    unit = 'texture is'
  }

  return `${copies} ${unit} copied, because a batch of a room may hold 65 535 indices.`
}

/**
 * Builds the notice of the files the export kept from the source archive.
 *
 * @param sourceArchive What the export kept of the source archive, when the level was opened from one.
 *
 * @returns The notice, or `undefined` when the archive kept no file of the source archive.
 */
function keptSourceNoticeOf(sourceArchive: SourceArchiveInfo | undefined): string | undefined {
  if (sourceArchive === undefined || sourceArchive.preserved === 0) {
    return undefined
  }

  if (sourceArchive.preserved === 1) {
    return 'The archive keeps 1 file of the source archive that the editor did not change.'
  }

  return `The archive keeps ${sourceArchive.preserved} files of the source archive that the editor did not change.`
}

/**
 * Builds the notice of the files of the source archive the editor could not read.
 *
 * @param sourceArchive What the export kept of the source archive, when the level was opened from one.
 *
 * @returns The notice, or `undefined` when every file of the source archive could be read.
 */
function unreadableSourceNoticeOf(sourceArchive: SourceArchiveInfo | undefined): string | undefined {
  if (sourceArchive === undefined || sourceArchive.unreadable.length === 0) {
    return undefined
  }

  const paths = sourceArchive.unreadable.join(', ')

  if (sourceArchive.unreadable.length === 1) {
    return `The editor could not read 1 file of the source archive, so the archive does not carry it: ${paths}.`
  }

  return `The editor could not read ${sourceArchive.unreadable.length} files of the source archive, so the archive does not carry them: ${paths}.`
}

/**
 * Builds the notice of the tile under the spawn.
 *
 * @param floor Whether the export added the tile.
 *
 * @returns The notice, or `undefined` when the level had a floor.
 */
function floorNoticeOf(floor: boolean): string | undefined {
  if (!floor) {
    return undefined
  }

  return 'The level had no floor under the player, so a tile was added there.'
}

/**
 * Builds the notices of an export.
 *
 * @param fields What the notices are read from.
 *
 * @returns The notices, in the order the dialog shows them.
 */
function exportNoticesOf(fields: ExportNoticeFields): readonly string[] {
  const candidates = [
    textureNoticeOf(fields.texturesMissing),
    fields.truncated,
    minimapGridNoticeOf(fields.minimap),
    ...fields.minimapPlan.notices,
    floorNoticeOf(fields.floor),
    copiesNoticeOf(fields.copies),
    keptSourceNoticeOf(fields.sourceArchive),
    unreadableSourceNoticeOf(fields.sourceArchive),
  ]
  const messages = candidates.filter((candidate): candidate is string => {
    return candidate !== undefined && candidate !== ''
  })

  return messages
}

/**
 * Writes the level as a zip, with the values of the dialog, and gives it to the browser.
 *
 * @remarks
 * The packing runs on this thread and blocks it for a few seconds on a big level (level 11: the scene is the slow one),
 * so the dialog follows the steps the export reports: a spinner, the percentage and the bar while it runs, a check when
 * the file went to the browser. The spinner is a `transform` animation, which the compositor turns even while the
 * packing holds the thread.
 */
async function exportIt(): Promise<void> {
  const current = map.value

  if (current === undefined || state.value === 'packing') {
    return
  }

  state.value = 'packing'
  percent.value = 0
  failure.value = ''
  notices.value = []
  exportProblems.value = []
  const sourceArchiveData = levelZipData.value

  // the button has to read as busy **before** the packing takes the thread: one frame of it
  await nextTick()
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => {
      resolve()
    })
  })

  // the steps of the level: an archive with them is a save of the level, not only its result, and the author decides
  // whether it is one
  const history = historyOfArchive()
  flushRoomsDrafts()
  const draft = readRoomsDraft(current.fingerprint, currentMapId.value)
  const presetSource = roomsSourceOfMap(currentMapId.value) ?? ''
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

  try {
    // the minimap of the exported index: the source is the one the widget shows, and the archive writes it to the map of
    // the real level. A generated map is drawn from the exported mesh; a switched off minimap writes a black bitmap,
    // which hides it in the game
    const exportLevel = levelIndexOf(levelIndex.value.toString())
    const minimapPlan = await minimapPlanOf(current, exportLevel)

    // the textures the game does not have: the pictures of the level's zip and the placeholder of the generator. They
    // are read here, where the page can fetch an asset of the build, and the archive only writes the bytes
    const textures = await exportTexturesFor(current, levelTextureSources(), undefined, {
      // the catalog knows the textures of the zip, of the generator and of the data directory, and the source of the
      // level marks the ones the game has (`arx`): a name neither of them knows is a file nobody has, and the level
      // shows the placeholder for it
      isKnown: (name) => {
        return current.arxTextureNames.has(name) || entryOfName(name) !== undefined
      },
      normalise: normaliseTextureOf,
    })

    const {
      name,
      data,
      clipped,
      dropped,
      floor,
      copies,
      uncopied,
      minimap: exportedMinimap,
      sourceArchive: keptSourceArchive,
    } = await exportLevelZip(
      current,
      (value): void => {
        percent.value = value
      },
      {
        levelIndex: exportLevel,
        // the corners that center the map, at the last minute: the level of the editor stays the way the author left it
        centerMap: centersMap.value,
        // the switches of the light layer: a layer that is off is not in the file, and a static-off level is dark.
        // The profiles with a light of their own read no light, so their palette is in the file whatever the switch says
        staticLights: isStaticLightOn(),
        dynamicLights: isDynamicLightsVisible.value,
        // an empty field means the seed the level already has (the number the game's generator made for it)
        seed: exportSeedOf(seed.value) ?? current.settings.seed,
        // the base the zip came with (the name of the mod, its version, its author), which the archive keeps, and the
        // pose of the camera on the level, which a zip opens on
        manifest: currentMapManifest.value,
        camera: poseOfMap(currentMapId.value),
        author: authorOf(authorName.value),
        project: projectOf(projectHomepage.value),
        roomNames: roomNamesJson(),
        groups: faceGroupsJsonOf(),
        history,
        roomsSource,
        roomsSourceMode,
        scriptEdits: editedScriptTextsOf(scriptEditStore, current.fingerprint),
        textures: textures.textures,
        // the names no source of the editor has: their containers take the placeholder of the generator, so the game
        // draws that instead of a hole (2026-12-09, the owner)
        placeholderNames: new Set(textures.missing),
        // a level too big for the game gets a copy of its texture (TODO 104): the bytes come from here, where the
        // catalog can reach the zip of the level, the assets of the generator and the data directory
        readTextureFile: readTextureFileOf,
        // the archive the level came from: its files the export does not write itself go back into the archive (TODO 510)
        ...(sourceArchiveData !== undefined && {
          sourceArchive: sourceArchiveData,
          sourceLevelPaths: sourceLevelPathsOf(sourceArchiveData),
        }),
        ...(minimapPlan.minimap !== undefined && { minimap: minimapPlan.minimap }),
        ...(minimapPlan.minimapOffsets !== undefined && { minimapOffsets: minimapPlan.minimapOffsets }),
      },
    )

    const truncated = truncatedTextOf(clipped, dropped)

    notices.value = [
      ...exportNoticesOf({
        texturesMissing: textures.missing,
        truncated,
        minimap: exportedMinimap,
        minimapPlan,
        floor,
        copies,
        sourceArchive: keptSourceArchive,
      }),
    ]

    if (uncopied.length > 0) {
      exportProblems.value.push(
        `The copy of ${uncopied.join(', ')} is not in the archive, because the editor has no file for it: the faces of that batch will not draw in the game.`,
      )
    }

    downloadBinaryAs(name, data, 'application/zip')
    showMark('done')
  } catch (error) {
    // the error the export throws is the reason the file is not there (a level without a polygon), and the dialog has
    // the room to say it: a toast of the editor is a later round
    // eslint-disable-next-line no-restricted-syntax -- the value is unknown, and the wrapper is the coercion that can not throw
    let message = String(error)

    if (error instanceof Error) {
      message = error.message
    }

    failure.value = message
    showMark('failed')
  }
}

onBeforeUnmount(() => {
  if (markTimer !== undefined) {
    clearTimeout(markTimer)
    markTimer = undefined
  }
})
</script>

<template>
  <div class="ExportMap">
    <button
      class="open"
      type="button"
      :disabled="!hasLevel"
      :aria-label="titleOf()"
      v-tooltip="titleOf()"
      @click="open"
    >
      <Download :size="14" />
      <span class="label">Export Map</span>
    </button>

    <Modal v-if="isOpen" title="Export Map" @close="close">
      <div class="field">
        <label for="export-seed">Seed</label>
        <input id="export-seed" v-model="seed" type="text" autocomplete="off" />
        <p class="helper">
          Used by the random number generator. Use any text as a seed, otherwise a number between 100.000.000 and
          999.999.999 is automatically assigned.
        </p>
      </div>

      <div class="field">
        <label for="export-level-index">Level index</label>
        <NumberField
          id="export-level-index"
          :model-value="String(levelIndex)"
          label="Level index"
          inputmode="numeric"
          @update:model-value="levelIndex = $event"
        />
        <p class="helper">Set to 1 to make Arx Fatalis load the map upon starting a new quest.</p>
      </div>

      <div class="field">
        <label class="check" for="export-center-map">
          <input id="export-center-map" v-model="centersMap" type="checkbox" />
          <span>Center the map in the world</span>
        </label>
        <p class="helper">
          Moves the level to the middle of the map in the in-game quest book (F3 in Arx Fatalis by default). Keep it off
          for the original levels of the game.
        </p>
      </div>

      <div class="field">
        <label class="check" for="export-history">
          <input id="export-history" v-model="withHistory" type="checkbox" />
          <span>Export editing history for persisting undo/redo steps</span>
        </label>
        <p class="helper">
          The archive opens with its undo history and the level it was made on, so it is a save of itself. A big import
          makes the file a lot bigger, and the steps are in the browser of the editor anyway.
        </p>
      </div>

      <div class="field">
        <label for="export-author-name">Author's name</label>
        <input id="export-author-name" v-model="authorName" type="text" autocomplete="off" />
      </div>

      <div class="field">
        <label for="export-homepage">Project homepage</label>
        <input id="export-homepage" v-model="projectHomepage" type="text" autocomplete="off" />
        <p class="helper">A link to a moddb or nexusmods page or a custom website where this mod is hosted.</p>
      </div>

      <!-- the bar is always in the dialog, hidden while nothing runs: a removed element would make the dialog jump -->
      <div class="progress" :class="{ 'is-hidden': state !== 'packing' }">
        <div class="bar" :style="{ width: `${percent}%` }"></div>
      </div>

      <section v-if="warningTexts.length > 0" class="warnings">
        <SectionTitle>Warnings</SectionTitle>
        <p v-for="warning in warningTexts" :key="warning" class="warning">{{ warning }}</p>
      </section>

      <section v-if="noticeTexts.length > 0" class="notices">
        <SectionTitle>Notices</SectionTitle>
        <p v-for="notice in noticeTexts" :key="notice" class="notice">{{ notice }}</p>
      </section>

      <p v-if="failure !== ''" class="failure">{{ failure }}</p>

      <template #actions>
        <Button class="export" :label="label" :tone="exportTone" :disabled="state === 'packing'" @click="exportIt">
          <LoaderCircle v-if="state === 'packing'" class="spinner" :size="14" />
          <Check v-else-if="state === 'done'" class="mark" :size="14" />
          <X v-else-if="state === 'failed'" class="mark" :size="14" />
          <Download v-else :size="14" />
        </Button>
      </template>
    </Modal>
  </div>
</template>

<style scoped lang="scss">
@use '../palette' as *;

// the way out of the level: the same frame as the buttons of the header, with its own label so the way to get the work
// out of the editor is not a guess. The dialog is the export itself, see the script.
.ExportMap {
  display: inline-flex;
  align-items: center;

  .open {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 22px;
    padding: 0 8px;
    color: $text-icon;
    font: inherit;
    background: transparent;
    border: 1px solid $border;
    border-radius: 4px;
    cursor: pointer;

    &:hover:not(:disabled) {
      background: $surface-panel;
    }

    &:disabled {
      opacity: 0.5;
      cursor: default;
    }

    .label {
      white-space: nowrap;
    }
  }
}

// the dialog of the export: `Modal.vue` teleports its content to the body, so these elements are **not** under
// `.ExportMap` — the styles of the dialog are at the top level of the block, where a nested selector would not reach it

// one value of the dialog: the label above the field, the helper lines under it
.field {
  margin-bottom: 14px;

  label {
    display: block;
    margin-bottom: 3px;
    color: $text;
  }

  input {
    box-sizing: border-box;
    width: 100%;
    padding: 4px 6px;
    color: $text-strong;
    font: inherit;
    background: $surface-panel;
    border: 1px solid $border;
    border-radius: 4px;

    &:focus {
      border-color: $interactive;
      outline: none;
    }
  }

  // a checkbox and its caption on one line: the label of the dialog sits above its field, and this one is the field
  label.check {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 0;
    cursor: pointer;
  }

  input[type='checkbox'] {
    width: auto;
    margin: 0;
    accent-color: $accent;
  }

  // the line under the field: what the value means, in the gray of a caption (the material ui helper text)
  .helper {
    margin: 3px 0 0;
    color: $text-subtle;
    font-size: 0.9em;
  }
}

// the percentage of the packing, in the dialog and not in the header: a thin bar that the steps fill. It keeps its place
// while nothing runs (`visibility`, not `display`), so the dialog does not jump when the export starts or ends
.progress {
  height: 3px;
  margin: 2px 0 4px;
  overflow: hidden;
  background: $border-dark;
  border-radius: 2px;

  &.is-hidden {
    visibility: hidden;
  }

  .bar {
    height: 100%;
    background: $interactive;
    transition: width 120ms linear;
  }
}

// the problems of the level the Room Inspector shows too: the author has to fix them before the archive goes out, so
// they read in the warning color with the title of the inspector. The section **breaks out** of the padding of the
// dialog (the 12px of `Modal`'s body), so the line over it runs from edge to edge, and the content keeps the inset of
// the rest of the dialog (2026-11-27, the owner)
.warnings {
  margin: 0 -12px 14px;
  padding: 8px 12px 0;
  border-top: 1px solid $border-dark;

  // the title of the inspector carries the inset of the panel's rows; in the dialog the warnings start where the fields
  // start, so the two lines keep no horizontal padding (2026-11-27, the owner)
  .SectionTitle {
    padding: 0;
  }
}

// the notices of the archive: the frame of the warnings, and a quiet line under the title (the faces the map cut read as
// a note and not as a problem of the level)
.notices {
  margin: 0 -12px 14px;
  padding: 8px 12px 0;
  border-top: 1px solid $border-dark;

  .SectionTitle {
    padding: 0;
  }
}

.notice {
  margin: 0 0 2px;
  color: $text-muted;
  font-size: 12px;
  line-height: 1.35;
}

// the title of the block is the one of the Room Inspector (`SectionTitle`: a small white caption), so the two read the
// same wherever the warnings of the level are shown

.warning {
  margin: 0 0 2px;
  color: $accent;
  font-size: 12px;
  line-height: 1.35;
}

// why the file is not there
.failure {
  margin: 4px 0 0;
  color: $danger-bright;
  font-size: 0.9em;
}

// the button of the dialog: the primary action, the only one with a frame of its own, as wide as the dialog (the way the
// dialog of the data directory draws its one button)
@keyframes ExportMap-spin {
  to {
    transform: rotate(1turn);
  }
}
</style>
