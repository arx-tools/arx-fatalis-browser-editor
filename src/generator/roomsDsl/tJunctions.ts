import { ArxPolygonFlags, type ArxPolygon, type ArxVertex, type ArxVector3 } from 'arx-convert/types'

/**
 * The places of the vertices are read at, rounded to a thousandth of the unit.
 *
 * @remarks
 * The corners of the pieces of a surface come from the grid of the planes, and two pieces that meet on a line may
 * compute the same place in different ways: the rounding makes the two a vertex of the same line, which is what the
 * repair of a T-junction is read from. A thousandth of a unit is far below what the game shows and the FTS keeps.
 */
const PLACE_PRECISION = 1000

/**
 * How far a place of a line has to be from the ends of an edge to be inside it.
 *
 * @remarks
 * The values of a line are rounded to the grid, so a place that is the end of the edge is within a rounding step of it:
 * this is the distance that tells the two apart.
 */
const INSIDE_DISTANCE = 1e-6

/**
 * One of the three axes of the level.
 */
type LineAxis = 'x' | 'y' | 'z'

/**
 * The two places that name an axis-aligned line.
 */
type LinePlace = {
  readonly first: number
  readonly second: number
}

/**
 * The places of the vertices of the level along one axis-aligned line.
 *
 * @remarks
 * Every edge of a piece of a surface runs along one of the axes, so the places a vertex of the level can stand on it are
 * the places of the line it lies on: the two coordinates that do not change name it, and the third one tells where on
 * the line the vertex stands. A vertex that stands inside an edge of another piece is a **T-junction**: the edge has to
 * be split there, or the two pieces do not meet along the same edges and the level is not a closed mesh (TODO 436).
 */
type Line = {
  readonly axis: LineAxis
  /**
   * The place of the line along the first axis that does not change.
   */
  readonly first: number
  /**
   * The place of the line along the second axis that does not change.
   */
  readonly second: number
  /**
   * The places of the vertices of the line along the axis that runs, from the smallest, without a repeat.
   */
  readonly values: number[]
}

/**
 * An edge of a piece, as the line it runs on and the two places it covers there.
 */
type LineEdge = {
  readonly axis: LineAxis
  readonly first: number
  readonly second: number
  readonly from: number
  readonly to: number
}

/**
 * Rounds a place of the level to the precision of the grid.
 *
 * @param value The place to round.
 *
 * @returns The value, rounded.
 */
function roundOf(value: number): number {
  return Math.round(value * PLACE_PRECISION) / PLACE_PRECISION
}

/**
 * Reads the key of a line.
 *
 * @param axis The axis that runs along the line.
 * @param first The place of the line along the first axis that does not change.
 * @param second The place of the line along the second axis that does not change.
 *
 * @returns The text that names the line.
 */
function lineKeyOf(axis: LineAxis, first: number, second: number): string {
  return `${axis}:${first}:${second}`
}

/**
 * Puts a place on the line of a vertex.
 *
 * @param lines The lines read so far, by their key.
 * @param axis The axis that runs along the line.
 * @param place The two places that name the line.
 * @param value The place of the vertex along the axis that runs.
 */
function addPlaceOf(lines: Map<string, Line>, axis: LineAxis, place: LinePlace, value: number): void {
  const key = lineKeyOf(axis, place.first, place.second)
  const line = lines.get(key)

  if (line === undefined) {
    lines.set(key, { axis, first: place.first, second: place.second, values: [value] })

    return
  }

  line.values.push(value)
}

/**
 * Reads the lines the vertices of the polygons lie on.
 *
 * @param polygons The polygons to read.
 *
 * @returns The lines, by their key, with the places of their vertices, from the smallest, without a repeat.
 */
function linesOf(polygons: readonly ArxPolygon[]): Map<string, Line> {
  const lines = new Map<string, Line>()

  for (const polygon of polygons) {
    for (const vertex of polygon.vertices) {
      const x = roundOf(vertex.x)
      const y = roundOf(vertex.y)
      const z = roundOf(vertex.z)

      addPlaceOf(lines, 'x', { first: y, second: z }, x)
      addPlaceOf(lines, 'y', { first: x, second: z }, y)
      addPlaceOf(lines, 'z', { first: x, second: y }, z)
    }
  }

  for (const line of lines.values()) {
    const sorted = line.values.toSorted((one, other) => {
      return one - other
    })
    const values: number[] = []

    for (const value of sorted) {
      if (values.at(-1) !== value) {
        values.push(value)
      }
    }

    line.values.splice(0, line.values.length, ...values)
  }

  return lines
}

/**
 * Reads the line an edge of a piece runs on.
 *
 * @param one The first corner of the edge.
 * @param other The other corner of the edge.
 *
 * @returns The line and the two places, or `undefined` when the edge is zero long or not along an axis.
 */
