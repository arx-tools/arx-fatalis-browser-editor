import type { ArxPolygon } from 'arx-convert/types'
import { isQuad } from 'arx-convert/utils'
import type { ArxMap } from '../../../../generator/ArxMap.ts'
import { zipFilesWithAssetsOf } from '../assets/assetFiles.ts'
import { readDataFile } from '../source/dataDir.ts'
import { openArchive, type Archive } from '../source/archive.ts'

/**
 * The maps the minimap viewer can show: the one the game uses for the level, the level's own `map.bmp`, and the map
 * generated from the current mesh.
 *
 * @remarks
 * The game loads the map of the **real** level (`ARX_LEVELS_GetRealNum`), so a sublevel such as level 8 draws the map
 * of level 0 and never reads `level8/map.bmp`. The viewer can show both: `game` is the file the game would load,
 * `level` is the file beside the level's own files, and `generated` is the bitmap built from the visible mesh.
 */
export type MinimapSource = 'game' | 'level' | 'generated'

/**
 * A box of the level in the game's coordinates.
 */
export type MinimapBounds = {
  readonly minX: number
  readonly maxX: number
  readonly minZ: number
  readonly maxZ: number
}

/**
 * The offset the game adds to a minimap position, as the `mini_offsets.ini` file carries it.
 */
export type MinimapOffset = {
  readonly x: number
  readonly y: number
}

/**
 * How many corners of a polygon the engine reads.
 *
 * @remarks
 * The FTS has four vertex slots for every face, and a triangle leaves the fourth at the origin. The engine reads only
 * the active corners (`Mesh.cpp`: `to = (type & POLY_QUAD) ? 4 : 3`), so the padding slot must stay out of the bounds,
 * the centre and the height of the face: counting it would put the origin into the minimap and add empty margins the
 * game never draws.
 *
 * @param polygon The polygon to read.
 *
 * @returns Four for a quad, three for a triangle.
 */
export function activeVertexCountOf(polygon: Pick<ArxPolygon, 'flags'>): number {
  if (isQuad(polygon)) {
    return 4
  }

  return 3
}

/**
 * The size of a bitmap, in pixels.
 */
export type MinimapSize = {
  readonly width: number
  readonly height: number
}

/**
 * A point on a minimap bitmap, measured from its top left corner.
 */
export type MinimapPixel = {
  readonly x: number
  readonly y: number
}

/**
 * A point of the game's world that the minimap marker needs.
 */
export type MinimapPosition = {
  readonly x: number
  readonly z: number
}

/**
 * How many pixels of a map bitmap cover one meter of the engine.
 *
 * @remarks
 * `MiniMap.cpp` draws the map texture at 4 pixels per meter; the generated maps use the same scale, and the player
 * marker of the engine is computed in the texture's pixels.
 */
export const MINIMAP_PIXELS_PER_METER = 4

/**
 * The size of the empty bitmap the old level generator wrote when the minimap was switched off.
 */
export const MINIMAP_BLANK_WIDTH = 360
export const MINIMAP_BLANK_HEIGHT = 532

/**
 * The path of the offsets file the game reads beside the level maps.
 */
export const MINIMAP_OFFSETS_PATH = 'graph/levels/mini_offsets.ini'

/**
 * The side of the engine's minimap grid, in pixels at four pixels per meter.
 *
 * @remarks
 * The game draws the minimap in a 160 meter square (`MINIMAP_MAX_X` and `MINIMAP_MAX_Z` in `MiniMap.h`). A generated
 * bitmap covers this whole grid when the mesh fits in it, so the game does not run out of map; a mesh larger than the
 * grid grows the bitmap past it, and the export warns that the game cuts the outer part off.
 */
export const MINIMAP_GRID_PIXELS = 640

