import {
  ArxLightFlags,
  ArxPolygonFlags,
  type ArxLight,
  type ArxPolygon,
  type ArxPortal,
  type ArxTextureContainer,
  type ArxVector3,
  type ArxVertex,
} from 'arx-convert/types'
import { isQuad } from 'arx-convert/utils'
import { CsgError } from '../csg/csg.ts'
import { isClosedVolume } from '../csg/volume.ts'
import {
  DEFAULT_ROOMS_TEXTURE,
  ROOMS_FACES,
  type RoomsAlignment,
  type RoomsDefinition,
  type RoomsDocument,
  type RoomsFace,
  type RoomsOperation,
  type RoomsSize,
  type RoomsTexture,
} from './types.ts'
import { portalsOfRooms, type RoomsSolid } from './roomPortals.ts'
import {
  sliceRoomsOf,
  type SliceCut,
  type SliceFace,
  type SlicePiece,
  type SlicePlane,
  type SliceRoom,
} from './slice.ts'
import { definitionSignatureOf } from './signature.ts'
import { withoutTJunctionsOf } from './tJunctions.ts'

/**
 * The options of a level built from a `.rooms` document.
 */
export type RoomsLevelOptions = {
  /**
   * The place the `0/0/0` of the source stands at in the level.
   *
   * @remarks
   * The polygons of a level are absolute in the game's map, and the rooms of the source are relative: the origin is what
   * puts a level made from nothing in the middle of the map, and the scene position of the level is the same place. The
   * lights are the exception: the level stores their place relative to the scene, so they stay where the source puts
   * them.
   */
  readonly origin: ArxVector3
  /**
   * The side of the square a face is cut into, in the units of the game.
   *
   * @remarks
   * A face is cut into squares of a hundred units by default (the old generator's plane, `createPlaneMesh`; 2026-12-07,
   * the owner). A source that wants the finer fifty units passes the smaller size (the basketball course, the lalees
   * file), and the texture of a tiled face keeps its size: the repeat of the texture is a hundred units, so it does not
   * follow the cut.
   *
   * @default 100
   */
  readonly tileSize?: number
  /**
   * The room the first room of the source goes into.
   *
   * @remarks
   * Every `room add` of a source is a room of its own, numbered in the order of the source from this number on, the way
   * the FTS rooms of a level are numbered (the 0 stays empty). A source of one room, the usual plane of a blank level,
   * goes into room 1.
   *
   * @default 1
   */
  readonly firstRoom?: number
  /**
   * Where the texture coordinates of a tiled face start over.
   *
   * @remarks
   * `continuous` is the way the old generator laid a texture on a face: the coordinates run on with the face, so a
   * texture of a hundred units covers a square of a hundred without a seam. `per-square` restarts them on every square,
   * which is how the levels of the game keep the uv of a face inside the texture: the editor clamps an edited coordinate
   * into `0..1`, so a face it edits has to keep its uv there. The blank level of the editor takes the second, and a level
   * built from a source of an author takes the first, the way its old file drew it.
   *
   * @default 'continuous'
   */
  readonly tiledUvs?: 'continuous' | 'per-square'
  /**
   * The pieces of the planes of the level before the edit, when the build can keep the ones the edit does not reach.
   *
   * @remarks
   * The map is the one a build of the same source (and the same options) gave. A plane of the surface of the level is read
   * from the boxes that reach it, so a plane whose boxes are the same as before keeps its pieces: an edit of one room
   * rebuilds the six planes of that room, and not the whole level (TODO 436).
   */
  readonly planes?: ReadonlyMap<string, SlicePlane>
}

/**
 * What one line of a source put into the level.
 *
 * @remarks
 * The editor shows the level element of the line under the caret (TODO 426): a line of a source is a box, a cut or a
 * light, and the faces of it are the ones the line **made**, before the cuts and the union took the ones they took. A
 * `room add` followed by a `room remove` is the box of the `room add` and the box of the cut, the two of them, so the
 * author reads what each line does.
 */
export type RoomsLineElement =
  | {
      /**
       * The line of the source, from one.
       */
      readonly line: number
      readonly type: 'room'
      /**
       * The room the box went into.
       */
      readonly room: number
      /**
       * The faces of the box, before any cut or union.
       */
      readonly polygons: readonly ArxPolygon[]
    }
  | {
      readonly line: number
      readonly type: 'cut'
      /**
       * The faces of the box the cut took out.
       */
      readonly polygons: readonly ArxPolygon[]
    }
  | {
      readonly line: number
      readonly type: 'light'
      /**
       * The index of the light in {@link RoomsLevel.lights}.
       */
      readonly light: number
    }

/**
 * The polygons, the lights and the textures of a level built from a `.rooms` document.
 */
export type RoomsLevel = {
  /**
   * The faces of the surface before the tile grid of the bake.
   *
   * @remarks
   * The baked {@link polygons} cut every piece of the surface into squares of the tile size. These are the same pieces
   * before that cut: one polygon per piece of a face, with the room, the texture and the flags of the piece. A room of
   * 800 by 800 by 800 has six of them and 384 baked quads; the preview and TODO 208 can read the model without the
   * grid of the export.
   */
  readonly modelPolygons: readonly ArxPolygon[]
  readonly polygons: readonly ArxPolygon[]
  readonly lights: readonly ArxLight[]
  readonly textureContainers: readonly ArxTextureContainer[]
  readonly portals: readonly ArxPortal[]
  /**
   * The level element of every line of the source that made one, in the order of the source.
   */
  readonly elements: readonly RoomsLineElement[]
  /**
   * The names of the textures the source takes from the game (`arx` in a `define` block).
   *
   * @remarks
   * The game finds those in its own data directory, and the export leaves them to it: a level whose data directory the
   * editor has not read still knows that they are not files the author has to give (2026-12-09, the owner: the
   * placeholder stood for the textures of the game too).
   */
  readonly arxTextures: ReadonlySet<string>
  /**
   * The pieces of every plane of the surface, by the key of the plane.
   *
   * @remarks
   * A build of a source after an edit takes this map: a plane whose boxes have the same signature is the same pieces, so
   * it keeps them instead of computing them again, and the build of a large level after a change of one room is the
   * build of the planes of that room (TODO 436).
   */
  readonly planes: ReadonlyMap<string, SlicePlane>
}

/**
 * The side of one repeat of a tiled texture, in the units of the game.
 *
 * @remarks
 * The old generator treats a texture as a 100-unit square: the coordinates of a face run past one by this size, so a
 * `scale:2` texture is a 200-unit square. The pixel size of the file does not come into it.
 */
const TEXTURE_SIZE = 100

/**
 * The default side of a square of a face, in the units of the game.
 *
 * @remarks
 * A hundred units is the old generator's plane (`createPlaneMesh`), and the blank level of the editor: a face of a
 * `.rooms` source without a `pragma tile-size` is cut into squares of a hundred (2026-12-07, the owner). A source that
 * wants the finer grid passes the pragma.
 */
const DEFAULT_TILE_SIZE = 100