function lineEdgeOf(one: ArxVertex, other: ArxVertex): LineEdge | undefined {
  const a = { x: roundOf(one.x), y: roundOf(one.y), z: roundOf(one.z) }
  const b = { x: roundOf(other.x), y: roundOf(other.y), z: roundOf(other.z) }

  if (a.x !== b.x) {
    if (a.y !== b.y || a.z !== b.z) {
      return undefined
    }

    return { axis: 'x', first: a.y, second: a.z, from: Math.min(a.x, b.x), to: Math.max(a.x, b.x) }
  }

  if (a.y !== b.y) {
    if (a.z !== b.z) {
      return undefined
    }

    return { axis: 'y', first: a.x, second: a.z, from: Math.min(a.y, b.y), to: Math.max(a.y, b.y) }
  }

  if (a.z !== b.z) {
    return { axis: 'z', first: a.x, second: a.y, from: Math.min(a.z, b.z), to: Math.max(a.z, b.z) }
  }

  return undefined
}

/**
 * Reads the place of a point of a line in the space of the level.
 *
 * @param edge The line of the edge.
 * @param value The place along the axis that runs.
 *
 * @returns The point, in the coordinates of the level.
 */
function placeOf(edge: LineEdge, value: number): ArxVector3 {
  if (edge.axis === 'x') {
    return { x: value, y: edge.first, z: edge.second }
  }

  if (edge.axis === 'y') {
    return { x: edge.first, y: value, z: edge.second }
  }

  return { x: edge.first, y: edge.second, z: value }
}

/**
 * Reads the vertex of a place of an edge, with the texture coordinates the edge gives it.
 *
 * @param edge The line of the edge.
 * @param value The place of the vertex along the axis that runs.
 * @param one The first corner of the edge.
 * @param other The other corner of the edge.
 *
 * @returns The vertex, with its place and its texture coordinates.
 */
function vertexAt(edge: LineEdge, value: number, one: ArxVertex, other: ArxVertex): ArxVertex {
  const from = roundOf(one[edge.axis])
  const to = roundOf(other[edge.axis])
  const share = (value - from) / (to - from)
  const alongU = (other.u - one.u) * share
  const alongV = (other.v - one.v) * share
  const u = one.u + alongU
  const v = one.v + alongV

  return { ...placeOf(edge, value), u, v, llfColorIdx: 0 }
}

/**
 * Reads the area of a triangle.
 *
 * @param one The first corner.
 * @param other The second corner.
 * @param third The third corner.
 *
 * @returns The area, in the units of the level.
 */
function triangleAreaOf(one: ArxVector3, other: ArxVector3, third: ArxVector3): number {
  const a = { x: other.x - one.x, y: other.y - one.y, z: other.z - one.z }
  const b = { x: third.x - one.x, y: third.y - one.y, z: third.z - one.z }
  const bc = a.y * b.z
  const cb = a.z * b.y
  const az = a.z * b.x
  const cx = a.x * b.z
  const ab = a.x * b.y
  const ba = a.y * b.x
  const cross = { x: bc - cb, y: az - cx, z: ab - ba }

  return Math.hypot(cross.x, cross.y, cross.z) / 2
}

/**
 * Tells whether a polygon is a quad.
 *
 * @param polygon The polygon to read.
 *
 * @returns True when its four corners are its own.
 */
function isQuadOf(polygon: ArxPolygon): boolean {
  return (polygon.flags & ArxPolygonFlags.Quad) !== 0
}

/**
 * Reads the boundary of a polygon, in the order the edges of the surface run.
 *
 * @remarks
 * The file stores the four corners of a quad in a **Z order**, not around the face: the renderer and the CSG read the
 * triangles `a, b, c` and `c, b, d`, so the boundary of the quad runs `a, b, d, c`, and the segments `b-c` and `d-a`
 * are the diagonal inside it. The boundary is what a T-junction can split: the diagonal has no other piece on the other
 * side of it. A triangle is written as `a, b, c` and the fourth corner repeats the first one.
 *
 * @param polygon The polygon to read.
 *
 * @returns The corners of the boundary, in the winding of the face.
 */
function boundaryOf(polygon: ArxPolygon): ArxVertex[] {
  const [a, b, c, d] = polygon.vertices

  if (a === undefined || b === undefined || c === undefined) {
    return []
  }

  if (d === undefined || !isQuadOf(polygon)) {
    return [a, b, c]
  }

  return [a, b, d, c]
}

/**
 * Builds the triangle of three corners of a split piece.
 *
 * @remarks
 * The FTS stores four vertices for a polygon and a flag says whether the fourth is a corner of its own or the repeat of
 * the first one: a triangle is written with three corners and the first one in the fourth slot, which is what the reader
 * of the game reads.
 *
 * @param piece The piece the triangle comes from.
 * @param corners The three corners, in the winding of the piece.
 *
 * @returns The triangle, with corners of its own.
 */
function triangleOf(piece: ArxPolygon, corners: readonly [ArxVertex, ArxVertex, ArxVertex]): ArxPolygon {
  // every polygon keeps its own corners: the palette of the level is a color of every corner of every face, and a corner
  // the faces shared would take the color of the last face that wrote it
  const [a, b, c] = corners
  const one = { ...a }
  const other = { ...b }
  const third = { ...c }
  const normals: [ArxVector3, ArxVector3, ArxVector3, ArxVector3] = [piece.norm, piece.norm, piece.norm, piece.norm]

  return {
    vertices: [one, other, third, { ...one }],
    textureContainerId: piece.textureContainerId,
    norm: piece.norm,
    norm2: piece.norm2,
    normals,
    transval: piece.transval,
    area: triangleAreaOf(one, other, third),
    flags: piece.flags & ~ArxPolygonFlags.Quad,
    room: piece.room,
  }
}

