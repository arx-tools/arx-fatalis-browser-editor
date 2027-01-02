import { shallowRef } from 'vue'
import type { ArxLight, ArxPolygon, ArxTextureContainer } from 'arx-convert/types'
import type { ArxMap } from '../../../generator/ArxMap.ts'
import { buildRoomsLevel, type RoomsLevel, type RoomsLineElement } from '../../../generator/roomsDsl/build.ts'
import type { SlicePlane } from '../../../generator/roomsDsl/slice.ts'
import { mergeLightsOf } from '../../../generator/roomsDsl/lights.ts'
import { parseRooms } from '../../../generator/roomsDsl/parse.ts'
import { documentSignatureOf } from '../../../generator/roomsDsl/signature.ts'
import type { RoomsDiagnostic, RoomsDocument } from '../../../generator/roomsDsl/types.ts'
import { history } from '../history/history.ts'
import { bumpLevelRevision, levelRevision } from '../level/edit/editing.ts'
import { bakeLighting } from '../level/edit/lighting.ts'
import { bumpLightingCacheVersion } from '../level/edit/lightingCache.ts'
import { cloneLightOf, touchLights } from '../level/edit/lightEditing.ts'
import { repaintLevelTextures, repaintLevelView } from '../level/edit/levelTextures.ts'
import { writeBakedColors } from '../level/edit/levelTextures/bakedColors.ts'
import { selectRoom } from '../rooms/roomStore.ts'
import { selectionStore } from '../selection/selectionStore.ts'
import { t as tr } from '../i18n/i18n.ts'

/**
 * The side of a square the faces of a source are cut into, in the units of the game.
 *
 * @remarks
 * The format cuts a face into squares of a hundred units by default (the old generator's plane; 2026-12-07, the owner),
 * and a source that wants the finer grid passes a `pragma tile-size 50`. The squares only cut the geometry, the texture
 * of a tiled face keeps the format's hundred units of repeat (`continuous`), whatever the tile size is. The blank level
 * of the editor keeps its hundred units and its `per-square` uvs: that plane is the editor's own, not a source.
 */
const TILE_SIZE = 100

/**
 * How a rebuild reads the level it builds on.
 */
export type RoomsRebuildOptions = {
  /**
   * Whether the source **adds** its geometry to the level of its files, instead of replacing the level's geometry.
   *
   * @remarks
   * A level of the game or of a zip has no source of its own: its faces come from the files, and the `.rooms` editor is
   * a place to extend them (2026-12-13, the owner). The base of such a build is the level without the faces the build
   * before made, so the face edits of the author stay, and the rooms of the source go into the rooms after the base's.
   * A blank level has its own source, and the source is the whole level: the default replaces the geometry.
   */
  readonly additive?: boolean
}

/**
 * The problems of the last `.rooms` source the editor read.
 *
 * @remarks
 * The live rebuild builds the valid parts of a source with problems (2026-12-07, the owner: the good parts of the file
 * are still on the screen), so the problems are not a failed build any more. The export reads this store, and says that
 * the level it writes is the valid part of a source with mistakes.
 */
export const roomsSourceDiagnostics = shallowRef<readonly RoomsDiagnostic[]>([])

/**
 * How a rebuild of the level went.
 */
export type RoomsRebuild =
  | {
      readonly ok: true
      /**
       * Whether the source reads the same as the one the level was built from, so the level was not touched.
       *
       * @remarks
       * The editor writes the text of the source on every keystroke, and a press of Enter at the end of a line, a
       * comment or a piece of whitespace is a text the level does not follow: the rebuild of a large level costs a
       * second, and the geometry, the selection, the rooms and the history do not change for it (2026-12-08, the
       * owner). The counts of the answer are the ones of the level of the moment, and only the problems of the source
       * are read again.
       */
      readonly unchanged: boolean
      readonly faceCount: number
      /**
       * The line of every room of the level, by the number of the room (the index of the room, from one).
       *
       * @remarks
       * The rooms of the level carry the numbers of the build (one for every `room add`, from one), so the index of
       * this list and the room of a polygon say which line of the source built the face: the editor jumps there when a
       * face or a room is picked (2026-12-06, the owner). A level that takes a source on it has its own rooms first, and
       * they have no line of the source: the list starts with the empty places of those rooms.
       */
      readonly roomLines: ReadonlyArray<number | undefined>
      /**
       * The number of the level's lights before the ones of the source.
       *
       * @remarks
       * The lights of a source stand after the lights of the level it is added to, and the `light` of the level elements
       * is the index in the lights of the source: the editor adds this number to it when it marks a line of a light.
       */
      readonly lightOffset: number
      /**
       * The level element of every line of the source that made one: the box of a `room add`, the box of a `room
       * remove` and the light of a `with light` (TODO 426, the mark of the lines of the caret).
       */
      readonly elements: readonly RoomsLineElement[]
      /**
       * The problems of the source the level was built from: empty for a clean source, and the mistakes the valid parts
       * were built around otherwise (2026-12-07, the owner).
       */
      readonly diagnostics: readonly RoomsDiagnostic[]
      /**
       * Whether the level is the valid part of a source with problems.
       */
      readonly partial: boolean
    }
  | {
      readonly ok: false
      readonly message: string
      readonly diagnostics: readonly RoomsDiagnostic[]
    }

