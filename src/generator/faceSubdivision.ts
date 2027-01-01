import { ArxPolygonFlags, type ArxPolygon, type ArxVector3, type ArxVertex } from 'arx-convert/types'
import { getCellCoords, isQuad } from 'arx-convert/utils'
import { playerCollisionProblemFaceIndicesOf } from './playerCollision.ts'

/**
 * The side of the FTS cell a face has to fit into, in the units of the game.
 */
export const MAX_FACE_SIDE = 100

/**
 * The distance under which two values are one.
 */
const EPSILON = 1e-6

/**
 * How far a subdivided face is allowed to recurse. A face with a broken corner is left as it is rather than split
 * forever.
 */
const MAX_DEPTH = 32

/**
 * The 45 degrees of the right isosceles triangle that just fits the square's diagonal.
 */
const DIAGONAL_ANGLE = Math.PI / 4

/**
 * A point of the face, with its position, texture coordinate and corner normal.
 */
type Corner = {
  readonly vertex: ArxVertex
  readonly normal: ArxVector3
}

/**
 * One of the axes a face can be split along.
 */
type SplitAxis = 'x' | 'y' | 'z'

/**
 * The plane a face is split along.
 */
type SplitPlane = {
  readonly axis: SplitAxis
  readonly limit: number
}

/**
 * One side of an FTS cell boundary to clip a face to.
 */
type ClipOptions = {
  readonly axis: SplitAxis
  readonly limit: number
  readonly keepBelow: boolean
  readonly fallback: ArxVector3
}

/**
 * The distance between two positions.
 *
 * @param one The first position.
 * @param other The other position.
 *
 * @returns The length of the difference.
 */
function distanceOf(one: ArxVertex, other: ArxVertex): number {
  return Math.hypot(one.x - other.x, one.y - other.y, one.z - other.z)
}

/**
 * Reads the corners of a face without the unused fourth corner of a triangle.
 *
 * @param polygon The face to read.
 *
 * @returns Its three or four corners.
 */
function cornersOf(polygon: ArxPolygon): ArxVertex[] {
  if (isQuad(polygon)) {
    return polygon.vertices.slice(0, 4)
  }

  return polygon.vertices.slice(0, 3)
}

/**
 * The angle at a corner of a triangle, in radians.
 *
 * @param first The corner whose angle is read.
 * @param second One end of the angle.
 * @param third The other end.
 *
 * @returns The angle, or 0 for a degenerate corner.
 */
function angleAtOf(first: ArxVertex, second: ArxVertex, third: ArxVertex): number {
  const one = { x: second.x - first.x, y: second.y - first.y, z: second.z - first.z }
  const other = { x: third.x - first.x, y: third.y - first.y, z: third.z - first.z }
  const length = Math.hypot(one.x, one.y, one.z) * Math.hypot(other.x, other.y, other.z)

  if (length <= EPSILON) {
    return 0
  }

  const xx = one.x * other.x
  const yy = one.y * other.y
  const zz = one.z * other.z
  const dot = (xx + yy + zz) / length

  return Math.acos(Math.max(-1, Math.min(1, dot)))
}

/**
 * Tells whether a triangle fits into a square of a given side.
 *
 * @remarks
 * The triangle is inside a 100 by 100 square when every edge is at most the diagonal of the square, and an edge that
 * is exactly the diagonal is the diagonal of a right isosceles triangle: the two angles at its ends have to be 45
 * degrees. The old generator's `triangleFitsInto100Square` is the source of this test (TODO 208). The cell split of
 * the subdivision below is the rule that follows the FTS grid of Arx Libertatis; this test stays as the old
 * generator's heuristic for the callers that still ask for it.
 *
 * @param first The first corner.
 * @param second The second corner.
 * @param third The third corner.
 * @param side The length of one edge of the square.
 *
 * @returns True when the triangle fits; false when it may not.
 */