/**
 * The textures whose faces the generated minimap leaves out.
 *
 * @remarks
 * The generator draws the faces of the level, but a level can carry faces that are not meant to be seen: a fall catcher
 * under the level, for example, is a huge floor with the `alpha.bmp` texture so the player falls through the islands
 * onto something and a zone can catch them. Those faces stay in the level and the game, but they would cover the whole
 * map of the generated minimap and make it hard to read, so the map leaves them out. The editor-only per-face flag of
 * TODO 511 will let a face opt out without changing its texture.
 */
export const MINIMAP_HIDDEN_TEXTURES: readonly string[] = ['alpha.bmp']

/**
 * Tells whether a texture name is one the generated minimap does not draw.
 *
 * @param name The file name of a texture, or `undefined`.
 *
 * @returns True when the face with that texture stays out of the generated map.
 */
export function isMinimapHiddenTextureOf(name: string | undefined): boolean {
  if (name === undefined) {
    return false
  }

  const base = (name.replaceAll('\\', '/').split('/').at(-1) ?? name).toLowerCase()

  return MINIMAP_HIDDEN_TEXTURES.includes(base)
}

/**
 * Keeps the faces the generated minimap draws.
 *
 * @param polygons The faces of the level, in the order of the mesh.
 * @param textureNameOf Reads the file name of the texture of a container.
 *
 * @returns The faces that are not hidden, in their original order.
 */
export function minimapDrawPolygonsOf(
  polygons: readonly ArxPolygon[],
  textureNameOf: (textureContainerId: number) => string | undefined,
): ArxPolygon[] {
  return polygons.filter((polygon) => {
    return !isMinimapHiddenTextureOf(textureNameOf(polygon.textureContainerId))
  })
}

/**
 * The sublevels and the cutscene levels that share the map of another level.
 */
const REAL_LEVELS: Readonly<Record<number, number>> = {
  0: 0,
  8: 0,
  11: 0,
  12: 0,
  1: 1,
  13: 1,
  14: 1,
  2: 2,
  15: 2,
  3: 3,
  16: 3,
  17: 3,
  4: 4,
  18: 4,
  19: 4,
  5: 5,
  21: 5,
  6: 6,
  22: 6,
  7: 7,
  23: 7,
}

/**
 * The number of the real level whose map the game loads.
 *
 * @remarks
 * This mirrors `ARX_LEVELS_GetRealNum` in `src/game/Levels.cpp`. Sublevels and the cutscene levels share the map of
 * the level they belong to; every other index uses its own map.
 *
 * @param level The index of the level.
 *
 * @returns The index of the level whose `map.bmp` the game loads.
 */
export function realLevelOf(level: number): number {
  if (level < 0) {
    return -1
  }

  return REAL_LEVELS[level] ?? level
}

/**
 * The level whose `map.bmp` a source shows.
 *
 * @param level The index of the edited level.
 * @param source Whether the game's map or the level's own map is shown.
 *
 * @returns The level index of the map file.
 */
export function minimapLevelOf(level: number, source: MinimapSource): number {
  if (source === 'game' || source === 'generated') {
    return realLevelOf(level)
  }

  return level
}

/**
 * The path the export writes the map to.
 *
 * @remarks
 * The export always writes the map of the **real** level, because that is the file the game loads. A custom level at
 * index 8 therefore writes `level0/map.bmp`; its own `level8/map.bmp` would never be read.
 *
 * @param level The index of the exported level.
 *
 * @returns The path inside the exported zip.
 */
export function minimapExportPathOf(level: number): string {
  return `graph/levels/level${realLevelOf(level)}/map.bmp`
}

/**
 * The path of the map a source shows.
 *
 * @param level The index of the edited level.
 * @param source Whether the game's map or the level's own map is shown.
 *
 * @returns The path inside the game's data directory, or inside the level's zip.
 */
export function minimapFilePathOf(level: number, source: MinimapSource): string {
  if (source === 'generated') {
    return minimapExportPathOf(level)
  }

  return `graph/levels/level${minimapLevelOf(level, source)}/map.bmp`
}