/**
 * Tells whether the containers of a level name other textures than the ones of the level before it.
 *
 * @remarks
 * A paint keeps a material for every texture name; a name the level did not have before needs the textures of the level
 * read again (the file of the name is in the zip, or in the data dir). The geometry of a rebuild changes the faces but
 * not the files, so a source of the same textures is a cheaper rebuild: only its runs are painted again.
 *
 * @param before The containers of the level before the rebuild.
 * @param after The containers of the source.
 *
 * @returns True when a name is new or gone.
 */
function texturesChangedOf(
  before: ReadonlyArray<{ readonly filename: string }>,
  after: ReadonlyArray<{ readonly filename: string }>,
): boolean {
  const names = new Set(
    before.map((container) => {
      return container.filename
    }),
  )

  if (names.size !== after.length) {
    return true
  }

  return after.some((container) => {
    return !names.has(container.filename)
  })
}

/**
 * Reads the message of a thrown value.
 *
 * @param error The thrown value.
 *
 * @returns The message of an `Error`, or a sentence for a value that has none.
 */
function messageOf(error: unknown): string {
  if (error instanceof Error) {
    return error.message
  }

  return tr('ui.modules.roomsDsl.liveRooms.theSourceOfTheLevelCouldNotBeBuilt')
}

/**
 * What the last build made of a source, for the level it was built on.
 */
type RoomsBuild = {
  readonly map: ArxMap
  /**
   * The signature of the source of the build: a source with the same signature builds the same level.
   */
  readonly signature: string
  readonly roomLines: ReadonlyArray<number | undefined>
  readonly elements: readonly RoomsLineElement[]
  /**
   * The pieces of every plane of the surface, by the key of the plane: a build after an edit gives them back, and the
   * planes the edit does not reach keep their pieces instead of computing them again (TODO 436).
   */
  readonly planes: ReadonlyMap<string, SlicePlane>
  /**
   * The revision of the level the build left: a step of the editor that moved the faces of the level after it makes the
   * groups stale, because the polygons of the map are the ones the groups keep (2026-12-08).
   */
  readonly revision: number
  /**
   * The polygons the source made, in the order of the source: the build after them takes them out of the base.
   */
  readonly sourcePolygons: readonly ArxPolygon[]
  /**
   * The lights the source made, in the order of its lines: the build after them leaves them out of the base's lights.
   */
  readonly sourceLights: readonly ArxLight[]
  /**
   * The lights the source itself made, before the merge with the lights of the level: a build after this one reads
   * the changes of the source from these (TODO 476).
   */
  readonly sourceOnlyLights: readonly ArxLight[]
  /**
   * How many portals the source made: the build after them leaves the portals before the level's own.
   */
  readonly sourcePortalCount: number
  /**
   * The number of the level's lights before the ones of the source, for the level elements of the lines.
   */
  readonly lightOffset: number
}

/**
 * The last build of a source, while its level is the one the editor shows.
 */
let lastBuild: RoomsBuild | undefined

/**
 * The number of the first room of a source that adds to a level: the room after the rooms of the base.
 *
 * @param polygons The polygons of the base.
 *
 * @returns The number the first room of the source takes.
 */
function firstRoomOf(polygons: readonly ArxPolygon[]): number {
  let highest = 0

  for (const polygon of polygons) {
    highest = Math.max(highest, polygon.room)
  }

  return highest + 1
}

