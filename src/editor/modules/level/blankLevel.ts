import { DLF, FTS, LLF } from 'arx-convert'
import type { ArxDLF, ArxFTS, ArxLLF } from 'arx-convert/types'
import { getHeaderSize } from 'arx-header-size'
import { BLANK_LEVEL_TEXTURE } from '../../../generator/assets.ts'
import type { RoomsLevel } from '../../../generator/roomsDsl/build.ts'
import { compileRooms } from '../../../generator/roomsDsl/compile.ts'
import type { LevelFiles } from './source/levelSource.ts'
import { packLevelFile, packWholeFile } from './source/packedFile.ts'

/**
 * The index a blank level carries, and the level the game starts a new quest on.
 *
 * @remarks
 * A map that is made from nothing is the map of a new quest, so it takes the level the game opens first (2026-11-06, the
 * owner's request: a blank map was the level 0, which the game never loads by itself). The export dialog offers the same
 * index for an empty field, and says how to make the game load the map at the start of a quest.
 */
export const NEW_QUEST_LEVEL_INDEX = 1

/**
 * Where the origin of a blank level stands in the game's map, in game units.
 *
 * @remarks
 * A level of Arx Fatalis is a square of 16000 units (160 cells of 100 on a side), and the game places a level by the
 * absolute coordinates of its polygons: a level built around 0 sits in the corner of that square. A new level starts in
 * the **middle** of it, so an author who builds from nothing works where the levels of the game are, and the in-game map
 * draws the level in the middle of it (2026-11-26, the owner).
 *
 * The **scene position** of the level is this origin: the polygons of the level are absolute (they stand around it), and
 * the positions the DLF and the LLF store (the player, the entities, the lights) are **relative** to it, because the game
 * adds the scene position to every one of them (2026-11-27, from the engine: `trans = fsh->Mscenepos`, added to the
 * player, the entities and the lights on load).
 *
 * The origin is also the `0/0/0` of the `.rooms` source of a blank level: a room of the source is placed around this
 * place, the way a room of a map project is placed around the offset of the generator (2026-12-05, the owner).
 */
export const BLANK_LEVEL_ORIGIN = { x: 6000, y: 0, z: 6000 } as const

/**
 * The side of one square of the faces of a blank level, in game units.
 *
 * @remarks
 * The format cuts a face into squares of fifty units by default, but a blank level keeps the hundred of the plane the
 * editor started with (the old `createPlaneMesh` default): the grain of the plane and the number of its polygons stay the
 * same, and the texture of a tiled face still repeats every hundred units either way.
 */
export const BLANK_LEVEL_TILE_SIZE = 100

/**
 * How a level made from nothing starts.
 *
 * @remarks
 * Two of them are planned. `Minimal` is the one of the Arx Level Generator: a single tile, which is the smallest
 * floor the game shows something on. `Flat` gives an 11×11 plane of tiles (a 1100×1100 square), which is more to
 * walk on and to build at, and it comes with one light over the middle of the floor (2026-11-20, the owner: a level
 * starts with a place, not with a dot).
 *
 * The source is a `.rooms` text: the level is **built** from it, the way a map project of the old generator builds its
 * geometry from its `map.rooms` (2026-12-05, the owner). The name is what a picker shows.
 */
export type NewLevelPreset = {
  /**
   * What the picker shows: `Minimal`, `Flat`.
   */
  readonly name: string
  /**
   * The `.rooms` source the level is built from.
   */
  readonly source: string
}

/**
 * The definition both blank presets build their floor from.
 *
 * @remarks
 * The three faces other than the floor are `off`: a blank level is a place to build in, and the open sides are what
 * makes it a plane instead of a room. The texture is the generator's own one, the same the old generator puts under a
 * new map: a level made from nothing has no file of the game to point at, and the generator carries the file.
 */
const PLANE_DEFINITION = `define plane {
  ceiling off
  wall off
  floor custom ${BLANK_LEVEL_TEXTURE}
}`