export function triangleFitsIntoSquareOf(
  first: ArxVertex,
  second: ArxVertex,
  third: ArxVertex,
  side = MAX_FACE_SIDE,
): boolean {
  const diagonal = side * Math.SQRT2
  const sides = [distanceOf(first, second), distanceOf(second, third), distanceOf(third, first)]

  if (
    sides.some((length) => {
      return length > diagonal + EPSILON
    })
  ) {
    return false
  }

  const angles = [angleAtOf(first, second, third), angleAtOf(second, third, first), angleAtOf(third, first, second)]

  for (const [index, length] of sides.entries()) {
    if (Math.abs(length - diagonal) > EPSILON) {
      continue
    }

    const next = (index + 1) % 3
    const angle = angles[index] ?? 0
    const nextAngle = angles[next] ?? 0

    if (Math.abs(angle - DIAGONAL_ANGLE) > EPSILON || Math.abs(nextAngle - DIAGONAL_ANGLE) > EPSILON) {
      return false
    }
  }

  return true
}

/**
 * Tells whether the corners of a face are in one FTS cell.
 *
 * @remarks
 * The FTS stores a polygon in one cell, the cell of the average of its first three corners (`getCellCoords` of
 * `arx-convert`). A face that reaches into another cell can be missed by the collision, because Arx Libertatis walks
 * the cells around the query (`CheckBackgroundInSphere`). The cell is read with `getCellCoords`; the upper edge of the
 * cell is included, because a face of exactly one hundred units can end on the grid line and still belongs to its
 * cell. A face that crosses a cell boundary is cut along the grid line until every piece is in one cell.
 *
 * @param polygon The face to test.
 *
 * @returns True when every corner of the face lies in the FTS cell of the face.
 */
export function isFaceInOneCellOf(polygon: ArxPolygon): boolean {
  const vertices = cornersOf(polygon)
  const [cellX, cellY] = getCellCoords(polygon.vertices)
  const xs = vertices.map((vertex) => {
    return vertex.x
  })
  const zs = vertices.map((vertex) => {
    return vertex.z
  })
  const leftEdge = cellX * MAX_FACE_SIDE
  const rightEdge = (cellX + 1) * MAX_FACE_SIDE
  const topEdge = cellY * MAX_FACE_SIDE
  const bottomEdge = (cellY + 1) * MAX_FACE_SIDE
  const left = leftEdge - EPSILON
  const right = rightEdge + EPSILON
  const top = topEdge - EPSILON
  const bottom = bottomEdge + EPSILON

  return Math.min(...xs) >= left && Math.max(...xs) <= right && Math.min(...zs) >= top && Math.max(...zs) <= bottom
}

/**
 * Tells whether a face is too large for the old generator's 100 by 100 rule.
 *
 * @remarks
 * A quad is two triangles, and both halves have to fit into the square: a triangle that fits alone can still belong to
 * a quad whose other half does not. The same rule the old generator's `Polygon.isTooLarge` used (TODO 208). The
 * generic subdivision itself now follows the FTS cell grid; this helper remains for the callers of the old heuristic.
 *
 * @param polygon The face to test.
 *
 * @returns True when the face has to be subdivided.
 */
export function isFaceTooLargeOf(polygon: ArxPolygon): boolean {
  const [first, second, third, fourth] = polygon.vertices

  if (first === undefined || second === undefined || third === undefined) {
    return false
  }

  if (!triangleFitsIntoSquareOf(first, second, third)) {
    return true
  }

  if (fourth !== undefined && isQuad(polygon)) {
    return !triangleFitsIntoSquareOf(second, third, fourth)
  }

  return false
}

/**
 * Copies a corner into a new vertex and normal.
 *
 * @param corner The corner to copy.
 *
 * @returns A plain copy, so a step that numbers the corners can not write over another face's corner.
 */
function copyOf(corner: Corner): { readonly vertex: ArxVertex; readonly normal: ArxVector3 } {
  return { vertex: { ...corner.vertex }, normal: { ...corner.normal } }
}

/**
 * The area of a triangle.
 *
 * @param first The first corner.
 * @param second The second corner.
 * @param third The third corner.
 *
 * @returns The surface covered by its three corners.
 */