/**
 * The containers of a level that takes a source on it: its own containers, and the ones the source brings.
 *
 * @remarks
 * A face carries the id of its texture container, and the ids of the level are the ones of its files: a container of the
 * source whose name the level already has takes the id of the level's one, and a new name is appended after the last id.
 * The map the function fills is the one the caller gives it back to the polygons of the source.
 *
 * @param containers The containers of the source.
 * @param base The containers of the level.
 * @param remap The map of the id of a source container to the id it takes in the level.
 *
 * @returns The containers of the level.
 */
function mergedContainersOf(
  containers: readonly ArxTextureContainer[],
  base: readonly ArxTextureContainer[],
  remap: Map<number, number>,
): ArxTextureContainer[] {
  const merged = [...base]
  const byName = new Map<string, number>()

  for (const container of base) {
    byName.set(container.filename.toLowerCase(), container.id)
  }

  let next = 0

  for (const container of merged) {
    next = Math.max(next, container.id + 1)
  }

  for (const container of containers) {
    const known = byName.get(container.filename.toLowerCase())

    if (known !== undefined) {
      remap.set(container.id, known)

      continue
    }

    const id = next
    next = next + 1
    merged.push({ ...container, id })
    byName.set(container.filename.toLowerCase(), id)
    remap.set(container.id, id)
  }

  return merged
}

/**
 * The polygons of a source, with the ids of the containers of the level they are added to.
 *
 * @param polygons The polygons of the source.
 * @param remap The map of the id of a source container to the id it takes in the level.
 *
 * @returns The polygons, with the id of the level's container on each face.
 */
function remappedPolygonsOf(polygons: readonly ArxPolygon[], remap: ReadonlyMap<number, number>): ArxPolygon[] {
  return polygons.map((polygon) => {
    const id = remap.get(polygon.textureContainerId)

    if (id === undefined || id === polygon.textureContainerId) {
      return polygon
    }

    return { ...polygon, textureContainerId: id }
  })
}

/**
 * The line of every room of the level, when the source adds to a level: the rooms of the level have no line of it.
 *
 * @param roomLines The line of every room of the source, in the order of its rooms.
 * @param firstRoom The number of the first room of the source.
 *
 * @returns The line of every room of the level, by the number of the room (the index of the list, from one).
 */
function roomLinesInRoomsOf(roomLines: readonly number[], firstRoom: number): Array<number | undefined> {
  const lines: Array<number | undefined> = []

  for (let room = 1; room < firstRoom; room++) {
    lines.push(undefined)
  }

  lines.push(...roomLines)

  return lines
}

/**
 * The lights of a level without the ones a source made.
 *
 * @param lights The lights of the level.
 * @param sourceLights The lights the build before made of its source.
 *
 * @returns The lights of the level that the source did not make.
 */
function lightsWithoutOf(lights: readonly ArxLight[], sourceLights: readonly ArxLight[]): ArxLight[] {
  const source = new Set(sourceLights)

  return lights.filter((light) => {
    return !source.has(light)
  })
}

/**
 * The answer of a rebuild that found the same source, so it did not touch the level.
 *
 * @param map The level on the screen.
 * @param build The build of the previous source.
 * @param diagnostics The diagnostics of the source.
 *
 * @returns The answer of the rebuild.
 */
function unchangedRebuildOf(map: ArxMap, build: RoomsBuild, diagnostics: readonly RoomsDiagnostic[]): RoomsRebuild {
  return {
    ok: true,
    unchanged: true,
    faceCount: map.polygons.length,
    roomLines: build.roomLines,
    lightOffset: build.lightOffset,
    elements: build.elements,
    diagnostics,
    partial: diagnostics.some((diagnostic) => {
      return diagnostic.severity === 'error'
    }),
  }
}

/**
 * How the lights of the level are replaced by the lights of the build.
 */
type LightReplaceOptions = {
  /**
   * Whether the source adds to the level of its files.
   */
  readonly additive: boolean
  /**
   * The lights of the level that stay before the lights of the source.
   */
  readonly baseLights: readonly ArxLight[]
}

/**
 * Puts the lights of the build into the level.
 *
 * @param map The level to change.
 * @param level The build of the source.
 * @param sourceLights The lights of the build.
 * @param options Whether the build adds to the level, and the lights that stay.
 */