/**
 * Builds the triangles of a piece whose boundary has a T-junction on it.
 *
 * @remarks
 * The fan starts at a T-junction corner, so no triangle of it is flat: the corners of the fan are not collinear, which a
 * fan from a corner of the piece would not always say (the place of the T-junction is on the edge of the piece).
 *
 * @param piece The piece to cut.
 * @param boundary The corners of the boundary, with the places of the T-junctions between them, in the winding of the
 * face.
 *
 * @returns The triangles, in the winding of the piece.
 */
function splitPieceOf(piece: ArxPolygon, boundary: readonly ArxVertex[]): ArxPolygon[] {
  // a corner of the piece whose edges are whole gives a fan of triangles that are not flat: a corner next to a split has
  // two of its neighbouring corners on one line with it, which is a triangle of no area
  let origin = boundary.findIndex((corner, at) => {
    const previous = boundary[(at - 1 + boundary.length) % boundary.length]
    const next = boundary[(at + 1) % boundary.length]

    return corner.llfColorIdx !== -1 && previous?.llfColorIdx !== -1 && next?.llfColorIdx !== -1
  })

  if (origin === -1) {
    origin = boundary.findIndex((corner) => {
      return corner.llfColorIdx === -1
    })
  }

  if (origin === -1) {
    origin = 0
  }

  const ordered = [...boundary.slice(origin), ...boundary.slice(0, origin)]
  const triangles: ArxPolygon[] = []

  for (let at = 1; at < ordered.length - 1; at = at + 1) {
    const one = ordered[0]
    const other = ordered[at]
    const third = ordered[at + 1]

    if (one === undefined || other === undefined || third === undefined) {
      continue
    }

    triangles.push(triangleOf(piece, [one, other, third]))
  }

  return triangles
}

/**
 * Splits the boundary of a piece at the places of the T-junctions of its lines.
 *
 * @param piece The piece to read.
 * @param lines The lines of the level.
 *
 * @returns The piece, or the triangles it is cut into when a T-junction stands on one of its edges.
 */
function repairedPieceOf(piece: ArxPolygon, lines: ReadonlyMap<string, Line>): ArxPolygon[] {
  const boundary = boundaryOf(piece)
  const corners: ArxVertex[] = []
  let split = false

  for (const [at, one] of boundary.entries()) {
    const other = boundary[(at + 1) % boundary.length]

    if (other === undefined) {
      continue
    }

    corners.push(one)

    const edge = lineEdgeOf(one, other)

    if (edge === undefined) {
      continue
    }

    const line = lines.get(lineKeyOf(edge.axis, edge.first, edge.second))

    if (line === undefined) {
      continue
    }

    const places = line.values.filter((value) => {
      return value > edge.from + INSIDE_DISTANCE && value < edge.to - INSIDE_DISTANCE
    })

    if (places.length === 0) {
      continue
    }

    split = true

    // the places of the line run from the smallest, and the edge may run the other way around
    let ordered = places

    if (roundOf(one[edge.axis]) > roundOf(other[edge.axis])) {
      ordered = places.toReversed()
    }

    for (const place of ordered) {
      const vertex = vertexAt(edge, place, one, other)

      // the mark of a split corner, so the fan of the piece starts there
      vertex.llfColorIdx = -1
      corners.push(vertex)
    }
  }

  if (!split) {
    return [piece]
  }

  return splitPieceOf(piece, corners)
}

/**
 * Cuts the edges of the polygons of a level at the places of their T-junctions.
 *
 * @remarks
 * The surface of a level from a `.rooms` source is built piece by piece, and a piece that meets another one on a
 * perpendicular plane may end its edge in the middle of the other one: the vertex is a T-junction, the two pieces do not
 * share the same edges, and the mesh is not a closed one (the CSG of the editor needs a closed mesh, TODO 206). The
 * repair reads the places of every vertex of the level, and splits the edges of a piece at the places that stand inside
 * them: the two sides of a T-junction get the same vertex, and the edges of the mesh pair up. A piece with a split edge
 * is cut into triangles, because the FTS stores four corners for a polygon and a quad with a corner on one of its edges
 * would draw a flat triangle.
 *
 * A level with a plane that has no wall (an open room of a source) keeps its free edges: the repair pairs the edges that
 * meet, and the boundary of the surface stays the boundary.
 *
 * @param polygons The polygons of the surface, in their order.
 *
 * @returns The polygons, with every edge split at the places of its T-junctions.
 */
export function withoutTJunctionsOf(polygons: readonly ArxPolygon[]): ArxPolygon[] {
  const lines = linesOf(polygons)
  const repaired: ArxPolygon[] = []

  for (const polygon of polygons) {
    for (const piece of repairedPieceOf(polygon, lines)) {
      repaired.push(piece)
    }
  }

  return repaired
}