/**
 * The room the first room of a source goes into.
 *
 * @remarks
 * The FTS rooms of a level are numbered from 1, and the 0 stays empty: a source of one room goes into room 1.
 */
const FIRST_ROOM = 1

/**
 * How close two sides of two boxes have to be to count as the same place, in game units.
 *
 * @remarks
 * The cut of a `room remove` is placed against the room it names, and the rooms it passes through are read from their
 * boxes: a box that only touches the cut (a side on the same plane) is not cut, because a subtraction of a box that does
 * not share a volume leaves the room as it was. The tolerance is the one the union of the rooms uses.
 */
const CUT_EPSILON = 1e-3

/**
 * The color of the light a room gets with a plain `with light`, as the channels of the game.
 *
 * @remarks
 * The warm white of a torch, the one the blank level of the editor starts with (2026-11-20, the owner): a level made
 * from nothing does not look like a studio. The parameters of a light are not in the format yet, so the plain word is
 * this light.
 */
const DEFAULT_LIGHT_COLOR = { r: 255, g: 230, b: 190, a: 255 } as const

/**
 * Where the falloff of a light starts, in the units of the game.
 */
const DEFAULT_LIGHT_FALL_START = 100

/**
 * The state of the cursor of a source: the place of the last room, and the size of it.
 *
 * @remarks
 * The cursor stands at the middle of the **floor** of the last room, and it is what the alignments of the next room move:
 * the source places a room by the one before it. It starts at the origin of the source, with a size of zero.
 */
type RoomsCursor = {
  position: ArxVector3
  previousSize: RoomsSize
}

/**
 * The built in definition of the name `default`: the six faces of a room, each with the missing texture.
 */
const DEFAULT_DEFINITION: RoomsDefinition = {
  name: 'default',
  faces: new Map<RoomsFace, RoomsTexture>(
    ROOMS_FACES.map((face) => {
      return [face, DEFAULT_ROOMS_TEXTURE]
    }),
  ),
}

/**
 * The place and the size of the room a light hangs in.
 */
type RoomsPlacedRoom = {
  readonly size: RoomsSize
  readonly position: ArxVector3
}

/**
 * The state a `cursor save` keeps: the cursor, the room the light of a `with light` hangs in, and the room the
 * operations work on.
 *
 * @remarks
 * The room of the operations is the one a `room remove` cuts and a `room add` is placed against. A save keeps it, so a
 * `cursor restore` can go back to the room of the save and cut or extend that one, and not the last room of the source
 * (2026-12-08, the owner: the room behind a CSG opening).
 */
type RoomsCursorSave = {
  readonly cursor: RoomsCursor
  readonly placed: RoomsPlacedRoom | undefined
  readonly lastSolidIndex: number | undefined
  readonly lastRoom: number | undefined
}

/**
 * The state the operations work on after a `cursor` operation.
 */
type RoomsCursorState = {
  readonly placed: RoomsPlacedRoom | undefined
  readonly lastSolidIndex: number | undefined
  readonly lastRoom: number | undefined
}

/**
 * The frame of one face of a room: where it starts, which way it runs, and which way it looks.
 *
 * @remarks
 * The frame is what the builder needs to cut the face into squares. `uAxis` and `vAxis` run along the two sides of the
 * face and they are one unit long each: `uSize` and `vSize` are the two sides in the units of the game. The winding of a
 * polygon is `uAxis × vAxis` when `windUFirst` is true and `vAxis × uAxis` when it is false, and it has to be the normal
 * of the face: the triangles of a quad that turn the other way are dropped by the back side culling of the game.
 */
type RoomsFaceFrame = {
  readonly face: RoomsFace
  readonly normal: ArxVector3
  readonly corner: ArxVector3
  readonly uAxis: ArxVector3
  readonly vAxis: ArxVector3
  readonly uSize: number
  readonly vSize: number
  readonly windUFirst: boolean
}

/**
 * What the winding of the corners of a face needs.
 *
 * @remarks
 * A face of a level comes from a box of the source or from a piece of the surface of it (TODO 436), and the two have
 * the same corner and axes: a piece carries them without the name of the face and its normal, which a piece reads from
 * the side of the air.
 */
type RoomsFrame = Pick<RoomsFaceFrame, 'corner' | 'uAxis' | 'vAxis' | 'windUFirst'>

/**
 * The six sides of a room, in the coordinates of the level.
 */
type RoomsBounds = {
  readonly x0: number
  readonly x1: number
  readonly yFloor: number
  readonly yCeil: number
  readonly z0: number
  readonly z1: number
}

/**
 * A corner of a polygon with the two coordinates of its texture.
 */
type RoomsCorner = {
  readonly position: ArxVector3
  readonly u: number
  readonly v: number
}

/**
 * The two factors a texture coordinate is divided by, per axis.
 */
type RoomsUvFactors = {
  readonly u: number
  readonly v: number
}

/**
 * One square of a face: its four sides along the two axes of the face.
 */
type RoomsSquare = {
  readonly u0: number
  readonly v0: number
  readonly u1: number
  readonly v1: number
}

/**
 * The parts of a level a face of a room needs.
 */
type RoomsFaceParts = {
  readonly textureContainerId: number
  readonly room: number
  readonly tileSize: number
  readonly tiledUvs: 'continuous' | 'per-square'
}

/**
 * Builds a corner of a face frame.
 *
 * @param frame The frame of the face.
 * @param u How far along the `uAxis` of the frame the corner stands.
 * @param v How far along the `vAxis` of the frame it stands.
 *
 * @returns The corner, and its two texture coordinates.
 */
function cornerOf(frame: RoomsFrame, u: number, v: number): RoomsCorner {
  const alongU = { x: frame.uAxis.x * u, y: frame.uAxis.y * u, z: frame.uAxis.z * u }
  const alongV = { x: frame.vAxis.x * v, y: frame.vAxis.y * v, z: frame.vAxis.z * v }

  return {
    position: {
      x: frame.corner.x + alongU.x + alongV.x,
      y: frame.corner.y + alongU.y + alongV.y,
      z: frame.corner.z + alongU.z + alongV.z,
    },
    u,
    v,
  }
}

/**
 * Cuts a face into squares, and reads the corners of one of them in the winding of the face.
 *
 * @remarks
 * A square is cut in the winding of the face when the frame winds along `u` first, and the other way around when it
 * does not: the four corners of the polygon are `a`, `b`, `c` and `d` in both cases, and only the order of `b` and `c`
 * changes. The reader of the game builds the two triangles of a quad as `a,b,c` and `c,b,d`, so a quad written as a loop
 * turns the second triangle backwards.
 *
 * @param frame The face, and the way its `u` and `v` axes wind.
 * @param square The four sides of one square, along the two axes of the face.
 *
 * @returns The four corners in the winding of the face.
 */
function cornersOf(frame: RoomsFrame, square: RoomsSquare): readonly RoomsCorner[] {
  const { u0, v0, u1, v1 } = square

  if (frame.windUFirst) {
    return [cornerOf(frame, u0, v0), cornerOf(frame, u1, v0), cornerOf(frame, u0, v1), cornerOf(frame, u1, v1)]
  }

  return [cornerOf(frame, u0, v0), cornerOf(frame, u0, v1), cornerOf(frame, u1, v0), cornerOf(frame, u1, v1)]
}