function replaceLightsOf(
  map: ArxMap,
  level: RoomsLevel,
  sourceLights: readonly ArxLight[],
  options: LightReplaceOptions,
): void {
  if (options.additive) {
    map.replaceLights([...options.baseLights, ...sourceLights])
    map.arxTextureNames = new Set([...map.arxTextureNames, ...level.arxTextures])

    return
  }

  map.replaceLights(sourceLights)
  map.arxTextureNames = new Set(level.arxTextures)
}

/**
 * Puts the portals of the build into the level.
 *
 * @param map The level to change.
 * @param portals The portals of the build.
 * @param additive Whether the source adds to the level of its files.
 * @param sourcePortalsBefore How many portals the build before made.
 */
function replacePortalsOf(
  map: ArxMap,
  portals: RoomsLevel['portals'],
  additive: boolean,
  sourcePortalsBefore: number,
): void {
  if (additive) {
    const basePortals = map.portals.slice(0, Math.max(0, map.portals.length - sourcePortalsBefore))

    map.setPortals([...basePortals, ...portals])

    return
  }

  map.setPortals(portals)
}

/**
 * Reads the line of every room of the source.
 *
 * @param document The document the source built.
 * @param additive Whether the source adds to the level of its files.
 * @param firstRoom The first room of the source.
 *
 * @returns The line of every room, by the number of the room.
 */
function roomLinesOf(document: RoomsDocument, additive: boolean, firstRoom: number): ReadonlyArray<number | undefined> {
  const sourceRoomLines = document.operations
    .filter((operation) => {
      return operation.type === 'room'
    })
    .map((operation) => {
      return operation.line
    })

  if (!additive) {
    return sourceRoomLines
  }

  return roomLinesInRoomsOf(sourceRoomLines, firstRoom)
}

/**
 * The base of a rebuild that adds to the level of its files.
 *
 * @param map The level on the screen.
 * @param previous The build of the source before.
 * @param additive Whether the source adds to the level of its files.
 *
 * @returns The faces that stay, and the first room of the source.
 */
function baseOfAdditive(
  map: ArxMap,
  previous: RoomsBuild | undefined,
  additive: boolean,
): { readonly basePolygons: readonly ArxPolygon[]; readonly firstRoom: number } {
  if (!additive) {
    return { basePolygons: [], firstRoom: 1 }
  }

  // the base of a source that adds to a level: the level without the faces the build before made, so a face the author
  // edited stays (the source's own faces are the ones the build makes again)
  const sourcePolygonsBefore = new Set(previous?.sourcePolygons)
  const basePolygons = map.polygons.filter((polygon) => {
    return !sourcePolygonsBefore.has(polygon)
  })

  return { basePolygons, firstRoom: firstRoomOf(basePolygons) }
}

/**
 * The planes of the previous build, when the level was not edited since.
 *
 * @param lastBuild The build of the source before.
 * @param map The level on the screen.
 * @param revision The revision of the level on the screen.
 *
 * @returns The planes of the previous build, or `undefined` when they can not be reused.
 */
function planesOf(
  lastBuild: RoomsBuild | undefined,
  map: ArxMap,
  revision: number,
): ReadonlyMap<string, SlicePlane> | undefined {
  if (lastBuild?.map === map && lastBuild.revision === revision) {
    return lastBuild.planes
  }

  return undefined
}

/**
 * The lights of the level and of the source before the replacement.
 *
 * @param map The level on the screen.
 * @param level The build of the source.
 * @param previous The build of the source before.
 * @param additive Whether the source adds to the level of its files.
 *
 * @returns The lights that stay, the lights of the source and the offset of the source lights.
 */
function lightsOfRebuild(
  map: ArxMap,
  level: RoomsLevel,
  previous: RoomsBuild | undefined,
  additive: boolean,
): {
  readonly baseLights: readonly ArxLight[]
  readonly sourceLights: readonly ArxLight[]
  readonly lightOffset: number
} {
  const previousSourceLights = previous?.sourceLights ?? []
  const previousSourceOnlyLights = previous?.sourceOnlyLights ?? []
  let baseLights: readonly ArxLight[] = []
  let sourceLights = mergeLightsOf(level.lights, map.llf.lights, previousSourceOnlyLights)
  let lightOffset = 0

  if (additive) {
    baseLights = lightsWithoutOf(map.llf.lights, previousSourceLights)
    sourceLights = mergeLightsOf(level.lights, previousSourceLights, previousSourceOnlyLights)
    lightOffset = baseLights.length
  }

  return { baseLights, sourceLights, lightOffset }
}

