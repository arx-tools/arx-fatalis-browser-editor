import type { ArxMap } from '../../../generator/ArxMap.ts'
import type { RoomsLevel } from '../../../generator/roomsDsl/build.ts'
import { compileRooms, RoomsDiagnosticError } from '../../../generator/roomsDsl/compile.ts'
import type { RoomsDiagnostic } from '../../../generator/roomsDsl/types.ts'
import { history } from '../history/history.ts'
import { bumpLevelRevision } from '../level/edit/editing.ts'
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
 * The editor edits the uv of a face inside `0..1`, and a level of the game keeps its faces small (the cell grid and the
 * collision of the engine want faces of a hundred units or so): a face of the source is cut into these squares, and the
 * texture of every one of them is a whole texture (`per-square`), so a face the author edits is one the editor's uv
 * tools can work on (2026-12-05).
 */
const TILE_SIZE = 100

/**
 * How a rebuild of the level went.
 */
export type RoomsRebuild =
  | {
      readonly ok: true
      readonly faceCount: number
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
  let level: RoomsLevel

  try {
    level = compileRooms(source, { origin: map.scenePosition, tileSize: TILE_SIZE, tiledUvs: 'per-square' })
  } catch (error) {
    if (error instanceof RoomsDiagnosticError) {
      return { ok: false, message: error.message, diagnostics: error.diagnostics }
    }

    return { ok: false, message: messageOf(error), diagnostics: [] }
  }

  // the faces are new: the selection, the room pick and the steps of the history point at the old ones
  selectionStore.clear()
  selectRoom(undefined)
  history.clear()

  map.replacePolygons(level.polygons)
  // the lights are the ones of the text too: a room of the source brings its light, and a source without one leaves the
  // level without a light (2026-12-05, the owner)
  map.replaceLights(level.lights)
  // a texture the level did not name before is a container of the source: the faces carry the ids of the source, so the
  // containers of the file have to follow them, or a face draws with the texture of another name
  map.replaceTextureContainers(level.textureContainers)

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

  return { ok: true, faceCount: level.polygons.length }
}
