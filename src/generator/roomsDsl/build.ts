import {
  ArxLightFlags,
  ArxPolygonFlags,
  type ArxLight,
  type ArxPolygon,
  type ArxTextureContainer,
  type ArxVector3,
  type ArxVertex,
} from 'arx-convert/types'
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
import { uniteCoincidentFacesOf } from './union.ts'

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
   * The old format divides every face into squares of fifty units by default. A level that wants the faces of the old
   * generator (`createPlaneMesh`, a hundred units) passes the larger size, and the texture of a tiled face keeps its
   * size: the repeat of the texture is a hundred units, so it does not follow the cut.
   *
   * @default 50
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
   * texture of a hundred units covers four squares of fifty without a seam. `per-square` restarts them on every square,
   * which is how the levels of the game keep the uv of a face inside the texture: the editor clamps an edited coordinate
   * into `0..1`, so a face it edits has to keep its uv there. The blank level of the editor takes the second, and a level
   * built from a source of an author takes the first, the way its old file drew it.
   *
   * @default 'continuous'
   */
  readonly tiledUvs?: 'continuous' | 'per-square'
}

/**
 * The polygons, the lights and the textures of a level built from a `.rooms` document.
 */
export type RoomsLevel = {
  readonly polygons: readonly ArxPolygon[]
  readonly lights: readonly ArxLight[]
  readonly textureContainers: readonly ArxTextureContainer[]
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
 */
const DEFAULT_TILE_SIZE = 50

/**
 * The room the first room of a source goes into.
 *
 * @remarks
 * The FTS rooms of a level are numbered from 1, and the 0 stays empty: a source of one room goes into room 1.
 */
const FIRST_ROOM = 1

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
 * The state a `cursor save` keeps: the cursor, and the room the light of a `with light` hangs in.
 */
type RoomsCursorSave = {
  readonly cursor: RoomsCursor
  readonly placed: RoomsPlacedRoom | undefined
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
function cornerOf(frame: RoomsFaceFrame, u: number, v: number): RoomsCorner {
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
function cornersOf(frame: RoomsFaceFrame, square: RoomsSquare): readonly RoomsCorner[] {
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
 * @param placed The room a light would hang in.
 *
 * @returns The room a light hangs in after the operation.
 */
function applyCursorOf(
  operation: RoomsOperation & { readonly type: 'cursor' },
  cursor: RoomsCursor,
  saves: Map<string, RoomsCursorSave>,
  placed: RoomsPlacedRoom | undefined,
): RoomsPlacedRoom | undefined {
  if (operation.action === 'save') {
    let savedPlaced: RoomsPlacedRoom | undefined

    if (placed !== undefined) {
      savedPlaced = { size: copySizeOf(placed.size), position: copyPositionOf(placed.position) }
    }

    saves.set(operation.name, {
      cursor: { position: copyPositionOf(cursor.position), previousSize: copySizeOf(cursor.previousSize) },
      placed: savedPlaced,
    })

    return placed
  }

  const save = saves.get(operation.name)

  if (save === undefined) {
    return placed
  }

  cursor.position = copyPositionOf(save.cursor.position)
  cursor.previousSize = copySizeOf(save.cursor.previousSize)

  if (save.placed === undefined) {
    return undefined
  }

  return { size: copySizeOf(save.placed.size), position: copyPositionOf(save.placed.position) }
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
 * Builds the polygons, the lights and the textures of a `.rooms` document.
 *
 * @remarks
 * The rooms are one box each: the floor, the four walls and the ceiling of a definition that names them, cut into squares.
 * A room without a wall keeps its side open, which is what the flat plane of the editor is. The polygons are placed
 * around the origin of the level (the game's map is 16000 units wide, and a level made from nothing starts in the middle
 * of it), while the lights stay relative to the scene position, the way the level stores them.
 *
 * The rooms are **not** merged: a shared wall of two rooms stays in both, and a cut-out is a later round (TODO 5, the
 * CSG). The document has to be valid (the parser resolves the definitions), and a room of it that names a definition the
 * document does not have is left out.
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
  const polygons: ArxPolygon[] = []
  const lights: ArxLight[] = []
  const containers = new Map<string, number>()
  const cursor: RoomsCursor = {
    position: { x: 0, y: 0, z: 0 },
    previousSize: { x: 0, y: 0, z: 0 },
  }
  const saves = new Map<string, RoomsCursorSave>()
  let placed: RoomsPlacedRoom | undefined

  for (const operation of document.operations) {
    if (operation.type === 'light') {
      if (placed !== undefined) {
        lights.push(lightOf(placed, operation.brightness))
      }

      continue
    }

    if (operation.type === 'cursor') {
      placed = applyCursorOf(operation, cursor, saves, placed)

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

    const room = roomNumber

    roomNumber = roomNumber + 1

    let definition: RoomsDefinition | undefined = document.definitions.get(operation.definition)

    if (definition === undefined && operation.definition === 'default') {
      definition = DEFAULT_DEFINITION
    }

    if (definition === undefined) {
      continue
    }

    alignCursor(cursor, operation.size, operation.alignments)

    const { size } = operation
    const position = { ...cursor.position }
    const halfWidth = size.x / 2
    const halfDepth = size.z / 2
    const bounds: RoomsBounds = {
      x0: position.x - halfWidth + origin.x,
      x1: position.x + halfWidth + origin.x,
      yFloor: position.y + origin.y,
      yCeil: position.y - size.y + origin.y,
      z0: position.z - halfDepth + origin.z,
      z1: position.z + halfDepth + origin.z,
    }
    const frames = faceFramesOf(bounds)

    for (const frame of frames) {
      const texture = definition.faces.get(frame.face)

      if (texture === undefined) {
        continue
      }

      let textureContainerId = containers.get(texture.filename)

      if (textureContainerId === undefined) {
        textureContainerId = containers.size + 1
        containers.set(texture.filename, textureContainerId)
      }

      polygons.push(...facePolygonsOf(frame, texture, { textureContainerId, room, tileSize, tiledUvs }))
    }

    cursor.previousSize = size
    placed = { size, position }
  }

  // the shared walls of two rooms are one wall: the naive union takes both faces out, so the rooms open into each other
  // (2026-12-06, the owner; the real CSG comes with the big face)
  const united = uniteCoincidentFacesOf(polygons)

  // every corner of the level names a color of the LLF palette, in the order of the walk: the files of a level carry
  // their palette that way (the FTS writer numbers it by the corners), and the bake of the editor reads the index of a
  // corner to write its light. A builder that left every corner on the first color would flatten the light of the level
  // into one entry (2026-12-05, the live rebuild of the .rooms editor)
  let colorIndex = 0

  for (const polygon of united) {
    for (const vertex of polygon.vertices) {
      vertex.llfColorIdx = colorIndex
      colorIndex = colorIndex + 1
    }
  }

  return {
    polygons: united,
    lights,
    textureContainers: [...containers].map(([filename, id]) => {
      return { id, filename }
    }),
  }
}