/**
 * The path candidates of a data directory file.
 *
 * @remarks
 * The installed game keeps the scene under `game/graph/levels` and the other two files under `graph/levels`; a zip may
 * keep either shape. The reader tries the `game/` prefix first, then the bare path.
 *
 * @param path A path like `graph/levels/level0/fast.fts`.
 *
 * @returns The paths to try, in order.
 */
function pathCandidatesOf(path: string): readonly string[] {
  if (path.startsWith('game/')) {
    return [path]
  }

  return [`game/${path}`, path]
}

/**
 * The opened archives, by the bytes they were read from.
 *
 * @remarks
 * The widget reads the map, the scene and the offsets of one level at the same time. Opening the archive three times
 * would be waste, and the common archive reader caches it by the bytes anyway; a file that is not an archive is left
 * out here instead of failing the map.
 */
const archivesByData = new WeakMap<ArrayBuffer, Promise<Archive | undefined>>()

/**
 * Opens an archive once for a given buffer.
 *
 * @param zipData The bytes of the archive.
 *
 * @returns The reader of the archive, or `undefined` when the bytes are not an archive.
 */
async function archiveOfData(zipData: ArrayBuffer): Promise<Archive | undefined> {
  const cached = archivesByData.get(zipData)

  if (cached !== undefined) {
    return await cached
  }

  const opening = openArchive(zipData).catch((): undefined => {
    return undefined
  })

  archivesByData.set(zipData, opening)

  return await opening
}

/**
 * Reads a file of the level from its assets, its zip, or the data directory of the game.
 *
 * @remarks
 * The order is the one the editor uses everywhere: the assets of the map win over the zip, and the zip wins over the
 * data directory. A level opened from the game has no zip and no assets, so the data directory answers.
 *
 * @param path The path of the file, like `graph/levels/level0/map.bmp`.
 * @param assets The assets of the map.
 * @param zipData The bytes of the zip the map came from, when it came from one.
 *
 * @returns The bytes of the file, or `undefined` when no source has it.
 */
export async function readLevelFileOf(
  path: string,
  assets: ReadonlyMap<string, ArrayBuffer>,
  zipData: ArrayBuffer | undefined,
): Promise<ArrayBuffer | undefined> {
  const candidates = pathCandidatesOf(path)
  let archive: Archive | undefined

  if (zipData !== undefined) {
    archive = await archiveOfData(zipData)
  }

  const reader = zipFilesWithAssetsOf(archive, assets)

  if (reader !== undefined) {
    for (const candidate of candidates) {
      const bytes = await reader.readByPath(candidate)

      if (bytes !== undefined) {
        return bytes
      }
    }
  }

  try {
    return await readDataFile(path)
  } catch {
    return undefined
  }
}

/**
 * Reads the bitmap of a minimap source.
 *
 * @param level The index of the edited level.
 * @param source Whether the game's map or the level's own map is read.
 * @param map The map on the screen, for its assets.
 * @param zipData The bytes of the zip the map came from, when it came from one.
 *
 * @returns The bytes of `map.bmp`, or `undefined` when the level has no such file.
 */
export async function readMinimapImageOf(
  level: number,
  source: MinimapSource,
  map: ArxMap | undefined,
  zipData: ArrayBuffer | undefined,
): Promise<ArrayBuffer | undefined> {
  return await readLevelFileOf(minimapFilePathOf(level, source), map?.assets ?? new Map(), zipData)
}

/**
 * The bounds of a set of polygons.
 *
 * @remarks
 * Only the active corners of every polygon count, the way the engine computes the bounds of the background: the
 * fourth slot of a triangle is padding at the origin and must not stretch the map.
 *
 * @param polygons The polygons of a level.
 *
 * @returns The bounds, or `undefined` when there are no active corners.
 */