/**
 * Reads the factors the two texture coordinates of a face are divided by.
 *
 * @remarks
 * The factors come from the three modifiers of the old format: a tiled face repeats its texture every `100 * scale`
 * units of the game, and a fitted one stretches the texture to the face. A face fitted along one axis keeps the aspect
 * of the texture on the other one (both coordinates are divided by the same side), which is what the old generator did.
 *
 * @param texture The texture of the face.
 * @param uSize The size of the face along its `u` axis.
 * @param vSize The size of the face along its `v` axis.
 *
 * @returns The two factors.
 */
function uvFactorsOf(texture: RoomsTexture, uSize: number, vSize: number): RoomsUvFactors {
  if (texture.fitX && texture.fitY) {
    return { u: 1 / uSize, v: 1 / vSize }
  }

  if (texture.fitX) {
    return { u: 1 / uSize, v: 1 / uSize }
  }

  if (texture.fitY) {
    return { u: 1 / vSize, v: 1 / vSize }
  }

  return { u: 1 / (TEXTURE_SIZE * texture.scale), v: 1 / (TEXTURE_SIZE * texture.scale) }
}

/**
 * Builds the four vertices of a polygon of a face.
 *
 * @param corners The four corners in the winding of the face.
 * @param factors The factors of the texture coordinates.
 * @param baseU The coordinate the `u` of the corners counts from.
 * @param baseV The coordinate the `v` of the corners counts from.
 *
 * @returns The vertices, with their place and their texture coordinates.
 */
function verticesOf(
  corners: readonly RoomsCorner[],
  factors: RoomsUvFactors,
  baseU = 0,
  baseV = 0,
): [ArxVertex, ArxVertex, ArxVertex, ArxVertex] {
  const vertices = corners.map((corner): ArxVertex => {
    return {
      x: corner.position.x,
      y: corner.position.y,
      z: corner.position.z,
      u: (corner.u - baseU) * factors.u,
      v: (corner.v - baseV) * factors.v,
      llfColorIdx: 0,
    }
  })

  return vertices as [ArxVertex, ArxVertex, ArxVertex, ArxVertex]
}

/**
 * Builds the polygons of one face of a room.
 *
 * @param frame The face, and the two axes its squares run along.
 * @param texture The texture of the face, with its modifiers.
 * @param parts The id of the texture in the level, the room of the polygons, and the side of a square.
 *
 * @returns The polygons of the face, in the order of the squares.
 */
function facePolygonsOf(frame: RoomsFaceFrame, texture: RoomsTexture, parts: RoomsFaceParts): ArxPolygon[] {
  const { textureContainerId, room, tileSize, tiledUvs } = parts
  const numberAlongU = Math.max(1, Math.ceil(frame.uSize / tileSize))
  const numberAlongV = Math.max(1, Math.ceil(frame.vSize / tileSize))
  const stepU = frame.uSize / numberAlongU
  const stepV = frame.vSize / numberAlongV
  const factors = uvFactorsOf(texture, frame.uSize, frame.vSize)
  const stretched = texture.fitX && texture.fitY
  let flags: number = ArxPolygonFlags.Quad

  if (!stretched) {
    flags = ArxPolygonFlags.Quad | ArxPolygonFlags.Tiled
  }

  const polygons: ArxPolygon[] = []

  for (let alongV = 0; alongV < numberAlongV; alongV = alongV + 1) {
    for (let alongU = 0; alongU < numberAlongU; alongU = alongU + 1) {
      const u0 = alongU * stepU
      const v0 = alongV * stepV
      const u1 = u0 + stepU
      const v1 = v0 + stepV
      const corners = cornersOf(frame, { u0, v0, u1, v1 })
      let baseU = 0
      let baseV = 0

      if (tiledUvs === 'per-square' && !stretched) {
        baseU = u0
        baseV = v0
      }

      polygons.push({
        vertices: verticesOf(corners, factors, baseU, baseV),
        textureContainerId,
        norm: frame.normal,
        norm2: frame.normal,
        normals: [frame.normal, frame.normal, frame.normal, frame.normal],
        transval: 0,
        area: stepU * stepV,
        flags,
        room,
      })
    }
  }

  return polygons
}

/**
 * Builds the six frames of a room, in the order the polygons are built.
 *
 * @param bounds The six sides of the room, in the coordinates of the level.
 *
 * @returns The frame of every face.
 */
function faceFramesOf(bounds: RoomsBounds): RoomsFaceFrame[] {
  const { x0, x1, yFloor, yCeil, z0, z1 } = bounds
  const width = x1 - x0
  const depth = z1 - z0
  const height = yFloor - yCeil
  const up: ArxVector3 = { x: 0, y: -1, z: 0 }
  const east: ArxVector3 = { x: 1, y: 0, z: 0 }
  const north: ArxVector3 = { x: 0, y: 0, z: 1 }

  return [
    {
      face: 'floor',
      normal: { x: 0, y: -1, z: 0 },
      corner: { x: x0, y: yFloor, z: z0 },
      uAxis: east,
      vAxis: north,
      uSize: width,
      vSize: depth,
      windUFirst: true,
    },
    {
      face: 'north',
      normal: { x: 0, y: 0, z: -1 },
      corner: { x: x0, y: yFloor, z: z1 },
      uAxis: east,
      vAxis: up,
      uSize: width,
      vSize: height,
      windUFirst: true,
    },
    {
      face: 'east',
      normal: { x: -1, y: 0, z: 0 },
      corner: { x: x1, y: yFloor, z: z0 },
      uAxis: north,
      vAxis: up,
      uSize: depth,
      vSize: height,
      windUFirst: false,
    },
    {
      face: 'south',
      normal: { x: 0, y: 0, z: 1 },
      corner: { x: x0, y: yFloor, z: z0 },
      uAxis: east,
      vAxis: up,
      uSize: width,
      vSize: height,
      windUFirst: false,
    },
    {
      face: 'west',
      normal: { x: 1, y: 0, z: 0 },
      corner: { x: x0, y: yFloor, z: z0 },
      uAxis: north,
      vAxis: up,
      uSize: depth,
      vSize: height,
      windUFirst: true,
    },
    {
      face: 'ceiling',
      normal: { x: 0, y: 1, z: 0 },
      corner: { x: x0, y: yCeil, z: z0 },
      uAxis: east,
      vAxis: north,
      uSize: width,
      vSize: depth,
      windUFirst: false,
    },
  ]
}

/**
 * Copies the place of a cursor or a room.
 *
 * @param position The place to copy.
 *
 * @returns A copy of it, so a saved state does not follow the moves of the cursor.
 */
function copyPositionOf(position: ArxVector3): ArxVector3 {
  return { x: position.x, y: position.y, z: position.z }
}

/**
 * Copies the size of a cursor or a room.
 *
 * @param size The size to copy.
 *
 * @returns A copy of it, so a saved state does not follow the moves of the cursor.
 */
function copySizeOf(size: RoomsSize): RoomsSize {
  return { x: size.x, y: size.y, z: size.z }
}