/**
 * Rebuilds the geometry of the level from the text of the `.rooms` editor.
 *
 * @remarks
 * The text is the source of the level: every keystroke of the author is a new level, and the rebuild is the way the
 * editor shows it. The build is the lenient entry of the format: the valid parts of a source with problems are the
 * level, and the field says what is wrong.
 *
 * A **blank level** has its own source, and the source is the whole level: its polygons replace the polygons of the
 * level ({@link ArxMap.replacePolygons}), and the selection, the room pick and the steps of the history drop with them.
 *
 * A **level of the files** (the game or a zip) has no source of its own, and its faces are the level: the source
 * **adds** to them (`options.additive`). The base of the build is the level without the faces the build before made (a
 * face the author moved or painted stays), the rooms of the source go into the rooms after the base's, the lights of the
 * level stay before the source's, and the portals and the containers of the level are kept (2026-12-13, the owner: the
 * first keystroke of a level of a zip replaced the whole level).
 *
 * The palette of the level is the light of its corners, and it was baked for the faces and the lights of before: the bake
 * runs again with the profile of the editor, so the level the author typed is lit the way the profile says (2026-12-05).
 *
 * @param map The level to rebuild.
 * @param source The text of the editor.
 * @param additive Whether the source adds to the level of its files instead of replacing it.
 *
 * @returns `ok` with the number of the faces of the new geometry, or `ok` false with the message of the problem.
 */
async function rebuildLevelFromRoomsNow(map: ArxMap, source: string, additive: boolean): Promise<RoomsRebuild> {
  const texturesBefore = [...map.fts.textureContainers]
  const parsed = parseRooms(source)

  // the problems do not stop the build any more: the document is the part of the source that could be read, and the
  // level is that part (2026-12-07, the owner: the good parts of the file are still on the screen)
  roomsSourceDiagnostics.value = parsed.diagnostics

  const signature = documentSignatureOf(parsed.document)

  // a source that reads the same builds the same level: the geometry, the selection, the rooms and the history stay
  // (2026-12-08, the owner: a press of Enter, a comment and the whitespace are not a rebuild)
  if (lastBuild?.map === map && lastBuild.signature === signature) {
    return unchangedRebuildOf(map, lastBuild, parsed.diagnostics)
  }

  let previous: RoomsBuild | undefined

  if (lastBuild?.map === map) {
    previous = lastBuild
  }

  const { basePolygons, firstRoom } = baseOfAdditive(map, previous, additive)

  let level: RoomsLevel

  // the planes of the level of this map: a source with an edit keeps the planes it does not reach (TODO 436). A level the
  // editor changed after the build (a dragged face) is not the source any more, and its faces are not the ones the planes
  // of the build keep
  const planes = planesOf(lastBuild, map, levelRevision.value)

  try {
    level = buildRoomsLevel(parsed.document, {
      origin: map.scenePosition,
      tileSize: TILE_SIZE,
      tiledUvs: 'continuous',
      planes,
      firstRoom,
    })
  } catch (error) {
    return { ok: false, message: messageOf(error), diagnostics: parsed.diagnostics }
  }

  // the faces are new: the selection, the room pick and the steps of the history point at the old ones
  selectionStore.clearFaces()
  selectRoom(undefined)
  // the polygons are new: the level steps of the history point at faces that are gone; the names, the planes and the
  // source of the editor stay (2026-12-07, the owner)
  history.dropLevelSteps()

  // the containers of the level stay, and the textures of the source take the id of the level's container of the same
  // name, or go after them: a face carries the id of its container, so the two sides have to agree
  const remap = new Map<number, number>()
  const { modelPolygons: levelModelPolygons, polygons: levelPolygons, textureContainers: levelContainers } = level
  let containers: readonly ArxTextureContainer[] = levelContainers
  let modelPolygons: readonly ArxPolygon[] = levelModelPolygons
  let sourcePolygons: readonly ArxPolygon[] = levelPolygons
  let polygons: readonly ArxPolygon[] = levelPolygons

  if (additive) {
    containers = mergedContainersOf(level.textureContainers, map.fts.textureContainers, remap)
    modelPolygons = remappedPolygonsOf(level.modelPolygons, remap)
    sourcePolygons = remappedPolygonsOf(level.polygons, remap)
    polygons = [...basePolygons, ...sourcePolygons]
  }

  map.replacePolygons(polygons)

  // the lights of the level stay, and the lights of the text go after them: a light the level already has keeps its
  // values (a color, an intensity or a falloff the author set on it), because the line of the source only makes the
  // light, the level owns it after that (TODO 392). A room edit still moves the light, and the values the author did
  // not touch follow the source (TODO 476)
  const { baseLights, sourceLights, lightOffset } = lightsOfRebuild(map, level, previous, additive)
  replaceLightsOf(map, level, sourceLights, { additive, baseLights })

  map.replaceTextureContainers(containers)
  map.setModelPolygons(modelPolygons)

  // the portals of the level stay, and the portals of the source go after them: the rooms of the source are the ones
  // after the base's, so a portal of the source names two rooms of the level (2026-12-08, 2026-12-13, the owners)
  const sourcePortalsBefore = previous?.sourcePortalCount ?? 0

  replacePortalsOf(map, level.portals, additive, sourcePortalsBefore)

  // the two attributes the paint owns follow the new triangles: the colors of the vertices (the light of the level) and
  // the groups of the materials (the faces of one texture in one run). The textures themselves are the same files, so
  // the paint is not read again.
  writeBakedColors(map)
  repaintLevelView()
  bumpLevelRevision()

  // the lights of the level are new: the dynamic layer, the markers and the list of the light inspector follow them
  touchLights()

  // the palette was baked for the old faces and the old lights: the profile bakes the level again (the bake discards a
  // generation a newer rebuild made stale)
  bumpLightingCacheVersion()
  await bakeLighting()

  // a texture the level did not name before is a file of the zip or of the data dir: the paint reads the textures of
  // the level again and builds the material of the new name, so the faces draw with the texture the source wrote
  if (texturesChangedOf(texturesBefore, containers)) {
    await repaintLevelTextures()
  }

  const roomLines = roomLinesOf(parsed.document, additive, firstRoom)

  lastBuild = {
    map,
    signature,
    roomLines,
    elements: level.elements,
    planes: level.planes,
    revision: levelRevision.value,
    sourcePolygons,
    sourceLights,
    sourceOnlyLights: level.lights.map(cloneLightOf),
    sourcePortalCount: level.portals.length,
    lightOffset,
  }

  return {
    ok: true,
    unchanged: false,
    faceCount: polygons.length,
    roomLines,
    lightOffset,
    elements: level.elements,
    diagnostics: parsed.diagnostics,
    partial: parsed.diagnostics.some((diagnostic) => {
      return diagnostic.severity === 'error'
    }),
  }
}