function triangleAreaOf(first: ArxVertex, second: ArxVertex, third: ArxVertex): number {
  const one = { x: second.x - first.x, y: second.y - first.y, z: second.z - first.z }
  const other = { x: third.x - first.x, y: third.y - first.y, z: third.z - first.z }
  const yz = one.y * other.z
  const zy = one.z * other.y
  const zx = one.z * other.x
  const xz = one.x * other.z
  const xy = one.x * other.y
  const yx = one.y * other.x
  const cross = { x: yz - zy, y: zx - xz, z: xy - yx }

  return Math.hypot(cross.x, cross.y, cross.z) / 2
}

/**
 * The area of a face.
 *
 * @param corners The corners of the face in the order of the FTS.
 * @param quad Whether the face is a quad.
 *
 * @returns The area of its one or two triangles.
 */
function areaOf(corners: readonly Corner[], quad: boolean): number {
  const first = corners[0]?.vertex
  const second = corners[1]?.vertex
  const third = corners[2]?.vertex
  const fourth = corners[3]?.vertex

  if (first === undefined || second === undefined || third === undefined) {
    return 0
  }

  let area = triangleAreaOf(first, second, third)

  if (quad && fourth !== undefined) {
    area = area + triangleAreaOf(third, second, fourth)
  }

  return area
}

/**
 * Builds a face from its corners, keeping the texture, the room, the flags and the blend of the source.
 *
 * @param polygon The source face.
 * @param corners The corners of the new face, in the order of the FTS.
 * @param quad Whether the new face is a quad.
 * @returns The new face.
 *
 * @throws When the face has fewer than three corners.
 */
function faceOf(polygon: ArxPolygon, corners: readonly Corner[], quad: boolean): ArxPolygon {
  const copied = corners.map(copyOf)
  const [first, second, third, fourth] = copied

  if (first === undefined || second === undefined || third === undefined) {
    throw new TypeError('A face of the subdivision has no corners.')
  }

  let last = third
  let { flags } = polygon

  if (quad && fourth !== undefined) {
    last = fourth
    flags = polygon.flags | ArxPolygonFlags.Quad
  }

  return {
    vertices: [first.vertex, second.vertex, third.vertex, { ...last.vertex }],
    textureContainerId: polygon.textureContainerId,
    norm: { ...first.normal },
    norm2: { ...third.normal },
    normals: [first.normal, second.normal, third.normal, last.normal],
    transval: polygon.transval,
    area: areaOf(corners, quad),
    flags,
    room: polygon.room,
  }
}

/**
 * Reads the corners of a face in the order its perimeter runs.
 *
 * @remarks
 * The FTS stores a quad in a Z order (`a, b, c, d`); its boundary runs `a, b, d, c`, and the split and the clipping
 * work on that boundary. A triangle is already in the order of its boundary.
 *
 * @param polygon The face to read.
 *
 * @returns Its corners and corner normals in perimeter order.
 */
function perimeterCornersOf(polygon: ArxPolygon): Corner[] {
  const normals = polygon.normals ?? [polygon.norm, polygon.norm, polygon.norm, polygon.norm2]
  const [first, second, third, fourth] = polygon.vertices

  if (first === undefined || second === undefined || third === undefined) {
    return []
  }

  function corner(vertex: ArxVertex, index: number): Corner {
    return { vertex, normal: normals[index] ?? polygon.norm }
  }

  if (fourth !== undefined && isQuad(polygon)) {
    return [corner(first, 0), corner(second, 1), corner(fourth, 3), corner(third, 2)]
  }

  return [corner(first, 0), corner(second, 1), corner(third, 2)]
}

/**
 * The corner at a share of an edge, with the interpolated texture coordinate and normal.
 *
 * @param one The first corner of the edge.
 * @param other The other end of the edge.
 * @param share The position along the edge, from 0 to 1.
 * @param fallback The normal to use when the two corner normals cancel out.
 *
 * @returns The corner at the share.
 */