/**
 * The `.rooms` source of the flat plane: a 1100×1100 floor with one light over its middle.
 *
 * @remarks
 * The sizes are the ones of the plane the editor opens with (eleven tiles of a hundred units), and the light is the one
 * of a plain `with light`. This is the text the level is built from: a source of the editor's own, not a file of the
 * author's yet.
 */
export const FLAT_ROOMS_SOURCE = `${PLANE_DEFINITION}

room add 1100 500 1100 plane
with light
`

/**
 * The `.rooms` source of the minimal level: a single square under the feet of the player, without a light.
 */
const MINIMAL_ROOMS_SOURCE = `${PLANE_DEFINITION}

room add 100 500 100 plane
`

/**
 * The smallest floor the game shows something on: a single tile, which is what the Arx Level Generator starts with.
 */
export const MINIMAL_PRESET: NewLevelPreset = { name: 'Minimal', source: MINIMAL_ROOMS_SOURCE }

/**
 * A floor of 11×11 tiles (a 1100×1100 square): more to walk on and to build at, and one light over its middle.
 */
export const FLAT_PRESET: NewLevelPreset = { name: 'Flat', source: FLAT_ROOMS_SOURCE }

/**
 * The ways a new level can start, in the order a picker shows them.
 */
export const NEW_LEVEL_PRESETS: readonly NewLevelPreset[] = [MINIMAL_PRESET, FLAT_PRESET]

/**
 * The preset a new level starts with.
 */
const DEFAULT_NEW_LEVEL_PRESET: NewLevelPreset = MINIMAL_PRESET

/**
 * How high the player stands above the floor of a blank level.
 *
 * @remarks
 * The game's Y axis points **down**, so the eye of the player is 170 units below the floor's 0 (the renderer mirrors the
 * axis, so the camera stands above the floor). The number is the engine's `Player::baseHeight()` (170), which puts the
 * feet of the player exactly on the floor at 0; the old generator's 180 is close, but leaves the player 10 above it
 * (2026-11-25, the owner).
 */
const PLAYER_HEIGHT = 170

/**
 * Where the player of a blank level stands, whatever the size of its floor: the middle, above it.
 *
 * @remarks
 * The position of the player is stored **relative to the scene position** (like in the original levels), and the
 * scene sits in the middle of the floor, so the middle of the floor is `0` from it: the camera form shows the sum,
 * which is the middle of the floor in the level's own coordinates.
 */
const PLAYER = { position: { x: 0, y: -PLAYER_HEIGHT, z: 0 }, orientation: { a: 0, b: 180, g: 0 } }

/**
 * The size of the cell grid of the FTS: the polygons of an Arx level are sorted into a 160×160 grid of cells.
 *
 * @see https://github.com/arx/ArxLibertatis/blob/1.2.1/src/graphics/data/FastSceneFormat.h
 */
const CELL_COUNT = 160 * 160

/**
 * The scene of a blank level.
 *
 * @param level The parts of the level the source built: its polygons and the textures they name.
 *
 * @returns The FTS of the level.
 */