export function boundsOfPolygonsOf(polygons: Iterable<ArxPolygon>): MinimapBounds | undefined {
  let minX = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let minZ = Number.POSITIVE_INFINITY
  let maxZ = Number.NEGATIVE_INFINITY

  for (const polygon of polygons) {
    const count = activeVertexCountOf(polygon)

    for (let index = 0; index < count; index = index + 1) {
      const vertex = polygon.vertices[index]

      if (vertex === undefined) {
        continue
      }

      minX = Math.min(minX, vertex.x)
      maxX = Math.max(maxX, vertex.x)
      minZ = Math.min(minZ, vertex.z)
      maxZ = Math.max(maxZ, vertex.z)
    }
  }

  if (minX === Number.POSITIVE_INFINITY) {
    return undefined
  }

  return { minX, maxX, minZ, maxZ }
}

/**
 * The number of pixel rows of a 24 bit bitmap.
 */
const BMP_HEADER_SIZE = 54

/**
 * The header of a BMP file, enough to read its size and its pixels.
 */
const BMP_FILE_HEADER_SIZE = 14
const BMP_INFO_HEADER_SIZE = 40

/**
 * The size of a bitmap from its header.
 *
 * @param bytes The bytes of the file.
 *
 * @returns The width and height, or `undefined` when the bytes are not a BMP with a DIB header.
 */
export function bmpSizeOf(bytes: ArrayBuffer): MinimapSize | undefined {
  if (bytes.byteLength < BMP_HEADER_SIZE) {
    return undefined
  }

  const view = new DataView(bytes)

  if (view.getUint16(0, true) !== 0x4d_42) {
    return undefined
  }

  const infoHeaderSize = view.getUint32(14, true)

  if (bytes.byteLength < BMP_FILE_HEADER_SIZE + infoHeaderSize || infoHeaderSize < BMP_INFO_HEADER_SIZE) {
    return undefined
  }

  const width = view.getInt32(18, true)
  const height = view.getInt32(22, true)

  if (height === 0 || width <= 0) {
    return undefined
  }

  return { width, height: Math.abs(height) }
}

/**
 * Builds an empty 24 bit bitmap.
 *
 * @remarks
 * The file has the layout the game's own `map.bmp` files have: a 14 byte file header, a 40 byte DIB header and BGR
 * rows padded to four bytes. The pixels are black, which is the map that switches the minimap off.
 *
 * @param width The width in pixels.
 * @param height The height in pixels.
 *
 * @returns The bytes of the bitmap.
 */
export function blankBmpOf(width: number, height: number): ArrayBuffer {
  const rowSize = Math.ceil((width * 3) / 4) * 4
  const imageSize = rowSize * height
  const bytes = new ArrayBuffer(BMP_HEADER_SIZE + imageSize)
  const view = new DataView(bytes)

  view.setUint8(0, 0x42)
  view.setUint8(1, 0x4d)
  view.setUint32(2, bytes.byteLength, true)
  view.setUint32(10, BMP_HEADER_SIZE, true)
  view.setUint32(14, BMP_INFO_HEADER_SIZE, true)
  view.setInt32(18, width, true)
  view.setInt32(22, height, true)
  view.setUint16(26, 1, true)
  view.setUint16(28, 24, true)
  view.setUint32(30, 0, true)
  view.setUint32(34, imageSize, true)
  view.setInt32(38, 2835, true)
  view.setInt32(42, 2835, true)

  return bytes
}

/**
 * Builds the black map the export writes when the minimap is switched off.
 *
 * @param source The bytes of the selected map, when it could be read.
 *
 * @returns A black bitmap with the size of the selected map, or the old generator's 360 by 532 pixels.
 */
export function blankMinimapOf(source: ArrayBuffer | undefined): ArrayBuffer {
  let size: MinimapSize | undefined

  if (source !== undefined) {
    size = bmpSizeOf(source)
  }

  return blankBmpOf(size?.width ?? MINIMAP_BLANK_WIDTH, size?.height ?? MINIMAP_BLANK_HEIGHT)
}

/**
 * The map offsets the engine reads from `mini_offsets.ini`.
 */
const MINIMAP_OFFSET_LINES = 29

/**
 * Parses `mini_offsets.ini`.
 *
 * @param text The text of the file.
 *
 * @returns One offset per level, the levels without a line starting at zero.
 */