function cornerAtOf(one: Corner, other: Corner, share: number, fallback: ArxVector3): Corner {
  const normalX = (other.normal.x - one.normal.x) * share
  const normalY = (other.normal.y - one.normal.y) * share
  const normalZ = (other.normal.z - one.normal.z) * share
  const normal = {
    x: one.normal.x + normalX,
    y: one.normal.y + normalY,
    z: one.normal.z + normalZ,
  }
  const length = Math.hypot(normal.x, normal.y, normal.z)
  let unit = fallback

  if (length > EPSILON) {
    unit = { x: normal.x / length, y: normal.y / length, z: normal.z / length }
  }

  const deltaX = (other.vertex.x - one.vertex.x) * share
  const deltaY = (other.vertex.y - one.vertex.y) * share
  const deltaZ = (other.vertex.z - one.vertex.z) * share
  const deltaU = (other.vertex.u - one.vertex.u) * share
  const deltaV = (other.vertex.v - one.vertex.v) * share

  return {
    vertex: {
      x: one.vertex.x + deltaX,
      y: one.vertex.y + deltaY,
      z: one.vertex.z + deltaZ,
      u: one.vertex.u + deltaU,
      v: one.vertex.v + deltaV,
      llfColorIdx: one.vertex.llfColorIdx,
    },
    normal: unit,
  }
}

/**
 * Removes the consecutive duplicate corners a clip can leave on a boundary.
 *
 * @param corners The corners to clean.
 *
 * @returns The corners without the repeated places.
 */
function cleanCornersOf(corners: readonly Corner[]): Corner[] {
  const cleaned: Corner[] = []

  for (const corner of corners) {
    const last = cleaned.at(-1)

    if (last !== undefined && distanceOf(last.vertex, corner.vertex) <= EPSILON) {
      continue
    }

    cleaned.push(corner)
  }

  const first = cleaned[0]
  const last = cleaned.at(-1)

  if (
    first !== undefined &&
    last !== undefined &&
    cleaned.length > 1 &&
    distanceOf(first.vertex, last.vertex) <= EPSILON
  ) {
    cleaned.pop()
  }

  return cleaned
}

/**
 * Clips a convex face to one side of an FTS cell boundary.
 *
 * @param corners The corners of the face, in perimeter order.
 * @param options The side of the boundary to keep, and the fallback normal at an intersection.
 *
 * @returns The corners of the kept side, in perimeter order.
 */
function clipCornersOf(corners: readonly Corner[], options: ClipOptions): Corner[] {
  const { axis, limit, keepBelow, fallback } = options
  const kept: Corner[] = []

  function coordinateOf(corner: Corner): number {
    if (axis === 'x') {
      return corner.vertex.x
    }

    if (axis === 'y') {
      return corner.vertex.y
    }

    return corner.vertex.z
  }

  function insideOf(corner: Corner): boolean {
    const coordinate = coordinateOf(corner)

    if (keepBelow) {
      return coordinate <= limit + EPSILON
    }

    return coordinate >= limit - EPSILON
  }

  for (const [index, current] of corners.entries()) {
    const next = corners[(index + 1) % corners.length]

    if (next === undefined) {
      continue
    }

    const currentInside = insideOf(current)
    const nextInside = insideOf(next)

    if (currentInside && nextInside) {
      kept.push(next)
      continue
    }

    if (currentInside && !nextInside) {
      const difference = coordinateOf(next) - coordinateOf(current)
      let share = 0

      if (Math.abs(difference) > EPSILON) {
        share = (limit - coordinateOf(current)) / difference
      }

      kept.push(cornerAtOf(current, next, share, fallback))
      continue
    }

    if (!currentInside && nextInside) {
      const difference = coordinateOf(next) - coordinateOf(current)
      let share = 0

      if (Math.abs(difference) > EPSILON) {
        share = (limit - coordinateOf(current)) / difference
      }

      kept.push(cornerAtOf(current, next, share, fallback), next)
    }
  }

  return cleanCornersOf(kept)
}

/**
 * Builds the faces that take the place of a perimeter after a clip.
 *
 * @remarks
 * A clip of a quad can leave a pentagon: the FTS stores three or four corners only, so a pentagon becomes a fan of
 * triangles. A quad keeps its four corners in the Z order of the file.
 *
 * @param polygon The source face.
 * @param corners The clipped corners in perimeter order.
 *
 * @returns The faces that cover the clipped perimeter.
 */