/**
 * Applies a `cursor` operation of a source: keeps the state of the cursor, or goes back to a kept one.
 *
 * @param operation The operation to apply.
 * @param cursor The cursor to move or to keep.
 * @param saves The kept states, by the name of the source.
 * @param state The state the operations work on: the room of the light, and the room of the next operation.
 *
 * @returns The state the operations work on after the save or the restore.
 */
function applyCursorOf(
  operation: RoomsOperation & { readonly type: 'cursor' },
  cursor: RoomsCursor,
  saves: Map<string, RoomsCursorSave>,
  state: RoomsCursorState,
): RoomsCursorState {
  const { placed, lastSolidIndex, lastRoom } = state

  if (operation.action === 'save') {
    let savedPlaced: RoomsPlacedRoom | undefined

    if (placed !== undefined) {
      savedPlaced = { size: copySizeOf(placed.size), position: copyPositionOf(placed.position) }
    }

    saves.set(operation.name, {
      cursor: { position: copyPositionOf(cursor.position), previousSize: copySizeOf(cursor.previousSize) },
      placed: savedPlaced,
      lastSolidIndex,
      lastRoom,
    })

    return { placed, lastSolidIndex, lastRoom }
  }

  const save = saves.get(operation.name)

  if (save === undefined) {
    return { placed, lastSolidIndex, lastRoom }
  }

  cursor.position = copyPositionOf(save.cursor.position)
  cursor.previousSize = copySizeOf(save.cursor.previousSize)

  if (save.placed === undefined) {
    return { placed: undefined, lastSolidIndex: save.lastSolidIndex, lastRoom: save.lastRoom }
  }

  return {
    placed: { size: copySizeOf(save.placed.size), position: copyPositionOf(save.placed.position) },
    lastSolidIndex: save.lastSolidIndex,
    lastRoom: save.lastRoom,
  }
}

/**
 * Moves a coordinate of the cursor along one of the two horizontal axes.
 *
 * @param position The coordinate to move.
 * @param previous The size of the previous room along the axis.
 * @param next The size of the room that is coming.
 * @param signs The alignment of the source.
 *
 * @returns The coordinate of the room.
 */
function alignedSideOf(position: number, previous: number, next: number, signs: string): number {
  const halfPrevious = previous / 2
  const halfNext = next / 2

  if (signs === '++') {
    return position + halfPrevious + halfNext
  }

  if (signs === '+') {
    return position + halfPrevious - halfNext
  }

  if (signs === '-') {
    return position - halfPrevious + halfNext
  }

  if (signs === '--') {
    return position - halfPrevious - halfNext
  }

  return position
}

/**
 * Moves the floor of the cursor along the vertical axis.
 *
 * @param position The floor of the cursor.
 * @param previous The height of the previous room.
 * @param next The height of the room that is coming.
 * @param signs The alignment of the source.
 *
 * @returns The floor of the room.
 */
function alignedYOf(position: number, previous: number, next: number, signs: string): number {
  const halfPrevious = previous / 2
  const halfNext = next / 2

  if (signs === '++') {
    return position - previous
  }

  if (signs === '+') {
    return position - previous + next
  }

  if (signs === '') {
    return position - halfPrevious + halfNext
  }

  if (signs === '--') {
    return position + next
  }

  return position
}

/**
 * Places the cursor of the source for a room, by the alignments of the room.
 *
 * @remarks
 * The alignments are the ones of the old format, and the two axes behave differently. On `x` and `z`, `++` puts the room
 * beside the previous one (their sides touch), `+` moves it until the two far sides meet, the empty alignment centres it,
 * `-` lines the two near sides up and `--` puts it on the other side. On `y`, `++` puts the floor of the room under the
 * ceiling of the previous one, `--` puts its ceiling under the floor of the previous one, and the rest steps by a share of
 * the two heights.
 *
 * @param cursor The cursor to move.
 * @param size The size of the room that is coming.
 * @param alignments The alignments of the room.
 */
function alignCursor(cursor: RoomsCursor, size: RoomsSize, alignments: readonly RoomsAlignment[]): void {
  for (const alignment of alignments) {
    const axis = alignment.charAt(0) as 'x' | 'y' | 'z'
    const signs = alignment.slice(1)

    if (axis === 'y') {
      cursor.position.y = alignedYOf(cursor.position.y, cursor.previousSize.y, size.y, signs)
    } else {
      cursor.position[axis] = alignedSideOf(cursor.position[axis], cursor.previousSize[axis], size[axis], signs)
    }
  }
}

/**
 * Builds the light of a room.
 *
 * @param room The room the light hangs in.
 * @param brightness The brightness of the source: `1` without one, `0.5` for `dim`, a share for a percentage.
 *
 * @returns The light, with its place relative to the scene position of the level.
 */
function lightOf(room: RoomsPlacedRoom, brightness: number): ArxLight {
  const { size } = room
  const radius = Math.max(size.x, size.y, size.z)
  const halfHeight = size.y / 2

  return {
    position: {
      x: room.position.x,
      y: room.position.y - halfHeight,
      z: room.position.z,
    },
    color: { ...DEFAULT_LIGHT_COLOR },
    fallStart: DEFAULT_LIGHT_FALL_START,
    fallEnd: radius,
    intensity: brightness,
    exFlicker: { r: 0, g: 0, b: 0, a: 255 },
    exRadius: 0,
    exFrequency: 0,
    exSize: 0,
    exSpeed: 0,
    exFlareSize: 0,
    flags: ArxLightFlags.None,
  }
}

/**
 * The parts a room of a source is built with: how its faces are cut, and the texture containers of the level.
 */
type RoomsRoomShape = {
  /**
   * The side of the square a face is cut into.
   */
  readonly tileSize: number
  /**
   * Whether the texture coordinates of a tiled face start over on every square.
   */
  readonly tiledUvs: 'continuous' | 'per-square'
  /**
   * The texture containers of the level, by the name of the file.
   */
  readonly containers: Map<string, number>
  /**
   * The texture a face the definition leaves out gets, when the box is closed for the CSG.
   *
   * @remarks
   * A cut of a room is a brush of the CSG, and the brush has to be closed: the faces the definition leaves out are
   * filled. The filled faces of a **cut** are the surfaces the author sees (the side walls the definition did not
   * name), so they take the missing texture (2026-12-07). The brush of a **room** is closed with the same texture, but
   * the union drops those faces from its result, so the room takes a texture its definition already names: the level
   * does not carry a texture it does not show (2026-12-08).
   */
  readonly fillTexture?: RoomsTexture
}

/**
 * Reads the six sides of a box, in the coordinates of the level.
 *
 * @param position The middle of the box on the floor.
 * @param size The size of the box.
 * @param origin The place the `0/0/0` of the source stands at in the level.
 *
 * @returns The bounds of the box.
 */
function boundsOf(position: ArxVector3, size: RoomsSize, origin: ArxVector3): RoomsBounds {
  const halfWidth = size.x / 2
  const halfDepth = size.z / 2

  return {
    x0: position.x - halfWidth + origin.x,
    x1: position.x + halfWidth + origin.x,
    yFloor: position.y + origin.y,
    yCeil: position.y - size.y + origin.y,
    z0: position.z - halfDepth + origin.z,
    z1: position.z + halfDepth + origin.z,
  }
}