export function parseMinimapOffsetsOf(text: string): readonly MinimapOffset[] {
  const offsets: MinimapOffset[] = Array.from({ length: MINIMAP_OFFSET_LINES }, () => {
    return { x: 0, y: 0 }
  })
  const lines = text.split(/\r?\n/u)

  for (let index = 0; index < Math.min(lines.length, MINIMAP_OFFSET_LINES); index = index + 1) {
    const match = /^\s*\S+\s+(?<x>-?\d+(?:\.\d+)?)\s+(?<y>-?\d+(?:\.\d+)?)/u.exec(lines[index] ?? '')

    if (match?.groups === undefined) {
      continue
    }

    offsets[index] = { x: Number(match.groups.x), y: Number(match.groups.y) }
  }

  return offsets
}

/**
 * The offset the engine uses for a level.
 *
 * @remarks
 * The engine overwrites four lines after reading the file: level 0 is `(0, -0.5)`, level 1 is `(0, 0)`, level 14 is
 * `(130, 0)` and level 15 is `(31, -3.5)`. The viewer follows the engine, so these values win over the file.
 *
 * @param level The index of the edited level.
 * @param offsets The parsed lines of `mini_offsets.ini`.
 *
 * @returns The offset of the level.
 */
export function minimapOffsetOf(level: number, offsets: readonly MinimapOffset[]): MinimapOffset {
  switch (level) {
    case 0: {
      return { x: 0, y: -0.5 }
    }

    case 1: {
      return { x: 0, y: 0 }
    }

    case 14: {
      return { x: 130, y: 0 }
    }

    case 15: {
      return { x: 31, y: -3.5 }
    }

    default: {
      return offsets[level] ?? { x: 0, y: 0 }
    }
  }
}

/**
 * Tells whether the engine fixes the offset of a level itself.
 *
 * @remarks
 * The four levels of `MiniMap::loadOffsets` are overwritten after the file is read: 0 is `(0, -0.5)`, 1 is `(0, 0)`,
 * 14 is `(130, 0)` and 15 is `(31, -3.5)`. A generated map can not move these with a `mini_offsets.ini` file.
 *
 * @param level The index of the level.
 *
 * @returns True when the engine overrides the line of the level.
 */
export function minimapHasFixedOffsetOf(level: number): boolean {
  return [0, 1, 14, 15].includes(level)
}

/**
 * Builds a full `mini_offsets.ini` with the line of a level set to zero.
 *
 * @remarks
 * A generated map starts at the bounds of the exported mesh, so coordinate zero of the map is the minimum X and the
 * maximum Z of the mesh: the natural offset is `(0, 0)`. The rest of the file keeps the offsets of the other levels,
 * because a partial file would zero them. The levels the engine fixes and the indices past the 29 lines have no line
 * to change, so they get no file.
 *
 * @param baseText The text of the existing `mini_offsets.ini`.
 * @param level The index of the exported level.
 *
 * @returns The text of the corrected file, or `undefined` when the level can not be moved by the file.
 */
export function minimapOffsetsTextOf(baseText: string, level: number): string | undefined {
  if (level < 0 || level >= MINIMAP_OFFSET_LINES || minimapHasFixedOffsetOf(level)) {
    return undefined
  }

  const lines = baseText.split(/\r?\n/u)

  while (lines.length < MINIMAP_OFFSET_LINES) {
    lines.push(`Level${lines.length} 0 0`)
  }

  lines[level] = `Level${level} 0 0`

  return `${lines.slice(0, MINIMAP_OFFSET_LINES).join('\n')}\n`
}

/**
 * Reads the minimap offset of the current level.
 *
 * @param level The index of the edited level.
 * @param map The map on the screen, for its assets.
 * @param zipData The bytes of the zip the map came from, when it came from one.
 *
 * @returns The offset the engine applies to the marker.
 */