function facesOfPerimeterOf(polygon: ArxPolygon, corners: readonly Corner[]): ArxPolygon[] {
  const cleaned = cleanCornersOf(corners)
  const first = cleaned[0]

  if (first === undefined || cleaned.length < 3) {
    return []
  }

  if (cleaned.length === 3) {
    return [faceOf(polygon, cleaned, false)]
  }

  if (cleaned.length === 4) {
    const [, second, third, fourth] = cleaned

    if (second === undefined || third === undefined || fourth === undefined) {
      return []
    }

    return [faceOf(polygon, [first, second, fourth, third], true)]
  }

  const faces: ArxPolygon[] = []

  for (let index = 1; index < cleaned.length - 1; index = index + 1) {
    const second = cleaned[index]
    const third = cleaned[index + 1]

    if (second === undefined || third === undefined) {
      continue
    }

    faces.push(faceOf(polygon, [first, second, third], false))
  }

  return faces
}

/**
 * Reads the FTS cell boundary a face has to be cut at.
 *
 * @remarks
 * The cell of the face is the one `getCellCoords` gives from its first three corners. When a corner reaches outside
 * that cell, the first boundary of the cell that the face crosses is the cut: the face continues on the other side
 * in the next cell. A face whose corners are all inside the cell has no boundary to cut at.
 *
 * @param polygon The face to read.
 *
 * @returns The cell plane, or `undefined` when the face has no corner outside its cell.
 */
function cellPlaneOf(polygon: ArxPolygon): SplitPlane | undefined {
  const vertices = cornersOf(polygon)
  const [cellX, cellY] = getCellCoords(polygon.vertices)
  const xs = vertices.map((vertex) => {
    return vertex.x
  })
  const zs = vertices.map((vertex) => {
    return vertex.z
  })
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minZ = Math.min(...zs)
  const maxZ = Math.max(...zs)
  const left = cellX * MAX_FACE_SIDE
  const right = (cellX + 1) * MAX_FACE_SIDE
  const top = cellY * MAX_FACE_SIDE
  const bottom = (cellY + 1) * MAX_FACE_SIDE

  if (minX < left - EPSILON && maxX > left + EPSILON) {
    return { axis: 'x', limit: left }
  }

  if (minX < right - EPSILON && maxX > right + EPSILON) {
    return { axis: 'x', limit: right }
  }

  if (minZ < top - EPSILON && maxZ > top + EPSILON) {
    return { axis: 'z', limit: top }
  }

  if (minZ < bottom - EPSILON && maxZ > bottom + EPSILON) {
    return { axis: 'z', limit: bottom }
  }

  return undefined
}

/**
 * Reads a plane through the middle of the longest side of a face's box.
 *
 * @param polygon The face to read.
 *
 * @returns The plane, or `undefined` for a degenerate face.
 */
function centerPlaneOf(polygon: ArxPolygon): SplitPlane | undefined {
  const vertices = cornersOf(polygon)

  if (vertices.length < 3) {
    return undefined
  }

  let minX = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  let minZ = Number.POSITIVE_INFINITY
  let maxZ = Number.NEGATIVE_INFINITY

  for (const vertex of vertices) {
    minX = Math.min(minX, vertex.x)
    maxX = Math.max(maxX, vertex.x)
    minY = Math.min(minY, vertex.y)
    maxY = Math.max(maxY, vertex.y)
    minZ = Math.min(minZ, vertex.z)
    maxZ = Math.max(maxZ, vertex.z)
  }

  const spans: ReadonlyArray<{ readonly axis: SplitAxis; readonly min: number; readonly max: number }> = [
    { axis: 'x', min: minX, max: maxX },
    { axis: 'y', min: minY, max: maxY },
    { axis: 'z', min: minZ, max: maxZ },
  ]
  let widest = spans[0]

  for (const span of spans) {
    if (widest === undefined || span.max - span.min > widest.max - widest.min) {
      widest = span
    }
  }

  if (widest === undefined || widest.max - widest.min <= EPSILON) {
    return undefined
  }

  return { axis: widest.axis, limit: (widest.min + widest.max) / 2 }
}

/**
 * Cuts a face along one plane.
 *
 * @param polygon The face to cut.
 * @param plane The plane to cut at.
 *
 * @returns The faces of the two sides, or an empty list when the plane does not cut through it.
 */