/**
 * Reads the definition a room or a cut names.
 *
 * @param name The name the source wrote.
 * @param document The document of the source.
 *
 * @returns The definition, or `undefined` when the source does not have it.
 */
function definitionOf(name: string, document: RoomsDocument): RoomsDefinition | undefined {
  const definition = document.definitions.get(name)

  if (definition === undefined && name === 'default') {
    return DEFAULT_DEFINITION
  }

  return definition
}

/**
 * Reads the id of a texture container, adding it to the level when it does not have it yet.
 *
 * @param containers The map of the texture containers of the level, by the name of the file.
 * @param filename The name of the texture, relative to the textures of the game.
 *
 * @returns The id the level knows the file by, a new one when it did not have it.
 */
function textureContainerIdOf(containers: Map<string, number>, filename: string): number {
  let id = containers.get(filename)

  if (id === undefined) {
    id = containers.size + 1
    containers.set(filename, id)
  }

  return id
}

/**
 * The faces of a box of a definition, and the ones the definition leaves out.
 */
type RoomsBoxFaces = {
  /**
   * Every face of the box, in the order of the builder: the ones the definition names, and the ones it leaves out (the
   * missing texture).
   */
  readonly polygons: ArxPolygon[]
  /**
   * The faces the definition leaves out.
   *
   * @remarks
   * A face the definition does not name (`off`) has no polygon in the level, which is what makes the flat plane of the
   * editor. The CSG needs a closed solid, so the brush of a room is closed with the missing texture, and the filled
   * faces are named here: the union drops them from its result (2026-12-08, the closed brush of an open room).
   */
  readonly filled: ReadonlySet<ArxPolygon>
}

/**
 * Builds the faces of a box of a definition, and names the ones the definition leaves out.
 *
 * @remarks
 * A cut of a room is a brush of the CSG, and the brush has to be closed: this fills a face the definition leaves out
 * with the missing texture, so the library sees a solid. The top and the bottom of a cut are dropped from the result
 * anyway (they are the floor and the ceiling of the room), but the side walls of a cut are the surfaces the author
 * sees, so a cut definition has to name its walls.
 *
 * @param bounds The six sides of the box.
 * @param definition The definition of its faces.
 * @param room The room the faces belong to.
 * @param shape How the faces are cut, and where their textures go.
 *
 * @returns The faces of the box, and the ones the definition leaves out.
 */
function boxFacesOf(
  bounds: RoomsBounds,
  definition: RoomsDefinition,
  room: number,
  shape: RoomsRoomShape,
): RoomsBoxFaces {
  const polygons: ArxPolygon[] = []
  const filled = new Set<ArxPolygon>()

  for (const frame of faceFramesOf(bounds)) {
    const named = definition.faces.get(frame.face)
    const texture = named ?? shape.fillTexture ?? DEFAULT_ROOMS_TEXTURE
    const textureContainerId = textureContainerIdOf(shape.containers, texture.filename)
    const faces = facePolygonsOf(frame, texture, {
      textureContainerId,
      room,
      tileSize: shape.tileSize,
      tiledUvs: shape.tiledUvs,
    })

    for (const polygon of faces) {
      polygons.push(polygon)

      if (named === undefined) {
        filled.add(polygon)
      }
    }
  }

  return { polygons, filled }
}

/**
 * The axis of the plane of a face of a room.
 */
const FACE_AXES: Record<RoomsFace, 'x' | 'y' | 'z'> = {
  floor: 'y',
  ceiling: 'y',
  north: 'z',
  south: 'z',
  east: 'x',
  west: 'x',
}

/**
 * The side of the box a face of a room stands on.
 *
 * @remarks
 * The air of the room is inside the box, so the floor is the side of the larger `y` (the game's `y` grows downward) and
 * the ceiling the smaller one. The walls follow the names of the compass: the north is the larger `z`, the east the
 * larger `x`.
 */
const FACE_SIDES: Record<RoomsFace, 'min' | 'max'> = {
  floor: 'max',
  ceiling: 'min',
  north: 'max',
  south: 'min',
  east: 'max',
  west: 'min',
}

/**
 * The room, the shape and the drawing of the faces of a box.
 */
type BoxSurfacePlace = {
  readonly room: number
  readonly shape: RoomsRoomShape
  readonly missingDrawn: boolean
}

/**
 * Builds the six faces of a box as the surface of a level reads them.
 *
 * @remarks
 * The surface of a level is built from the boxes of the source, not from the polygons a face is cut into: a face of the
 * box carries the frame of the face (the corner, the two axes and their sizes) and its texture, and the pieces of the
 * surface read the part of the face they cover from it (TODO 436). The `missingDrawn` says what a face the definition
 * leaves out is: a room keeps it out of the level (a face of the brush that closes it for the air), while a cut draws it
 * with the missing texture, because the plug of a cut has to be closed.
 *
 * @param bounds The six sides of the box.
 * @param definition The definition of its faces.
 * @param place The room, the shape and whether a face the definition leaves out is a surface of the level.
 *
 * @returns The six faces of the box, in the order of the builder.
 */
function boxSurfaceOf(bounds: RoomsBounds, definition: RoomsDefinition, place: BoxSurfacePlace): SliceFace[] {
  const faces: SliceFace[] = []

  for (const frame of faceFramesOf(bounds)) {
    const named = definition.faces.get(frame.face)
    const texture = named ?? place.shape.fillTexture ?? DEFAULT_ROOMS_TEXTURE
    const factors = uvFactorsOf(texture, frame.uSize, frame.vSize)

    faces.push({
      axis: FACE_AXES[frame.face],
      side: FACE_SIDES[frame.face],
      room: place.room,
      drawn: named !== undefined || place.missingDrawn,
      filename: texture.filename,
      corner: frame.corner,
      uAxis: frame.uAxis,
      vAxis: frame.vAxis,
      uSize: frame.uSize,
      vSize: frame.vSize,
      uFactor: factors.u,
      vFactor: factors.v,
      stretched: texture.fitX && texture.fitY,
      windUFirst: frame.windUFirst,
    })
  }

  return faces
}

/**
 * One part of the range of a face, in the grid the face is cut into.
 */
type RoomsCellRange = {
  readonly start: number
  readonly end: number
  /**
   * The start of the grid cell of the face the part stands in: the base of its texture coordinates when the face starts
   * them over on every square.
   */
  readonly base: number
}

/**
 * Reads the parts of the grid of a face a range of it covers.
 *
 * @remarks
 * A face is cut into squares of the tile size, and a piece of the surface is a range of the face: the squares of the
 * grid that fall into the range, cut at its ends. The grid is the one of the whole face, so the texture of a piece stays
 * on the place of the face it covers, and a piece that starts in the middle of a square keeps the coordinates of that
 * square.
 *
 * @param size The size of the face along the axis.
 * @param from The start of the range along the axis.
 * @param to The end of the range along the axis.
 * @param tileSize The side of a square of the face.
 *
 * @returns The parts of the squares, in the order of the face.
 */