export async function readMinimapOffsetOf(
  level: number,
  map: ArxMap | undefined,
  zipData: ArrayBuffer | undefined,
): Promise<MinimapOffset> {
  const bytes = await readLevelFileOf(MINIMAP_OFFSETS_PATH, map?.assets ?? new Map(), zipData)

  if (bytes === undefined) {
    return { x: 0, y: 0 }
  }

  return minimapOffsetOf(level, parseMinimapOffsetsOf(new TextDecoder('iso-8859-1').decode(bytes)))
}

/**
 * The reference zoom at which the marker formula of the engine is read.
 *
 * @remarks
 * `MiniMap::computePlayerPos` returns a screen position in the 160 meter grid of the minimap, and
 * `drawBackground` samples the map texture at 4 pixels per meter. At zoom 250 the texture covers
 * `50` cells of `12.8` pixels, which gives the conversion to a pixel of `map.bmp`.
 */
const MARKER_ZOOM = 250
const MARKER_CELLS = 50
const MARKER_MOD = 160 / MARKER_CELLS

/**
 * The size of one cell of the engine's minimap grid.
 */
const MARKER_CELL_SIZE = MARKER_ZOOM / MARKER_CELLS

/**
 * The number of texture pixels a minimap cell covers at the reference zoom.
 */
const MARKER_TEXTURE_PIXELS_PER_CELL = MINIMAP_PIXELS_PER_METER * MARKER_MOD

/**
 * The number of pixels of `map.bmp` a screen pixel covers at the reference zoom.
 */
const MARKER_TEXTURE_PIXELS_PER_SCREEN_PIXEL = MARKER_TEXTURE_PIXELS_PER_CELL / MARKER_CELL_SIZE

/**
 * Finds the camera on a map bitmap.
 *
 * @remarks
 * The formula is the one of `MiniMap::computePlayerPos` at zoom 250, converted to the pixels of the texture. The
 * engine computes the marker from the **current level's** bounds (the active background of the game) and offset, even
 * when the map belongs to another level, and the same values go in here. The result is in pixels from the top left
 * corner of `map.bmp`.
 *
 * @param camera The walkable camera.
 * @param bounds The bounds of the current level.
 * @param offset The offset of the current level.
 *
 * @returns The marker position on the bitmap.
 */
export function minimapMarkerOf(camera: MinimapPosition, bounds: MinimapBounds, offset: MinimapOffset): MinimapPixel {
  const cas = MARKER_CELL_SIZE
  const ratio = 1
  const mod = MARKER_MOD
  const scale = 0.01 * cas
  const offsetTermX = offset.x * (ratio * mod)
  const offsetTermY = offset.y * (ratio * mod)
  const relativeX = camera.x + offset.x - bounds.minX
  const top = (bounds.maxZ - offset.y - bounds.minZ) * scale
  const bottom = (camera.z + offset.y - bounds.minZ) * scale
  const scaledX = relativeX * scale
  const differenceY = top - bottom
  const posX = (scaledX + offsetTermX) / mod
  const posY = (differenceY + offsetTermY) / mod

  return {
    x: posX * MARKER_TEXTURE_PIXELS_PER_SCREEN_PIXEL,
    y: posY * MARKER_TEXTURE_PIXELS_PER_SCREEN_PIXEL,
  }
}

/**
 * The CSS rotation of the camera arrow of the minimap.
 *
 * @remarks
 * The arrow points up at yaw zero, and the game's yaw turns the camera to the **left** when it grows: the arrow
 * turns counterclockwise on the map. CSS rotates clockwise for a positive angle, so the arrow takes the negative
 * yaw. This is the marker of the engine (`drawPlayer`) and the plan view of the fixed views.
 *
 * @param yaw The yaw of the camera, in the game's degrees.
 *
 * @returns The rotation in degrees, from zero to 360.
 */
export function minimapMarkerRotationOf(yaw: number): number {
  const turned = -yaw
  const wrapped = turned % 360
  const positive = wrapped + 360

  return positive % 360
}