function piecesAtPlaneOf(polygon: ArxPolygon, plane: SplitPlane): ArxPolygon[] {
  const corners = perimeterCornersOf(polygon)
  const below = clipCornersOf(corners, {
    axis: plane.axis,
    limit: plane.limit,
    keepBelow: true,
    fallback: polygon.norm,
  })
  const above = clipCornersOf(corners, {
    axis: plane.axis,
    limit: plane.limit,
    keepBelow: false,
    fallback: polygon.norm,
  })

  if (below.length < 3 || above.length < 3) {
    return []
  }

  return [...facesOfPerimeterOf(polygon, below), ...facesOfPerimeterOf(polygon, above)]
}

/**
 * Cuts a face through the middle of its longest side.
 *
 * @param polygon The face to cut.
 *
 * @returns The two sides, or the face itself when it can not be cut.
 */
function splitPolygonAtCenterOf(polygon: ArxPolygon): ArxPolygon[] {
  const plane = centerPlaneOf(polygon)

  if (plane === undefined) {
    return [polygon]
  }

  const pieces = piecesAtPlaneOf(polygon, plane)

  if (pieces.length > 1) {
    return pieces
  }

  return [polygon]
}

/**
 * Subdivides a face along the cell boundaries of the FTS grid.
 *
 * @remarks
 * A face that is not in one cell is clipped at the first FTS cell boundary it crosses, into the side below and the
 * side above. A clip can leave a triangle or a quad; a pentagon becomes triangles. Every new face keeps the texture
 * container, the room, the flags, the blend and the interpolation of the uv and of the corner normals, and the
 * recursion stops when each piece is in one FTS cell (or at the depth guard of a broken face).
 *
 * @param polygon The face to subdivide.
 * @param depth How deep the recursion already is.
 *
 * @returns The face itself when it is in one cell, or the smaller faces that take its place.
 */
export function subdividePolygonOf(polygon: ArxPolygon, depth = 0): ArxPolygon[] {
  if (depth >= MAX_DEPTH || isFaceInOneCellOf(polygon)) {
    return [polygon]
  }

  const plane = cellPlaneOf(polygon)

  if (plane === undefined) {
    return [polygon]
  }

  const pieces = piecesAtPlaneOf(polygon, plane)
  const result: ArxPolygon[] = []

  if (pieces.length === 0) {
    return [polygon]
  }

  for (const piece of pieces) {
    result.push(...subdividePolygonOf(piece, depth + 1))
  }

  return result
}

/**
 * How many splitting passes the player collision probe gets before it leaves the remaining faces.
 */
const MAX_PROBLEM_SPLIT_PASSES = 8

/**
 * Subdivides the faces the player collision probe still misses.
 *
 * @remarks
 * A face is cut along the FTS cell boundaries when the player cylinder misses an interior point of it, and the probe
 * runs again on the pieces. A face that is already in one cell is left in place: the cell boundary can not split it,
 * and the player probe does not find such a face on the original levels. The cut does not move the geometry, so the
 * texture, the room, the flags and the lighting keep their meaning.
 *
 * @param polygons The faces to walk.
 *
 * @returns The faces in the same order, with every face the player cylinder misses replaced by its cell-aligned pieces.
 */
export function subdivideLargePolygonsOf(polygons: readonly ArxPolygon[]): ArxPolygon[] {
  let result = [...polygons]

  for (let pass = 0; pass < MAX_PROBLEM_SPLIT_PASSES; pass = pass + 1) {
    const problems = playerCollisionProblemFaceIndicesOf(result)

    if (problems.size === 0) {
      break
    }

    const next: ArxPolygon[] = []
    let changed = false

    for (const [index, polygon] of result.entries()) {
      if (!problems.has(index)) {
        next.push(polygon)
        continue
      }

      let pieces = subdividePolygonOf(polygon)

      if (pieces.length === 1) {
        pieces = splitPolygonAtCenterOf(polygon)
      }

      if (pieces.length === 1) {
        next.push(polygon)
        continue
      }

      next.push(...pieces)
      changed = true
    }

    if (!changed) {
      break
    }

    result = next
  }

  return result
}