function blankScene(level: RoomsLevel): ArxFTS {
  return {
    header: {
      levelIdx: NEW_QUEST_LEVEL_INDEX,
      mScenePosition: { x: BLANK_LEVEL_ORIGIN.x, y: BLANK_LEVEL_ORIGIN.y, z: BLANK_LEVEL_ORIGIN.z },
    },
    textureContainers: [...level.textureContainers],
    polygons: [...level.polygons],
    // every cell of the grid has to be in the file, an empty one carries no polygon and no anchor
    cells: Array.from({ length: CELL_COUNT }, () => {
      return { polygons: [], anchors: [] }
    }),
    anchors: [],
    portals: [],
    // the rooms are one indexed in the file: room 0 is reserved for the outside, so the one room of the quad is room
    // 1, and a level needs two room entries for it (the number in the header is the highest id). The generator makes
    // the same two rooms with the same four distances when it puts a new map's polygons into room 1.
    rooms: [
      { portals: [], polygons: [] },
      { portals: [], polygons: [] },
    ],
    roomDistances: [
      { distance: -1, startPosition: { x: 0, y: 0, z: 0 }, endPosition: { x: 1, y: 0, z: 0 } },
      { distance: -1, startPosition: { x: 0, y: 0, z: 0 }, endPosition: { x: 0, y: 1, z: 0 } },
      { distance: -1, startPosition: { x: 0.984_375, y: 0.984_375, z: 0 }, endPosition: { x: 0, y: 0, z: 0 } },
      { distance: -1, startPosition: { x: 0, y: 0, z: 0 }, endPosition: { x: 0, y: 0, z: 0 } },
    ],
  }
}

/**
 * The description of a blank level: no interactive objects, no fog, no zone and no path.
 *
 * @param polygonCount The number of polygons of its scene.
 *
 * @returns The DLF of the floor.
 */
function blankDescription(polygonCount: number): ArxDLF {
  return {
    header: {
      lastModifiedBy: 'arx-fatalis-browser-editor',
      lastModifiedAt: 0,
      player: PLAYER,
      numberOfPolygonsInFTS: polygonCount,
      levelIdx: NEW_QUEST_LEVEL_INDEX,
    },
    interactiveObjects: [],
    fogs: [],
    paths: [],
    zones: [],
  }
}

/**
 * The lighting of a blank level: the lights the source gives its rooms, and no baked color yet.
 *
 * @param level The parts of the level the source built.
 *
 * @returns The LLF of the level.
 */
function blankLighting(level: RoomsLevel): ArxLLF {
  return {
    header: {
      lastModifiedBy: 'arx-fatalis-browser-editor',
      lastModifiedAt: 0,
      numberOfPolygonsInFTS: level.polygons.length,
    },
    lights: [...level.lights],
    colors: [],
  }
}

/**
 * Builds the three packed files of a blank level: the geometry of a `.rooms` source.
 *
 * @remarks
 * It is the level of the editor when there is nothing to open (no level id in the url, the level of the url does
 * not load, or the user asked for a new one). The source places its rooms around {@link BLANK_LEVEL_ORIGIN}, and the
 * file carries what it builds: the polygons, the textures they name, and the lights. A plain `.rooms` source has no
 * anchor, no portal and no interactive object, so none of them is in the files.
 *
 * The source is the level's own: a mistake of it is a mistake of the editor, so the build throws rather than giving a
 * level without a floor (the strict entry of the builder).
 *
 * @param preset How the level starts: the source of its geometry.
 *
 * @returns The three packed files, in the shape every level source gives.
 *
 * @throws When the source of the preset is not valid, and when the packing of a file fails.
 */
export function createBlankLevelFiles(preset: NewLevelPreset = DEFAULT_NEW_LEVEL_PRESET): LevelFiles {
  const level = compileRooms(preset.source, {
    origin: BLANK_LEVEL_ORIGIN,
    tileSize: BLANK_LEVEL_TILE_SIZE,
    // every square of the floor is the texture once: the editor edits the uv of a face inside 0..1, and a blank level is
    // the surface the author works on
    tiledUvs: 'per-square',
  })
  const description = DLF.save(blankDescription(level.polygons.length))
  const scene = FTS.save(blankScene(level))
  const lighting = LLF.save(blankLighting(level))

  // the header of a file is read from the file itself: the scene carries a unique header per texture container (the
  // blank one has none), and the lighting has no header at all
  return {
    dlf: packLevelFile(description, getHeaderSize(description, 'dlf').total),
    fts: packLevelFile(scene, getHeaderSize(scene, 'fts').total),
    llf: packWholeFile(lighting),
    modelPolygons: level.modelPolygons,
  }
}
