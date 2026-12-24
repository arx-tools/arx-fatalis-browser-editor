import { DLF, FTS, LLF } from 'arx-convert'
import type { ArxDLF, ArxFTS, ArxPolygon } from 'arx-convert/types'
import { MAP_WIDTH_IN_CELLS } from 'arx-convert/utils'
import { getHeaderSize } from 'arx-header-size'
import JSZip from 'jszip'
import type { ArxMap } from '../../../generator/ArxMap.ts'
import { MANIFEST_NAME } from '../../../generator/manifest.ts'
import { anchorMode } from '../anchors/anchorMode.ts'
import { anchorGraphOf, anchorGraphOfNow } from '../anchors/anchorGraphCache.ts'
import type { GeneratedAnchorGraph } from '../anchors/generatorClient.ts'
import { encodedScriptBytesOf } from '../asl/scriptEncoding.ts'
import { syncGeneratedPortals } from '../level/edit/generatedPortals.ts'
import { guardPolygonsOf } from '../level/mapGuards.ts'
import {
  MINIMAP_OFFSETS_PATH,
  blankMinimapOf,
  bmpSizeOf,
  boundsOfPolygonsOf,
  minimapDrawPolygonsOf,
  minimapExportPathOf,
} from '../level/minimap/minimap.ts'
import { cachedGeneratedMinimapOf } from '../level/minimap/minimapCache.ts'
import { litLlfOf } from '../level/edit/lightingLights.ts'
import { EDITOR_GROUPS_PATH, EDITOR_ROOMS_PATH, editorGroupsJsonOf, editorRoomsJsonOf } from '../editorFiles.ts'
import { NO_ROOM } from '../rooms/roomList.ts'
import { BLANK_LEVEL_TEXTURE } from '../../../generator/assets.ts'
import { clippedToMapOf } from '../../../generator/clipToMap.ts'
import {
  floorTileOf,
  floorsUnderOf,
  nearestFaceOf,
  spawnFeetOf,
  spawnFloorProbeOf,
  spawnOutsideMapOf,
} from '../../../generator/arxMap/spawnFloor.ts'
import {
  editorSettingsJsonOf,
  ROOMS_SOURCE_PATH,
  SETTINGS_PATH,
  SOURCE_FOLDER,
} from '../level/source/editorSettings.ts'
import type { LevelFiles } from '../level/source/levelSource.ts'
import { packLevelFile, packWholeFile } from '../level/source/packedFile.ts'
import { buildExportDlf } from './level/dlf.ts'
import { applyGeneratedAnchors } from './level/anchors.ts'
import { buildExportFts, cellOrderedPolygonsOf } from './level/fts.ts'
import { buildExportLlf, freshPaletteInChunksOf, freshPaletteOf } from './level/llf.ts'
import { buildExportManifest, editorBuildOf, namesOfExport, renumberedRoomNamesOf } from './level/manifest.ts'
import type { ExportOptions, TextureCopyReader } from './level/options.ts'
import { PLACEHOLDER_TEXTURE, TEXTURE_FOLDER, type ExportTexture } from './exportTextures.ts'
import { writeSourceArchiveOf, type SourceArchiveInfo } from './sourceArchive.ts'
import { splitTextureBatchesOf, textureStemOf, type TextureCopy } from './textureBatches.ts'

/**
 * The name the browser saves the archive of a level under.
 *
 * @remarks
 * The archive is what a mod of the game is: a folder of level files the user drops in the data directory. The name
 * carries the time of the export, so two downloads of the same level do not overwrite each other in the folder of the
 * browser (2026-11-24, the owner: every export was a `mod.zip`).
 *
 * @param at The time of the export, in the clock of the page.
 *
 * @returns The name, for example `arx-fatalis-browser-editor-export-2026-11-24T14-09-12.zip`.
 */