function cellRangesOf(size: number, from: number, to: number, tileSize: number): RoomsCellRange[] {
  const count = Math.max(1, Math.ceil(size / tileSize))
  const step = size / count
  const low = Math.max(0, Math.min(from, to))
  const high = Math.min(size, Math.max(from, to))
  const ranges: RoomsCellRange[] = []

  for (let at = 0; at < count; at = at + 1) {
    const start = at * step
    const end = start + step
    const partStart = Math.max(start, low)
    const partEnd = Math.min(end, high)

    if (partEnd - partStart > 1e-6) {
      ranges.push({ start: partStart, end: partEnd, base: start })
    }
  }

  return ranges
}

/**
 * How the pieces of the surface are cut into squares, and where their textures go.
 */
type RoomsPieceParts = {
  readonly tileSize: number
  readonly tiledUvs: 'continuous' | 'per-square'
  readonly containers: Map<string, number>
}

/**
 * Builds the polygon of a whole piece before the tile grid cuts it.
 *
 * @remarks
 * The model face is the rectangle of the piece as one quad. It carries the texture of the piece, its room and its flags,
 * and the uv of the face over the whole rectangle: the tiled texture repeats on the face the way the baked squares do.
 * The piece is not repaired for T-junctions or cut into tiles here: that is the work of the bake.
 *
 * @param piece The piece of the surface.
 * @param parts How the faces are cut, and where their textures go.
 *
 * @returns The polygon of the piece.
 */
function modelPolygonOf(piece: SlicePiece, parts: RoomsPieceParts): ArxPolygon {
  const { face } = piece
  const frame: RoomsFrame = {
    corner: face.corner,
    uAxis: face.uAxis,
    vAxis: face.vAxis,
    windUFirst: face.windUFirst,
  }
  const factors: RoomsUvFactors = { u: face.uFactor, v: face.vFactor }
  const textureContainerId = textureContainerIdOf(parts.containers, face.filename)
  let flags = ArxPolygonFlags.Quad | ArxPolygonFlags.Tiled

  if (face.stretched) {
    flags = ArxPolygonFlags.Quad
  }

  const corners = cornersOf(frame, { u0: piece.u0, v0: piece.v0, u1: piece.u1, v1: piece.v1 })

  return {
    vertices: verticesOf(corners, factors),
    textureContainerId,
    norm: piece.normal,
    norm2: piece.normal,
    normals: [piece.normal, piece.normal, piece.normal, piece.normal],
    transval: 0,
    area: (piece.u1 - piece.u0) * (piece.v1 - piece.v0),
    flags,
    room: piece.room,
  }
}

/**
 * Builds the polygons of a piece of the surface of a level.
 *
 * @remarks
 * A piece is a rectangle of a face, and the builder cuts it into the squares of the face: the texture of a tiled face
 * repeats on every hundred units of the game, whatever the size of the squares, and a face that stretches its texture
 * over itself keeps the part of the picture its piece covers. The normal of the polygons is the one of the piece, which
 * points into the air of the level.
 *
 * @param piece The piece of the surface.
 * @param parts How the faces are cut, and where their textures go.
 *
 * @returns The polygons of the piece, in the order of the squares.
 */
function piecePolygonsOf(piece: SlicePiece, parts: RoomsPieceParts): ArxPolygon[] {
  const { face } = piece
  const frame: RoomsFrame = {
    corner: face.corner,
    uAxis: face.uAxis,
    vAxis: face.vAxis,
    windUFirst: face.windUFirst,
  }
  const factors: RoomsUvFactors = { u: face.uFactor, v: face.vFactor }
  const textureContainerId = textureContainerIdOf(parts.containers, face.filename)
  let flags = ArxPolygonFlags.Quad | ArxPolygonFlags.Tiled

  if (face.stretched) {
    flags = ArxPolygonFlags.Quad
  }

  const polygons: ArxPolygon[] = []

  for (const u of cellRangesOf(face.uSize, piece.u0, piece.u1, parts.tileSize)) {
    for (const v of cellRangesOf(face.vSize, piece.v0, piece.v1, parts.tileSize)) {
      const corners = cornersOf(frame, { u0: u.start, v0: v.start, u1: u.end, v1: v.end })
      let baseU = 0
      let baseV = 0

      if (parts.tiledUvs === 'per-square' && !face.stretched) {
        baseU = u.base
        baseV = v.base
      }

      polygons.push({
        vertices: verticesOf(corners, factors, baseU, baseV),
        textureContainerId,
        norm: piece.normal,
        norm2: piece.normal,
        normals: [piece.normal, piece.normal, piece.normal, piece.normal],
        transval: 0,
        area: (u.end - u.start) * (v.end - v.start),
        flags,
        room: piece.room,
      })
    }
  }

  return polygons
}

/**
 * Reads the key of a room of a source: the parts the faces of the room and its brush are built from.
 *
 * @remarks
 * The brush of a room is the box of its placement closed with the faces of its definition: two rooms with the same key
 * build the same faces, and a group of the union with the same keys has the same faces. The key is what a build after an
 * edit compares, so a group of the source that an edit does not reach keeps the faces of the build before it instead of
 * the CSG (TODO 431, 2026-12-08).
 *
 * @param bounds The six sides of the box of the room.
 * @param room The number the faces of the room carry.
 * @param definition The definition of its faces, whose textures are what the faces are built with.
 * @param shape How the faces of the room are cut, which is the same for every room of the build.
 *
 * @returns The bounds, the number, the definition and the cut of the room as one text.
 */
function roomKeyOf(
  bounds: RoomsBounds,
  room: number,
  definition: RoomsDefinition,
  shape: Pick<RoomsRoomShape, 'tileSize' | 'tiledUvs'>,
): string {
  const sides = [bounds.x0, bounds.x1, bounds.yFloor, bounds.yCeil, bounds.z0, bounds.z1, room]

  return `${sides.join(',')};${shape.tileSize};${shape.tiledUvs};${definitionSignatureOf(definition)}`
}

/**
 * Tells whether the box of a cut shares a volume with the box of a room.
 *
 * @remarks
 * A room that only touches the cut with a side (or with the whole of one of its faces) is not cut: the subtraction of a
 * box from a room whose box does not overlap it leaves the room as it was, and the face the two share is still the one
 * of the room. The overlap is read from the boxes, which is what the cut of a source is placed on.
 *
 * @param cut The box of the cut.
 * @param room The box of the room.
 *
 * @returns True when the two boxes share a volume.
 */
function sharesVolumeOf(cut: RoomsBounds, room: RoomsBounds): boolean {
  const x = Math.min(cut.x1, room.x1) - Math.max(cut.x0, room.x0)
  const y = Math.min(cut.yFloor, room.yFloor) - Math.max(cut.yCeil, room.yCeil)
  const z = Math.min(cut.z1, room.z1) - Math.max(cut.z0, room.z0)

  return x > CUT_EPSILON && y > CUT_EPSILON && z > CUT_EPSILON
}