/**
 * One build of a source that is still on its way, so a second caller can wait for it.
 */
type PendingRoomsBuild = {
  readonly map: ArxMap
  readonly source: string
  readonly additive: boolean
  readonly promise: Promise<RoomsRebuild>
}

/**
 * The build of a source that is still on its way.
 *
 * @remarks
 * The map open applies the draft before the history, and the Rooms Editor may start the same build before that call
 * finishes. The second caller waits for the first: two builds of the same source on the map would add an additive
 * source twice (2027-01-02, TODO 581).
 */
let pendingRoomsBuild: PendingRoomsBuild | undefined

/**
 * Rebuilds the level from a `.rooms` source.
 *
 * @remarks
 * A second call with the same map, text and mode while the build is still on its way shares that build. Different
 * sources and different maps keep their own builds, the way they did before.
 *
 * @param map The level to rebuild.
 * @param source The text of the editor.
 * @param options How the build reads the level: a source that adds to the level of its files, or the source of a blank
 * level that replaces it.
 *
 * @returns `ok` with the number of the faces of the new geometry, or `ok` false with the message of the problem.
 */
export async function rebuildLevelFromRooms(
  map: ArxMap,
  source: string,
  options: RoomsRebuildOptions = {},
): Promise<RoomsRebuild> {
  const additive = options.additive === true
  const pending = pendingRoomsBuild

  if (pending?.map === map && pending.source === source && pending.additive === additive) {
    return await pending.promise
  }

  const promise = rebuildLevelFromRoomsNow(map, source, additive)

  pendingRoomsBuild = { map, source, additive, promise }

  try {
    return await promise
  } finally {
    if (pendingRoomsBuild?.promise === promise) {
      pendingRoomsBuild = undefined
    }
  }
}