export function exportZipNameOf(at: Date): string {
  /**
   * Writes a number of the clock with two digits.
   *
   * @param value The number of the clock.
   *
   * @returns The number, padded to two digits.
   */
  function pad(value: number): string {
    return value.toString().padStart(2, '0')
  }

  const date = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`
  const time = `${pad(at.getHours())}-${pad(at.getMinutes())}-${pad(at.getSeconds())}`

  return `arx-fatalis-browser-editor-export-${date}T${time}.zip`
}

/**
 * How far the export is, in percent, at the steps it reports.
 *
 * @remarks
 * The values are the **time** of the steps, not their count: the scene of the level is a few megabytes, and packing it
 * is most of the wait (level 11: 6,3 MB, ~9 s of the 11 s). The numbers are the ones the archived editor showed.
 */
export const EXPORT_PROGRESS = {
  start: 0,
  sceneBuilt: 10,
  scenePacked: 70,
  lightingPacked: 80,
  descriptionPacked: 90,
  zipped: 100,
} as const

/**
 * The step the export reports its progress with.
 */
export type ExportProgressHandler = (percent: number) => void

/**
 * How long a step lets the page paint before the next one starts, in milliseconds.
 *
 * @remarks
 * The packing is synchronous, so the page can only update between the steps: a macrotask with a frame's worth of delay
 * gives the browser the room to paint the percentage and to keep the spinner of the button turning (that one is a
 * compositor animation, so it turns even while a step runs).
 */
const PAINT_PAUSE_MS = 16

/**
 * Gives the browser a moment to paint.
 *
 * @returns A promise that settles after the pause.
 */
async function nextPaint(): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(() => {
      resolve()
    }, PAINT_PAUSE_MS)
  })
}

/**
 * The size of the square the polygons of an FTS are sorted into, in the units of the game.
 */
const MAP_SIZE = MAP_WIDTH_IN_CELLS * 100

/**
 * What the export did to the faces of the level on the way to the files.
 */
type ExportedPolygons = {
  /**
   * The polygons of the archive, in the order the FTS writes them.
   */
  readonly polygons: ArxPolygon[]
  /**
   * The polygons of the level the minimap is drawn from.
   *
   * @remarks
   * These are the visible faces of the level, cut to the square of the map, without the guard quads that only center
   * the player arrow and without the tile under the spawn: the bounds of the bitmap still come from the exported mesh,
   * with the guards, so the player marker of the game lands on the place of the mesh.
   */
  readonly minimapPolygons: ArxPolygon[]
  /**
   * How many faces the square of the map cut a part of.
   */
  readonly clipped: number
  /**
   * How many faces stood outside the map whole, and are left out.
   */
  readonly dropped: number
  /**
   * Whether the export put a tile under the spawn, because the level had no floor there.
   */
  readonly floor: boolean
}

/**
 * Reads the polygons the files of the archive are written from, in the order the FTS writes them.
 *
 * @remarks
 * The corners that center the map join the list here and not in the level: they are the quads the game reads the arrow
 * of the player from, and the level of the editor is not the place of them (2026-11-27, the owner). The faces that stand
 * past the square of the map are **cut down to it** here too, the way the Arx Level Generator cut them at its own end:
 * the game has a cell for the faces of the square only, and a face that stands past it can not be written at all
 * (TODO 106). The order is the one of the cells either way, because the palette of the lighting goes with it.
 *
 * @param map The level to write.
 * @param options The options of the export: whether the archive centers the map.
 *
 * @returns The polygons of the archive, and what the map cut of them.
 *
 * @throws When the spawn of the level stands outside the map: the game would open the level without a player.
 */
function exportedPolygonsOf(map: ArxMap, options: ExportOptions): ExportedPolygons {
  const polygons = map.visiblePolygons
  const container = polygons[0]?.textureContainerId ?? map.polygons[0]?.textureContainerId ?? 0
  const visibleClip = clippedToMapOf(polygons)
  let guardClip: { readonly polygons: ArxPolygon[]; readonly clipped: number; readonly dropped: number } = {
    polygons: [],
    clipped: 0,
    dropped: 0,
  }

  if (options.centerMap === true) {
    guardClip = clippedToMapOf(guardPolygonsOf(container))
  }

  const minimapPolygons = [...visibleClip.polygons]
  const exported = [...visibleClip.polygons, ...guardClip.polygons]

  const feet = spawnFeetOf(map)

  // the spawn of the level is the point the game loads the player on: a spawn off the map opens the level without a
  // player, so the export says so and stops, and a spawn over a hole gets the tile the generator put under its feet
  // (2026-10-31, 2026-11-26, the owner)
  if (spawnOutsideMapOf(feet)) {
    throw new Error(
      `The spawn of the level stands outside the map: its feet are at x ${feet.x.toFixed(0)}, z ${feet.z.toFixed(0)}, and the map holds 0 to ${MAP_SIZE}. The game loads the player there, so the level would open without one. Move the spawn back to the map.`,
    )
  }

  const floor = floorsUnderOf(exported, spawnFloorProbeOf(map)).length === 0

  if (floor) {
    const nearest = nearestFaceOf(exported, feet)
    // the tile of a hole takes the placeholder of the generator (the jorge), so the author sees in the game where the
    // floor under the spawn was missing, and the room of the nearest face, so the game draws it at all (a face of no
    // room is not drawn). A level without the placeholder takes the texture around the spawn (2026-11-27, the owner)
    const placeholder = map.textureContainerIdOfName(BLANK_LEVEL_TEXTURE)
    const texture = placeholder ?? nearest?.textureContainerId ?? 0
    const tile = floorTileOf(feet, texture, nearest?.room ?? NO_ROOM)

    // the tile stands under the feet of the player, and it is cut the way the faces of the level are: a spawn near the
    // edge of the map gets half a tile, the part of the square the game has a cell for
    const tileClip = clippedToMapOf([tile])

    exported.push(...tileClip.polygons)
    minimapPolygons.push(...tileClip.polygons)
  }

  return {
    polygons: cellOrderedPolygonsOf(exported),
    minimapPolygons,
    clipped: visibleClip.clipped + guardClip.clipped,
    dropped: visibleClip.dropped + guardClip.dropped,
    floor,
  }
}

/**
 * What the export writes: the faces and the scene after the split of the texture batches.
 */
export type PreparedExport = {
  /**
   * The scene of the file: its containers, and the copies of the textures the split made.
   */
  readonly fts: ArxFTS
  /**
   * The faces of the archive, in the order the FTS writes them, with the container the split gave them.
   */
  readonly polygons: readonly ArxPolygon[]
  /**
   * The polygons of the level the generated minimap is drawn from, without the guard quads and the spawn tile.
   */
  readonly minimapPolygons: readonly ArxPolygon[]
  /**
   * The copies of the textures the split made: a file for the archive, and the name the FTS carries for it.
   */
  readonly copies: readonly TextureCopy[]
  /**
   * How many faces the square of the map cut a part of.
   */
  readonly clipped: number
  /**
   * How many faces stood outside the map whole, and are left out.
   */
  readonly dropped: number
  /**
   * Whether the export put a tile under the spawn, because the level had no floor there.
   */
  readonly floor: boolean
}

/**
 * The description of a level with the entities of its hidden groups left out.
 *
 * @remarks
 * The description keeps the order of the rest: the lights and the entities of a hidden group are out of the level the
 * archive writes, and their models and marks are out of the game's view (2026-12-17, the owner).
 *
 * @param map The level to write.
 *
 * @returns The description with the hidden entities filtered out.
 */
function exportedDlfOf(map: ArxMap): ArxDLF {
  if (
    map.entities.every((entity) => {
      return !map.isHiddenEntity(entity)
    })
  ) {
    return map.dlf
  }

  return {
    ...map.dlf,
    interactiveObjects: map.dlf.interactiveObjects.filter((entity) => {
      return !map.isHiddenEntity(entity)
    }),
  }
}

/**
 * Prepares the faces and the scene of a level for the files of the archive.
 *
 * @remarks
 * The steps of {@link exportLevelFiles} before the files are saved: the faces the level writes (the guards that center
 * the map, the cut at the square of the map, the tile under the spawn) and the split of the texture batches a big level
 * needs (TODO 104). The polygons keep the order of the cells, and only the faces over the limit of a batch take a
 * container of a copy.
 *
 * @param map The level to write.
 * @param options The options of the export: whether the archive centers the map.
 *
 * @returns The scene, the faces and what the map cut of them.
 *
 * @throws When the spawn of the level stands outside the map: the game would open the level without a player.
 */
export function prepareExportOf(map: ArxMap, options: ExportOptions = {}): PreparedExport {
  const exported = exportedPolygonsOf(map, options)
  const split = splitTextureBatchesOf(exported.polygons, map.fts.textureContainers)
  const polygons = exported.polygons.map((polygon, index) => {
    const containerId = split.containerIds[index] ?? polygon.textureContainerId

    if (containerId === polygon.textureContainerId) {
      return polygon
    }

    return { ...polygon, textureContainerId: containerId }
  })
  // a texture no source of the editor has is the placeholder of the generator: the game draws it instead of the hole of
  // an untextured face, and the report of the export says which names it stands for (2026-12-09, the owner)
  const containers = [...split.containers].map((container) => {
    if (options.placeholderNames?.has(container.filename) !== true) {
      return container
    }

    return { ...container, filename: PLACEHOLDER_TEXTURE }
  })

  return {
    fts: { ...map.fts, textureContainers: containers },
    polygons,
    minimapPolygons: exported.minimapPolygons,
    copies: split.copies,
    clipped: exported.clipped,
    dropped: exported.dropped,
    floor: exported.floor,
  }
}

/**
 * Builds the scene of the export, with the generated anchors when the anchor mode asks for them.
 *
 * @param prepared The faces and the scene of the export.
 * @param source The faces the FTS writes.
 * @param anchorGraph The generated graph, or `undefined` to keep the anchors of the loaded level.
 *
 * @returns The scene of the file.
 */
function exportedFtsOf(
  prepared: PreparedExport,
  source: readonly ArxPolygon[],
  anchorGraph: GeneratedAnchorGraph | undefined,
): ArxFTS {
  const fts = buildExportFts(prepared.fts, source)

  if (anchorGraph === undefined) {
    return fts
  }

  return applyGeneratedAnchors(fts, anchorGraph)
}

/**
 * Generates the anchor graph of an export when the mode is not original.
 *
 * @param source The faces the FTS writes.
 *
 * @returns The generated graph, or `undefined` when the loaded graph stays.
 */
async function anchorGraphForExport(source: readonly ArxPolygon[]): Promise<GeneratedAnchorGraph | undefined> {
  const mode = anchorMode.value

  if (mode === 'original') {
    return undefined
  }

  return await anchorGraphOf(source, mode)
}

export function exportLevelFiles(map: ArxMap, options: ExportOptions = {}): LevelFiles {
  // the portals of a flat level come from its rooms: the file is written with the portals of the rooms it has now, even
  // if the watch of the editor has not run since the last step of the rooms
  syncGeneratedPortals(map)
  // the faces a group hides are not in the level that is written: they are out of the mesh, and the export leaves them
  // out. The polygons go in the order the FTS file writes them: the loader gives the palette its indices in that order
  const prepared = prepareExportOf(map, options)
  const source = prepared.polygons
  const mode = anchorMode.value
  let anchorGraph: GeneratedAnchorGraph | undefined

  if (mode !== 'original') {
    anchorGraph = anchorGraphOfNow(source, mode)
  }

  const scene = FTS.save(exportedFtsOf(prepared, source, anchorGraph))
  const colors = freshPaletteOf(map, source, options)
  const visibleLlf = litLlfOf(map)
  const lighting = LLF.save(buildExportLlf({ ...visibleLlf, colors }, source, options))
  const description = DLF.save(buildExportDlf(exportedDlfOf(map), source.length, options.levelIndex))

  return {
    dlf: packLevelFile(description, getHeaderSize(description, 'dlf').total),
    fts: packLevelFile(scene, getHeaderSize(scene, 'fts').total),
    llf: packWholeFile(lighting),
  }
}

/**
 * The path of a level file inside the archive.
 *
 * @remarks
 * The game keeps the scene under `GAME/GRAPH/LEVELS` and the description and the lighting under `GRAPH/LEVELS`
 * (`GAME/GRAPH/Levels/Level8/fast.fts` beside `GRAPH/levels/level8/level8.dlf` in an unpacked installation), and a mod
 * is a folder of the same shape that the game reads over its own files. The paths here are the lower case ones of the
 * data directory the editor reads, so an archive opens as a level in the editor without a rename.
 *
 * @param level The number of the level.
 * @param kind Which file of the level.
 *
 * @returns The path of the file inside the archive, relative the way a zip path is.
 */
export function levelFilePath(level: number, kind: 'dlf' | 'fts' | 'llf'): string {
  if (kind === 'fts') {
    return `game/graph/levels/level${level}/fast.fts`
  }

  return `graph/levels/level${level}/level${level}.${kind}`
}

/**
 * Writes the level the map was built from under the folder of the editor.
 *
 * @remarks
 * The paths are the ones of the installed game, the same the result goes under, without the leading slash of the writer
 * of the level paths: the reader of the archive matches the files by their names, and a source that sits beside a result
 * of the same name is told apart by the folder it is in.
 *
 * @param map The map to write the source of.
 * @param archive The archive to write into.
 *
 * @returns The paths it wrote, for the list of the files of the archive.
 */
function writeSource(map: ArxMap, archive: JSZip): string[] {
  const level = map.dlf.header.levelIdx
  const written: string[] = []

  for (const kind of ['fts', 'dlf', 'llf'] as const) {
    const path = `${SOURCE_FOLDER}${levelFilePath(level, kind)}`

    archive.file(path, map.source[kind])
    written.push(path)
  }

  return written
}

/**
 * The mode of the `.rooms` source of an archive, when it carries one.
 *
 * @param options The minimap request and the export options.
 * @param source The source of the archive, empty when the level has none.
 *
 * @returns The mode of the source, or `undefined` when the archive carries none.
 */
function roomsSourceModeOf(options: ExportOptions, source: string): ExportOptions['roomsSourceMode'] {
  if (source === '') {
    return undefined
  }

  return options.roomsSourceMode
}

/**
 * Tells whether the archive opens the level of the files of the source, and not its result.
 *
 * @remarks
 * The steps of the history are indices of the level of the files, so a history opens it. An additive `.rooms` source
 * adds to that level too, so it goes with the source even when the archive carries no steps.
 *
 * @param steps The number of the steps the archive carries.
 * @param source The source of the archive, empty when the level has none.
 * @param mode The mode of the source, when it has one.
 *
 * @returns True when the archive carries the level of the files beside the result.
 */
function usesSourceFilesOf(steps: number, source: string, mode: ExportOptions['roomsSourceMode']): boolean {
  if (steps > 0) {
    return true
  }

  return source !== '' && mode === 'additive'
}

/**
 * Writes the `.rooms` source into the archive, when the level has one.
 *
 * @param archive The archive to write into.
 * @param source The source of the level.
 * @param written The list of the paths the archive holds, which the manifest lists.
 */
function writeRoomsSourceOf(archive: JSZip, source: string, written: string[]): void {
  if (source === '') {
    return
  }

  archive.file(ROOMS_SOURCE_PATH, source)
  written.push(ROOMS_SOURCE_PATH)
}

/**
 * Writes the textures of the archive beside the level files.
 *
 * @param archive The zip the level is written into.
 * @param textures The textures the archive carries, when the level has ones the game does not.
 * @param written The list of the paths the archive holds, which the manifest lists.
 */
function writeTexturesOf(archive: JSZip, textures: readonly ExportTexture[] | undefined, written: string[]): void {
  for (const texture of textures ?? []) {
    archive.file(texture.path, texture.bytes)
    written.push(texture.path)
  }
}

/**
 * Writes the assets of the level into the archive.
 *
 * @remarks
 * The assets of a level are its copied models and scripts and the textures of those models (TODO 463). A file the archive
 * already has (a texture the dialog wrote, or a file of the level) is left as it is. The path is the one the data
 * directory keeps the file at, and the manifest names it.
 *
 * @param archive The archive to write into.
 * @param assets The assets of the level, by their lower case path.
 * @param written The list of the paths the archive holds, which the manifest lists.
 */
function writeAssetsOf(archive: JSZip, assets: ReadonlyMap<string, ArrayBuffer>, written: string[]): void {
  const known = new Set(
    written.map((path) => {
      return path.toLowerCase()
    }),
  )

  for (const [path, bytes] of assets) {
    const lower = path.toLowerCase()

    if (known.has(lower)) {
      continue
    }

    archive.file(path, bytes)
    written.push(path)
    known.add(lower)
  }
}

/**
 * The minimap the export resolved to bytes.
 */
type ResolvedMinimap = {
  /**
   * The bytes of the bitmap.
   */
  readonly bytes: ArrayBuffer
  /**
   * Whether the bitmap was generated from the mesh.
   */
  readonly generated: boolean
}

/**
 * Resolves the minimap of the export to bytes.
 *
 * @remarks
 * A generated map is drawn from the visible faces of the exported mesh, with the bounds of the whole exported mesh:
 * the guard quads that center the player arrow move the bounds, but are not drawn themselves, and the faces with a
 * hidden texture (the fall catcher under the level) stay out of the drawing while their bounds still place the map.
 * When the minimap is switched off, the black bitmap takes the size of the generated map.
 *
 * @param prepared The faces of the export.
 * @param options The minimap request and the export options.
 * @param map The level, whose texture containers name the faces.
 *
 * @returns The bitmap and whether it was generated, or `undefined` when the export carries no minimap.
 */
function minimapOfExport(prepared: PreparedExport, options: ExportOptions, map: ArxMap): ResolvedMinimap | undefined {
  const { minimap } = options

  if (minimap === undefined) {
    return undefined
  }

  if (!('generated' in minimap)) {
    return { bytes: minimap.bytes, generated: false }
  }

  const drawPolygons = minimapDrawPolygonsOf(prepared.minimapPolygons, (textureContainerId) => {
    return map.textureNameOf(textureContainerId)
  })
  const generated = cachedGeneratedMinimapOf(drawPolygons, {
    bounds: boundsOfPolygonsOf(prepared.polygons),
  })

  if (generated === undefined) {
    return undefined
  }

  let { bytes } = generated

  if (minimap.blank === true) {
    bytes = blankMinimapOf(generated.bytes)
  }

  return { bytes, generated: true }
}

/**
 * Reads the size and the origin of the resolved minimap.
 *
 * @param minimap The resolved minimap, when the export carries one.
 *
 * @returns The size of the bitmap and whether it was generated, or `undefined` when there is no bitmap.
 */
function minimapInfoOf(minimap: ResolvedMinimap | undefined):
  | {
      readonly width: number
      readonly height: number
      readonly generated: boolean
    }
  | undefined {
  if (minimap === undefined) {
    return undefined
  }

  const size = bmpSizeOf(minimap.bytes)

  if (size === undefined) {
    return undefined
  }

  return { width: size.width, height: size.height, generated: minimap.generated }
}

/**
 * Writes the minimap of the archive.
 *
 * @remarks
 * The game reads the map of the real level, so the archive writes it there.
 *
 * @param archive The zip the level is written into.
 * @param minimap The minimap bytes, when the export carries one.
 * @param levelIndex The index of the exported level.
 * @param written The list of the paths the archive holds, which the manifest lists.
 */
function writeMinimapOf(
  archive: JSZip,
  minimap: ResolvedMinimap | undefined,
  levelIndex: number,
  written: string[],
): void {
  if (minimap === undefined) {
    return
  }

  const path = minimapExportPathOf(levelIndex)

  archive.file(path, minimap.bytes)
  written.push(path)
}

/**
 * Writes a corrected `mini_offsets.ini` into the archive.
 *
 * @param archive The zip the level is written into.
 * @param offsets The bytes of the full offsets file, when the export carries one.
 * @param written The list of the paths the archive holds, which the manifest lists.
 */
function writeMinimapOffsetsOf(archive: JSZip, offsets: ArrayBuffer | undefined, written: string[]): void {
  if (offsets === undefined) {
    return
  }

  archive.file(MINIMAP_OFFSETS_PATH, offsets)
  written.push(MINIMAP_OFFSETS_PATH)
}

/**
 * Writes the edited scripts of the level into the archive.
 *
 * @remarks
 * An edited script shadows the script of the same path in the assets and the files of the level. A script the level has
 * no file for is created at its path. The bytes are ISO 8859-15 with the line ends of the game.
 *
 * @param archive The archive to write into.
 * @param scriptEdits The texts of the edited scripts, by their path in the data directory.
 * @param written The list of the paths the archive holds, which the manifest lists.
 */
function writeScriptEditsOf(
  archive: JSZip,
  scriptEdits: ReadonlyMap<string, string> | undefined,
  written: string[],
): void {
  if (scriptEdits === undefined) {
    return
  }

  const known = new Map(
    written.map((path) => {
      return [path.toLowerCase(), path]
    }),
  )

  for (const [path, text] of scriptEdits) {
    const lower = path.toLowerCase()
    const existing = known.get(lower)
    const archivePath = existing ?? path

    archive.file(archivePath, encodedScriptBytesOf(text))

    if (existing === undefined) {
      written.push(path)
      known.set(lower, path)
    }
  }
}

/**
 * Reads the files of the copies the split of the texture batches made.
 *
 * @remarks
 * A copy is a file of the archive of its own: the bytes are the ones of the texture the level has, and the name is the
 * stem of the copy with the extension of the file the bytes came from. The game looks a texture up by its stem and tries
 * the image extensions (`TextureContainer::LoadFile`), so the name of the FTS (`[stone]_wall1~2.bmp`) and the file of
 * the archive (`[stone]_wall1~2.jpg`) may differ in the extension, and the file is the one that decides how the bytes
 * are read.
 *
 * @param copies The copies the split made.
 * @param read The reader of the bytes, when the page has one.
 *
 * @returns The files of the archive, and the names of the copies no source of the editor had.
 */
async function textureCopiesOf(
  copies: readonly TextureCopy[],
  read: TextureCopyReader | undefined,
): Promise<{ readonly textures: readonly ExportTexture[]; readonly uncopied: readonly string[] }> {
  const textures: ExportTexture[] = []
  const uncopied: string[] = []

  for (const copy of copies) {
    let file: { readonly bytes: ArrayBuffer; readonly extension: string } | undefined

    if (read !== undefined) {
      file = await read(copy.from)
    }

    if (file === undefined) {
      uncopied.push(copy.name)

      continue
    }

    textures.push({ path: `${TEXTURE_FOLDER}/${textureStemOf(copy.name)}${file.extension}`, bytes: file.bytes })
  }

  return { textures, uncopied }
}

/**
 * Zips the three files of a level, the way the game reads them.
 *
 * @remarks
 * It is the same three files as {@link exportLevelFiles}, one at a time and with a pause between them, so the page can
 * paint the percentage the caller is told about ({@link EXPORT_PROGRESS}). The work itself is the one of the plain
 * files: this is the **user's** way out, and the file builder is the one the tests measure.
 *
 * @param map The map to write.
 * @param onProgress Called with the percentage of the export, at each step.
 * @param options The values of the export dialog: the index of the level and the seed of the manifest.
 *
 * @returns The bytes of the archive and the name the browser saves it under.
 *
 * @throws When the level has no polygon left (`buildExportFts` throws), or when the source archive can not be opened.
 */
export async function exportLevelZip(
  map: ArxMap,
  onProgress?: ExportProgressHandler,
  options: ExportOptions = {},
): Promise<{
  readonly name: string
  readonly data: ArrayBuffer
  readonly textures: number
  /**
   * How many copies of textures the split of the batches of the level made (TODO 104).
   */
  readonly copies: number
  /**
   * The names of the copies the archive does not carry, because no source of the editor had their bytes.
   */
  readonly uncopied: readonly string[]
  /**
   * How many faces the square of the map cut a part of.
   */
  readonly clipped: number
  /**
   * How many faces stood outside the map whole, and are left out.
   */
  readonly dropped: number
  /**
   * Whether the export put a tile under the spawn, because the level had no floor there.
   */
  readonly floor: boolean
  /**
   * The size and the origin of the minimap the export wrote, when it wrote one.
   */
  readonly minimap?: {
    readonly width: number
    readonly height: number
    readonly generated: boolean
  }
  /**
   * What the export kept of the source archive, when the level was opened from one.
   */
  readonly sourceArchive?: SourceArchiveInfo
}> {
  // the portals of a flat level come from its rooms: the file is written with the portals of the rooms it has now
  syncGeneratedPortals(map)
  // the faces a group hides are not in the level that is written: they are out of the mesh, and the export leaves them
  // out. The polygons go in the order the FTS file writes them: the loader gives the palette its indices in that order
  const prepared = prepareExportOf(map, options)
  const source = prepared.polygons
  const minimap = minimapOfExport(prepared, options, map)

  onProgress?.(EXPORT_PROGRESS.start)
  await nextPaint()

  // the anchor graph is generated before the scene, in a worker, when the mode is not the loaded graph
  const anchorGraph = await anchorGraphForExport(source)

  // the scene: the file itself, then the compressed body (the long step)
  const scene = FTS.save(exportedFtsOf(prepared, source, anchorGraph))

  onProgress?.(EXPORT_PROGRESS.sceneBuilt)
  await nextPaint()

  const fts = packLevelFile(scene, getHeaderSize(scene, 'fts').total)

  onProgress?.(EXPORT_PROGRESS.scenePacked)
  await nextPaint()

  // the lighting: the palette is baked again from the scene the files hold, then the whole file compressed
  const colors = await freshPaletteInChunksOf(map, source, options)
  const visibleLlf = litLlfOf(map)
  const llf = packWholeFile(LLF.save(buildExportLlf({ ...visibleLlf, colors }, source, options)))

  onProgress?.(EXPORT_PROGRESS.lightingPacked)
  await nextPaint()

  // the index of the level: the one the user gave in the dialog, or the one it was opened with
  const levelIndex = options.levelIndex ?? map.dlf.header.levelIdx

  // the description: the entities of the level, the count of the polygons it names and the index it takes
  const description = DLF.save(buildExportDlf(exportedDlfOf(map), source.length, levelIndex))
  const dlf = packLevelFile(description, getHeaderSize(description, 'dlf').total)

  onProgress?.(EXPORT_PROGRESS.descriptionPacked)
  await nextPaint()

  const archive = new JSZip()

  // the files the archive holds, in the order they are written: the manifest lists all of them, so a file that joins the
  // archive later is in the list without a change here
  const written = [levelFilePath(levelIndex, 'fts'), levelFilePath(levelIndex, 'dlf'), levelFilePath(levelIndex, 'llf')]

  archive.file(written[0], fts)
  archive.file(written[1], dlf)
  archive.file(written[2], llf)

  // the textures go beside the level files, under the folder of the game, so a level of a mod is complete on its own.
  // The copies the split made of a texture of the level go with them: the game knows the level's file, not the copy
  const copies = await textureCopiesOf(prepared.copies, options.readTextureFile)

  writeTexturesOf(archive, options.textures, written)
  writeTexturesOf(archive, copies.textures, written)
  writeMinimapOf(archive, minimap, levelIndex, written)
  writeMinimapOffsetsOf(archive, options.minimapOffsets, written)
  writeAssetsOf(archive, map.assets, written)
  writeScriptEditsOf(archive, options.scriptEdits, written)

  // the state of the editor: the pose of the camera, which is not the spawn of the level, and the steps of the level when
  // it has some. A level with steps is also a save of itself: the steps are indices of the level they were made on, so
  // that level goes beside the result. An additive `.rooms` source is the same case: it adds to the level of its files,
  // so that level goes beside the result too, even when the archive carries no steps
  const steps = options.history?.records ?? []
  const roomsSource = options.roomsSource ?? ''
  let stepsOfTheArchive: { fingerprint: string; records: typeof steps; position: number } | undefined

  if (steps.length > 0) {
    stepsOfTheArchive = { fingerprint: map.fingerprint, records: steps, position: options.history?.position ?? 0 }
  }

  const roomsSourceMode = roomsSourceModeOf(options, roomsSource)
  const settings = { camera: options.camera, history: stepsOfTheArchive, roomsSourceMode }

  // the settings carry the steps of the level when the archive has them, and a big import is hundreds of megabytes of
  // JSON: the archive writes it without the indentation, the editor is the only reader of it (2026-11-28, the owner)
  archive.file(SETTINGS_PATH, JSON.stringify(editorSettingsJsonOf(settings)))
  written.push(SETTINGS_PATH)

  // the metadata of the editor, in files of their own: a reader finds the names and the groups without the manifest, and
  // the manifest keeps the room names too for the readers of an older build
  const roomNames = renumberedRoomNamesOf(namesOfExport(options), map.polygons)

  archive.file(EDITOR_ROOMS_PATH, JSON.stringify(editorRoomsJsonOf(roomNames), undefined, 2))
  written.push(EDITOR_ROOMS_PATH)
  archive.file(EDITOR_GROUPS_PATH, JSON.stringify(editorGroupsJsonOf(options.groups), undefined, 2))
  written.push(EDITOR_GROUPS_PATH)

  writeRoomsSourceOf(archive, roomsSource, written)

  if (usesSourceFilesOf(steps.length, roomsSource, roomsSourceMode)) {
    written.push(...writeSource(map, archive))
  }

  // the rest of the archive the level came from: the assets of the mod go back unchanged, except what the export wrote
  // itself and the state of the editor (TODO 510)
  const sourceArchive = await writeSourceArchiveOf(archive, options.sourceArchive, {
    written,
    minimapWritten: options.minimap !== undefined,
    sourceLevelPaths: options.sourceLevelPaths,
  })

  const manifest = buildExportManifest({
    seed: options.seed,
    files: written,
    metadata: options.manifest,
    author: options.author,
    project: options.project,
    roomNames,
    editor: editorBuildOf(),
    exportedAt: options.exportedAt ?? new Date().toISOString(),
  })

  archive.file(MANIFEST_NAME, JSON.stringify(manifest, undefined, 2))

  const data = await archive.generateAsync({ type: 'arraybuffer' })

  onProgress?.(EXPORT_PROGRESS.zipped)

  return {
    name: exportZipNameOf(new Date(options.exportedAt ?? Date.now())),
    data,
    textures: (options.textures?.length ?? 0) + copies.textures.length,
    copies: copies.textures.length,
    uncopied: copies.uncopied,
    clipped: prepared.clipped,
    dropped: prepared.dropped,
    floor: prepared.floor,
    minimap: minimapInfoOf(minimap),
    sourceArchive,
  }
}