/**
 * The cut of a `room remove`: the box it takes out, and the rooms it goes through.
 */
type RoomsCut = {
  /**
   * The rooms of the level so far, in the order of the source.
   */
  readonly solids: RoomsSolid[]
  /**
   * The box of the cut.
   */
  readonly bounds: RoomsBounds
  /**
   * The definition of the faces of the cut.
   */
  readonly definition: RoomsDefinition
  /**
   * The room the source names: the one the cut is placed against, and the one it has to cut.
   */
  readonly targetIndex: number
  /**
   * The line of the `room remove`, for the message of a failure.
   */
  readonly line: number
  /**
   * How the faces of the cut are cut, and the texture containers of the level.
   */
  readonly shape: Pick<RoomsRoomShape, 'tileSize' | 'tiledUvs' | 'containers'>
}

/**
 * Reads the faces of a `room remove`, and the rooms the cut goes through.
 *
 * @remarks
 * The rooms of a source are the air of the level, and the plug a cut leaves is the piece the air lost: a cut that goes
 * through the wall of a narrow room and into the two rooms on its sides leaves one plug across the three, the length of
 * the box and not of the wall. The cut is a box of material, and the surface of the level is the air minus it, so the
 * build collects the cut and lets the surface builder subtract it (TODO 436); this function only reads the rooms the cut
 * takes the air of, and the faces the line made for the editor.
 *
 * A room the source did not name is cut only when its faces close a volume, so a plane the cut passes through stays as
 * it is; the room the source names has to be cuttable, and its line is the one the error names.
 *
 * @param cut The box of the cut, its definition and the rooms it can go through.
 *
 * @returns The faces of the cut, and the indices of the rooms it goes through, or `undefined` when the cut did not run.
 *
 * @throws When the room the source names is not a closed volume.
 */
function cutRoomsOf(
  cut: RoomsCut,
): { readonly polygons: readonly ArxPolygon[]; readonly through: readonly number[] } | undefined {
  const { solids, bounds, definition, targetIndex, line, shape } = cut
  const through: number[] = []
  let polygonsOfTarget: readonly ArxPolygon[] | undefined

  for (const [at, solid] of solids.entries()) {
    const named = at === targetIndex
    const [first] = solid.polygons

    if (!named && !sharesVolumeOf(bounds, solid.bounds)) {
      continue
    }

    if (!isClosedVolume(solid.polygons)) {
      if (named) {
        throw new CsgError(`The room remove at line ${line} can not cut the room: the room is not a closed volume.`)
      }

      continue
    }

    if (first === undefined) {
      continue
    }

    through.push(at)

    if (named) {
      // the faces of the cut belong to the room they cut, so a plug across three rooms has a piece in each of them
      // (2026-12-07, the owner)
      polygonsOfTarget = boxFacesOf(bounds, definition, first.room, shape).polygons
    }
  }

  if (polygonsOfTarget === undefined) {
    return undefined
  }

  return { polygons: polygonsOfTarget, through }
}

/**
 * What a `room remove` of a source works with.
 */
type RoomsRemove = {
  /**
   * The operation of the source, with its sizes and its alignments.
   */
  readonly operation: RoomsOperation & { readonly type: 'room-remove' }
  /**
   * The definition the source names, or `undefined` when it does not have it.
   */
  readonly definition: RoomsDefinition | undefined
  /**
   * The rooms of the level so far, in the order of the source.
   */
  readonly solids: RoomsSolid[]
  /**
   * The place of the cut, after the alignments moved the cursor.
   */
  readonly position: ArxVector3
  /**
   * The place the `0/0/0` of the source stands at in the level.
   */
  readonly origin: ArxVector3
  /**
   * The room the source names, and the room of its faces.
   */
  readonly lastRoom: number | undefined
  readonly lastSolidIndex: number | undefined
  /**
   * How the faces of the cut are cut, and the texture containers of the level.
   */
  readonly shape: Pick<RoomsRoomShape, 'tileSize' | 'tiledUvs' | 'containers'>
  /**
   * The place of the cut in the source: the tie-break of the faces of the surface, and the key of its planes.
   */
  readonly order: number
}

/**
 * The element a `room remove` made, and the cut the surface of the level reads.
 */
type RoomsCutLine = {
  readonly element: RoomsLineElement
  readonly cut: SliceCut
}

/**
 * Reads the element of a `room remove`, and the cut of the surface of the level.
 *
 * @param remove The operation, the level so far and the place of the cut.
 *
 * @returns The element of the line and the cut, or `undefined` when the cut did not run.
 *
 * @throws When the room the source names is not a closed volume.
 */
function removeElementOf(remove: RoomsRemove): RoomsCutLine | undefined {
  const { operation, definition, solids, position, origin, lastRoom, lastSolidIndex, shape, order } = remove

  if (definition === undefined || lastRoom === undefined || lastSolidIndex === undefined) {
    return undefined
  }

  const name = solids[lastSolidIndex]

  if (name === undefined) {
    return undefined
  }

  const bounds = boundsOf(position, operation.size, origin)
  const cut = cutRoomsOf({
    solids,
    bounds,
    definition,
    targetIndex: lastSolidIndex,
    line: operation.line,
    shape,
  })

  if (cut === undefined) {
    return undefined
  }

  return {
    element: { line: operation.line, type: 'cut', polygons: cut.polygons },
    cut: {
      bounds,
      room: lastRoom,
      faces: boxSurfaceOf(bounds, definition, { room: lastRoom, shape, missingDrawn: true }),
      signature: `cut:${operation.line},${bounds.x0},${bounds.x1},${bounds.yFloor},${bounds.yCeil},${bounds.z0},${bounds.z1},${definitionSignatureOf(definition)}`,
      through: cut.through,
      order,
    },
  }
}

/**
 * Numbers the corners of the faces of a level, in the order the palette bakes them.
 *
 * @remarks
 * Every corner of a face names a color of the LLF palette, in the order of the walk: the files of a level carry their
 * palette that way (the FTS writer numbers it by the corners), and the bake of the editor reads the index of a corner to
 * write its light. A builder that left every corner on the first color would flatten the light of the level into one
 * entry (2026-12-05, the live rebuild of the `.rooms` editor).
 *
 * A triangle is three colors: the fourth corner of the file repeats the first one, and neither the bake nor the game
 * reads a color for it. A step that gave it an index of its own left a hole in the palette, and the bake of the
 * realistic profile wrote a sparse array the paint crashed on (2026-12-07, the CSG triangles of the union).
 *
 * @param polygons The faces of the level, in the order they are built.
 */
function numberTheCornersOf(polygons: readonly ArxPolygon[]): void {
  let colorIndex = 0

  for (const polygon of polygons) {
    let count = 3

    if (isQuad(polygon)) {
      count = 4
    }

    for (let at = 0; at < count; at = at + 1) {
      polygon.vertices[at].llfColorIdx = colorIndex + at
    }

    if (count === 3) {
      polygon.vertices[3].llfColorIdx = colorIndex
    }

    colorIndex = colorIndex + count
  }
}

