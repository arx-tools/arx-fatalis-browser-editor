import { shallowRef } from 'vue'
import type { ArxMap } from '../../../generator/ArxMap.ts'
import { buildRoomsLevel, type RoomsLevel, type RoomsLineElement } from '../../../generator/roomsDsl/build.ts'
import type { SlicePlane } from '../../../generator/roomsDsl/slice.ts'
import { mergeLightsOf } from '../../../generator/roomsDsl/lights.ts'
import { parseRooms } from '../../../generator/roomsDsl/parse.ts'
import { documentSignatureOf } from '../../../generator/roomsDsl/signature.ts'
import type { RoomsDiagnostic } from '../../../generator/roomsDsl/types.ts'
import { history } from '../history/history.ts'
import { bumpLevelRevision, levelRevision } from '../level/edit/editing.ts'
import { bakeLighting } from '../level/edit/lighting.ts'
import { bumpLightingCacheVersion } from '../level/edit/lightingCache.ts'
import { touchLights } from '../level/edit/lightEditing.ts'
import { repaintLevelTextures, repaintLevelView } from '../level/edit/levelTextures.ts'
import { writeBakedColors } from '../level/edit/levelTextures/bakedColors.ts'
import { selectRoom } from '../rooms/roomStore.ts'
import { selectionStore } from '../selection/selectionStore.ts'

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
       * The line of every room of the source, in the order of the rooms.
       *
       * @remarks
       * The rooms of the level carry the numbers of the build (one for every `room add`, from one), so the index of
       * this list and the room of a polygon say which line of the source built the face: the editor jumps there when a
       * face or a room is picked (2026-12-06, the owner).
       */
      readonly roomLines: readonly number[]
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

  return 'The source of the level could not be built.'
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
  readonly roomLines: readonly number[]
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
}

/**
 * The last build of a source, while its level is the one the editor shows.
 */
let lastBuild: RoomsBuild | undefined

/**
 * Rebuilds the geometry of the level from the text of the `.rooms` editor.
 *
 * @remarks
 * The text is the source of the level: every keystroke of the author is a new level, and the rebuild is the way the
 * editor shows it. The build is the strict entry of the format, so a source with a diagnostic does **not** touch the
 * level: the message of the first problem goes back, and the field says it. The polygons of the source replace the
 * polygons of the level wholesale ({@link ArxMap.replacePolygons}): the selection, the room pick and the steps of the
 * history point at faces that are gone, so they are dropped with it.
 *
 * The rest of the level stays: the texture containers, the anchors, the portals, the lights and the entities. The text
 * describes the geometry, and the lights of a source are not written into the level yet (the light of a blank level is
 * the one the files brought).
 *
 * The palette of the level is the light of its corners, and it was baked for the faces and the lights of before: the bake
 * runs again with the profile of the editor, so the level the author typed is lit the way the profile says (2026-12-05).
 *
 * @param map The level to rebuild.
 * @param source The text of the editor.
 *
 * @returns `ok` with the number of the faces of the new geometry, or `ok` false with the message of the problem.
 */
export async function rebuildLevelFromRooms(map: ArxMap, source: string): Promise<RoomsRebuild> {
  const texturesBefore = [...map.fts.textureContainers]
  const parsed = parseRooms(source)

  // the problems do not stop the build any more: the document is the part of the source that could be read, and the
  // level is that part (2026-12-07, the owner: the good parts of the file are still on the screen)
  roomsSourceDiagnostics.value = parsed.diagnostics

  const signature = documentSignatureOf(parsed.document)

  // a source that reads the same builds the same level: the geometry, the selection, the rooms and the history stay
  // (2026-12-08, the owner: a press of Enter, a comment and the whitespace are not a rebuild)
  if (lastBuild?.map === map && lastBuild.signature === signature) {
    return {
      ok: true,
      unchanged: true,
      faceCount: map.polygons.length,
      roomLines: lastBuild.roomLines,
      elements: lastBuild.elements,
      diagnostics: parsed.diagnostics,
      partial: parsed.diagnostics.some((diagnostic) => {
        return diagnostic.severity === 'error'
      }),
    }
  }

  let level: RoomsLevel

  // the planes of the level of this map: a source with an edit keeps the planes it does not reach (TODO 436). A level the
  // editor changed after the build (a dragged face) is not the source any more, and its faces are not the ones the planes
  // of the build keep
  let planes: ReadonlyMap<string, SlicePlane> | undefined

  if (lastBuild?.map === map && lastBuild.revision === levelRevision.value) {
    planes = lastBuild.planes
  }

  try {
    level = buildRoomsLevel(parsed.document, {
      origin: map.scenePosition,
      tileSize: TILE_SIZE,
      tiledUvs: 'continuous',
      planes,
    })
  } catch (error) {
    return { ok: false, message: messageOf(error), diagnostics: parsed.diagnostics }
  }

  // the faces are new: the selection, the room pick and the steps of the history point at the old ones
  selectionStore.clear()
  selectRoom(undefined)
  // the polygons are new: the level steps of the history point at faces that are gone; the names, the planes and the
  // source of the editor stay (2026-12-07, the owner)
  history.dropLevelSteps()

  map.replacePolygons(level.polygons)
  // the lights of the text are the lights of the level: a room of the source brings its light, and a source without one
  // leaves the level without a light. A light the level already has keeps its values (a color, an intensity or a falloff
  // the author set on it), because the line of the source only makes the light, the level owns it after that (TODO 392)
  map.replaceLights(mergeLightsOf(level.lights, map.lights))
  // a texture the level did not name before is a container of the source: the faces carry the ids of the source, so the
  // containers of the file have to follow them, or a face draws with the texture of another name
  map.replaceTextureContainers(level.textureContainers)
  map.arxTextureNames = new Set(level.arxTextures)

  // the portals of the source are the portals of the level: the rooms are the ones of the faces, and the game walks
  // the rooms through them (2026-12-08, the owner: one room per room add, the portal of the shared face)
  map.setPortals(level.portals)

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
  if (texturesChangedOf(texturesBefore, level.textureContainers)) {
    await repaintLevelTextures()
  }

  const roomLines = parsed.document.operations
    .filter((operation) => {
      return operation.type === 'room'
    })
    .map((operation) => {
      return operation.line
    })

  lastBuild = {
    map,
    signature,
    roomLines,
    elements: level.elements,
    planes: level.planes,
    revision: levelRevision.value,
  }

  return {
    ok: true,
    unchanged: false,
    faceCount: level.polygons.length,
    roomLines,
    elements: level.elements,
    diagnostics: parsed.diagnostics,
    partial: parsed.diagnostics.some((diagnostic) => {
      return diagnostic.severity === 'error'
    }),
  }
}