/**
 * Builds the polygons, the lights and the textures of a `.rooms` document.
 *
 * @remarks
 * The rooms are one box each: the floor, the four walls and the ceiling of a definition that names them, cut into squares.
 * A room without a wall keeps its side open, which is what the flat plane of the editor is. The polygons are placed
 * around the origin of the level (the game's map is 16000 units wide, and a level made from nothing starts in the middle
 * of it), while the lights stay relative to the scene position, the way the level stores them.
 *
 * The rooms are joined: a shared wall of two rooms that only touch is taken out by the naive union (both faces of the
 * same rectangle go), and two rooms that overlap are a real CSG union, so the wall between them and the floor under the
 * overlap do not stay (TODO 206). A `room remove` cuts a box out of the rooms the box passes through: the cut is a CSG
 * subtraction, and the four side walls of the box join the faces of the room they cut (the top and the bottom of the box
 * are the floor and the ceiling of the room, and they are left out). The box is placed against the room the source names
 * (the last one, or the one a `cursor restore` brought back), and every room whose box it overlaps loses the same piece,
 * so a cut through a wall is one plug across the rooms and not a separate one in each. The document has to be valid (the
 * parser resolves the definitions), and a room of it that names a definition the document does not have is left out.
 *
 * @param document The document to build.
 * @param options Where the level stands, and how its faces are cut.
 *
 * @returns The parts of the level.
 */
export function buildRoomsLevel(document: RoomsDocument, options: RoomsLevelOptions): RoomsLevel {
  const { origin } = options
  const tileSize = document.tileSize ?? options.tileSize ?? DEFAULT_TILE_SIZE
  const tiledUvs = options.tiledUvs ?? 'continuous'
  // every `room add` is a room of its own: the source places the boxes, and the FTS rooms follow the order of the source
  let roomNumber = options.firstRoom ?? FIRST_ROOM
  const solids: RoomsSolid[] = []
  const rooms: SliceRoom[] = []
  const cuts: SliceCut[] = []
  const lights: ArxLight[] = []
  const containers = new Map<string, number>()
  const cursor: RoomsCursor = {
    position: { x: 0, y: 0, z: 0 },
    previousSize: { x: 0, y: 0, z: 0 },
  }
  const saves = new Map<string, RoomsCursorSave>()
  const elements: RoomsLineElement[] = []
  let placed: RoomsPlacedRoom | undefined
  // the room the next `room remove` cuts, and the room number its faces take: the cut does not step the number, and a
  // chain of cuts cuts the same room (2026-12-07, the owner)
  let lastSolidIndex: number | undefined
  let lastRoom: number | undefined

  for (const [order, operation] of document.operations.entries()) {
    if (operation.type === 'light') {
      if (placed !== undefined) {
        lights.push(lightOf(placed, operation.brightness))
        elements.push({ line: operation.line, type: 'light', light: lights.length - 1 })
      }

      continue
    }

    if (operation.type === 'cursor') {
      const state = applyCursorOf(operation, cursor, saves, { placed, lastSolidIndex, lastRoom })

      placed = state.placed
      lastSolidIndex = state.lastSolidIndex
      lastRoom = state.lastRoom

      continue
    }

    if (operation.type === 'cursor-move') {
      // the cursor steps by the offsets, and the room it came from stays the one the next room is aligned to: the state
      // of the phantom is the size of the previous room, the way the old generator described the feature (#27)
      const { offset } = operation

      cursor.position.x = cursor.position.x + offset.x
      cursor.position.y = cursor.position.y + offset.y
      cursor.position.z = cursor.position.z + offset.z

      continue
    }

    const definition = definitionOf(operation.definition, document)

    if (operation.type === 'room-remove') {
      const { size } = operation

      alignCursor(cursor, size, operation.alignments)

      const position = { ...cursor.position }
      const cut = removeElementOf({
        operation,
        definition,
        solids,
        position,
        origin,
        lastRoom,
        lastSolidIndex,
        shape: { tileSize, tiledUvs, containers },
        order,
      })

      if (cut !== undefined) {
        elements.push(cut.element)
        cuts.push(cut.cut)
      }

      cursor.previousSize = size
      placed = { size, position }

      continue
    }

    const room = roomNumber

    roomNumber = roomNumber + 1

    if (definition === undefined) {
      continue
    }

    alignCursor(cursor, operation.size, operation.alignments)

    const { size } = operation
    const position = { ...cursor.position }
    const bounds = boundsOf(position, size, origin)
    const faces = boxFacesOf(bounds, definition, room, {
      tileSize,
      tiledUvs,
      containers,
      fillTexture: definition.faces.values().next().value,
    })
    // the level shows the faces the definition names: the ones the brush is closed with are a volume for the CSG and
    // not a surface of it (2026-12-08)
    let roomPolygons = faces.polygons

    if (faces.filled.size > 0) {
      roomPolygons = faces.polygons.filter((polygon) => {
        return !faces.filled.has(polygon)
      })
    }

    if (roomPolygons.length > 0) {
      elements.push({ line: operation.line, type: 'room', room, polygons: roomPolygons })
      solids.push({ polygons: roomPolygons, bounds })
      rooms.push({
        bounds,
        room,
        faces: boxSurfaceOf(bounds, definition, {
          room,
          shape: { tileSize, tiledUvs, containers },
          missingDrawn: false,
        }),
        signature: roomKeyOf(bounds, room, definition, { tileSize, tiledUvs }),
        order,
      })
      lastSolidIndex = solids.length - 1
    } else {
      lastSolidIndex = undefined
    }

    lastRoom = room
    cursor.previousSize = size
    placed = { size, position }
  }

  // the rooms that only touch keep the naive union (the two faces of a shared wall go), and the ones that overlap go
  // through the CSG, so the wall between them and the floor under the overlap do not stay (2026-12-07, TODO 206)
  // the surface of the level: the air of the rooms minus the cuts, read plane by plane (TODO 436)
  const surface = sliceRoomsOf(rooms, cuts, options.planes)
  const modelPolygons: ArxPolygon[] = []
  const surfacePolygons: ArxPolygon[] = []

  for (const piece of surface.pieces) {
    modelPolygons.push(modelPolygonOf(piece, { tileSize, tiledUvs, containers }))

    for (const polygon of piecePolygonsOf(piece, { tileSize, tiledUvs, containers })) {
      surfacePolygons.push(polygon)
    }
  }

  // a corner that stands on the edge of a piece of another plane is a T-junction: the edge is split there, so the edges
  // of the level pair up where the surface is closed (TODO 436)
  const polygons = withoutTJunctionsOf(surfacePolygons)

  numberTheCornersOf(polygons)

  // the textures the game has: the export leaves them to the data directory, whatever the editor could read of it
  const arxTextures = new Set<string>()

  for (const definition of document.definitions.values()) {
    for (const texture of definition.faces.values()) {
      if (texture.source === 'arx') {
        arxTextures.add(texture.filename)
      }
    }
  }

  return {
    modelPolygons,
    polygons,
    lights,
    textureContainers: [...containers].map(([filename, id]) => {
      return { id, filename }
    }),
    portals: portalsOfRooms(solids),
    elements,
    planes: surface.planes,
    arxTextures,
  }
}
