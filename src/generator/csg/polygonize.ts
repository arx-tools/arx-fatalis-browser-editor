import { ArxPolygonFlags, type ArxPolygon, type ArxVector3, type ArxVertex } from 'arx-convert/types'
import type { BufferGeometry } from 'three'
import {
  CSG_FLAGS_ATTRIBUTE,
  CSG_KEEP_ATTRIBUTE,
  CSG_ROOM_ATTRIBUTE,
  CSG_TEXTURE_ATTRIBUTE,
  CSG_TRANSVAL_ATTRIBUTE,
} from './brush.ts'
import { positionKeyOf, reversePolygon } from './volume.ts'

/**
 * How small a triangle may be before the polygonizer drops it.
 *
 * @remarks
 * The CSG can leave a sliver along a cut (a triangle of a few thousandths of a unit), and the game has no use for it:
 * it draws nothing, and it would take three colors of the palette and a turn in every walk of the level. The number is
 * far below the smallest face the editor makes, so a face of the source is never dropped by it.
 */
const MIN_AREA = 1e-3

/**
 * How far a corner of a second triangle may be from the plane of the first one, and the two still make a quad.
 */
const PLANE_EPSILON = 1e-2

/**
 * How far the corners of a quad may turn before the quad counts as concave (or flat).
 */
const CONVEX_EPSILON = 1e-9

/**
 * A triangle read from the result of the CSG, with the fields of the face it came from.
 */
type ResultTriangle = {
  /**
   * The three corners of the triangle, in the game's coordinates.
   */
  readonly corners: readonly [ArxVertex, ArxVertex, ArxVertex]
  /**
   * The unit normal of the winding of the triangle.
   */
  readonly normal: ArxVector3
  /**
   * The normals of the three corners, the way the CSG carried them.
   */
  readonly cornerNormals: readonly [ArxVector3, ArxVector3, ArxVector3]
  /**
   * The area of the triangle.
   */
  readonly area: number
  /**
   * The texture container of the face.
   */
  readonly textureContainerId: number
  /**
   * The room of the face.
   */
  readonly room: number
  /**
   * The flags of the face, without the bit of the quad.
   */
  readonly flags: number
  /**
   * The opacity of the face.
   */
  readonly transval: number
  /**
   * Whether the face is a surface the caller sees, or a hidden side of a cut.
   */
  readonly keep: number
}

/**
 * The other triangle across an edge of a triangle.
 */
type Neighbour = {
  /**
   * The triangle across the edge.
   */
  readonly index: number
  /**
   * The corner of that triangle that is not on the edge.
   */
  readonly corner: ArxVertex
  /**
   * The normal of {@link Neighbour.corner}.
   */
  readonly cornerNormal: ArxVector3
}

/**
 * Builds a vector in the game's coordinates.
 *
 * @param x The place along the horizontal axis of the game.
 * @param y The height of the game (its `y` grows downward).
 * @param z The place along the depth axis of the game.
 *
 * @returns The vector of the three coordinates.
 */
function vectorOf(x: number, y: number, z: number): ArxVector3 {
  return { x, y, z }
}

/**
 * Reads the cross product of two vectors.
 *
 * @param a The first vector.
 * @param b The second vector.
 *
 * @returns The cross product.
 */
function crossOf(a: ArxVector3, b: ArxVector3): ArxVector3 {
  const aybz = a.y * b.z
  const azby = a.z * b.y
  const azbx = a.z * b.x
  const axbz = a.x * b.z
  const axby = a.x * b.y
  const aybx = a.y * b.x

  return vectorOf(aybz - azby, azbx - axbz, axby - aybx)
}

/**
 * Reads the difference of two vectors.
 *
 * @param a The vector the difference starts from.
 * @param b The vector the difference goes to.
 *
 * @returns The difference, from `a` to `b`.
 */
function differenceOf(a: ArxVector3, b: ArxVector3): ArxVector3 {
  return vectorOf(a.x - b.x, a.y - b.y, a.z - b.z)
}

/**
 * Reads the dot product of two vectors.
 *
 * @param a The first vector.
 * @param b The second vector.
 *
 * @returns The dot product.
 */
function dotOf(a: ArxVector3, b: ArxVector3): number {
  const axbx = a.x * b.x
  const ayby = a.y * b.y
  const azbz = a.z * b.z

  return axbx + ayby + azbz
}

/**
 * Reads a corner as a vector.
 *
 * @param vertex The corner to read.
 *
 * @returns The position of the corner.
 */
function vectorOfVertex(vertex: ArxVertex): ArxVector3 {
  return vectorOf(vertex.x, vertex.y, vertex.z)
}

/**
 * Reads the normal of the winding of a triangle, and its area.
 *
 * @param corners The three corners of the triangle.
 *
 * @returns The unit normal and the area, or `undefined` when the triangle is degenerate.
 */
function normalAndAreaOf(
  corners: readonly [ArxVertex, ArxVertex, ArxVertex],
): { readonly normal: ArxVector3; readonly area: number } | undefined {
  const [a, b, c] = corners
  const normal = crossOf(
    differenceOf(vectorOfVertex(b), vectorOfVertex(a)),
    differenceOf(vectorOfVertex(c), vectorOfVertex(a)),
  )
  const length = Math.hypot(normal.x, normal.y, normal.z)

  if (length <= 0) {
    return undefined
  }

  return { normal: vectorOf(normal.x / length, normal.y / length, normal.z / length), area: length / 2 }
}

/**
 * Reads a vector of the attribute of a corner, or the fallback when the attribute has none.
 *
 * @param geometry The geometry to read.
 * @param name The name of the attribute on it.
 * @param at The index of the corner in the attribute.
 *
 * @returns The vector of the game's coordinates.
 */
function attributeVectorOf(geometry: BufferGeometry, name: string, at: number): ArxVector3 {
  const attribute = geometry.getAttribute(name)

  if (attribute === undefined) {
    return vectorOf(0, 0, 0)
  }

  return vectorOf(-attribute.getX(at), -attribute.getY(at), attribute.getZ(at))
}

/**
 * Reads a normal as a unit vector, or the fallback when it has no length.
 *
 * @param normal The normal the CSG carried for the corner.
 * @param fallback The normal of the winding, when the carried one is empty.
 *
 * @returns The carried normal scaled to one unit, or the fallback.
 */
function unitNormalOf(normal: ArxVector3, fallback: ArxVector3): ArxVector3 {
  const length = Math.hypot(normal.x, normal.y, normal.z)

  if (length <= 0) {
    return fallback
  }

  return vectorOf(normal.x / length, normal.y / length, normal.z / length)
}

/**
 * Reads the triangles of the result of a CSG operation.
 *
 * @remarks
 * The result of the library is an indexed geometry in the space of three.js: the corners are mirrored back into the
 * game's coordinates, and the three attributes of the CSG give the texture, the room, the flags and the opacity of the
 * face the triangle came from. The flags of a quad are taken off, because a triangle is a triangle in the file, and the
 * quad the two halves of a face may make again is put back by {@link mergeQuadsOf}.
 *
 * The normals the CSG carried are kept: a face of the level may be smooth (the game stores a normal for every corner),
 * and a cut of it keeps the shading it had. A normal that came back empty falls back to the normal of the winding.
 *
 * @param geometry The geometry of the result.
 *
 * @returns The triangles of the result, with the fields of their faces.
 *
 * @throws When the result is missing an attribute the polygonizer reads.
 */
function trianglesOf(geometry: BufferGeometry): ResultTriangle[] {
  const index = geometry.getIndex()
  const position = geometry.getAttribute('position')
  const uv = geometry.getAttribute('uv')
  const texture = geometry.getAttribute(CSG_TEXTURE_ATTRIBUTE)
  const room = geometry.getAttribute(CSG_ROOM_ATTRIBUTE)
  const flags = geometry.getAttribute(CSG_FLAGS_ATTRIBUTE)
  const transval = geometry.getAttribute(CSG_TRANSVAL_ATTRIBUTE)
  const keep = geometry.getAttribute(CSG_KEEP_ATTRIBUTE)

  if (
    position === undefined ||
    uv === undefined ||
    texture === undefined ||
    room === undefined ||
    flags === undefined ||
    transval === undefined ||
    keep === undefined
  ) {
    throw new Error('The result of the CSG is missing an attribute the polygonizer reads.')
  }

  const count = index?.count ?? position.count
  const triangles: ResultTriangle[] = []

  for (let at = 0; at + 2 < count; at = at + 3) {
    const secondAt = at + 1
    const thirdAt = at + 2
    const first = index?.getX(at) ?? at
    const second = index?.getX(secondAt) ?? secondAt
    const third = index?.getX(thirdAt) ?? thirdAt

    const corners: [ArxVertex, ArxVertex, ArxVertex] = [
      {
        x: -position.getX(first),
        y: -position.getY(first),
        z: position.getZ(first),
        u: uv.getX(first),
        v: uv.getY(first),
        llfColorIdx: 0,
      },
      {
        x: -position.getX(second),
        y: -position.getY(second),
        z: position.getZ(second),
        u: uv.getX(second),
        v: uv.getY(second),
        llfColorIdx: 0,
      },
      {
        x: -position.getX(third),
        y: -position.getY(third),
        z: position.getZ(third),
        u: uv.getX(third),
        v: uv.getY(third),
        llfColorIdx: 0,
      },
    ]
    const shape = normalAndAreaOf(corners)

    if (shape === undefined || shape.area < MIN_AREA) {
      continue
    }

    const carriedNormals = [
      attributeVectorOf(geometry, 'normal', first),
      attributeVectorOf(geometry, 'normal', second),
      attributeVectorOf(geometry, 'normal', third),
    ] as const
    const cornerNormals: readonly [ArxVector3, ArxVector3, ArxVector3] = [
      unitNormalOf(carriedNormals[0], shape.normal),
      unitNormalOf(carriedNormals[1], shape.normal),
      unitNormalOf(carriedNormals[2], shape.normal),
    ]

    triangles.push({
      corners,
      normal: shape.normal,
      cornerNormals,
      area: shape.area,
      textureContainerId: Math.round(texture.getX(first)),
      room: Math.round(room.getX(first)),
      // a triangle is a triangle: the bit of the quad of the source does not travel with it
      flags: Math.round(flags.getX(first)) & ~ArxPolygonFlags.Quad,
      transval: Math.round(transval.getX(first)),
      keep: Math.round(keep.getX(first)),
    })
  }

  return triangles
}

/**
 * Builds the face of a triangle.
 *
 * @param triangle The triangle to build.
 *
 * @returns The face, the fourth corner following the third.
 */
function polygonOfTriangle(triangle: ResultTriangle): ArxPolygon {
  const [a, b, c] = triangle.corners
  const [nA, nB, nC] = triangle.cornerNormals

  return {
    // the file holds four corners for every face, and a triangle is the fourth corner repeating the third. The fourth is
    // a copy of it: sharing the object would make a step that numbers the corners overwrite the third one with the color
    // of the fourth (the palette of the union got a hole this way, 2026-12-07)
    vertices: [a, b, c, { ...c }],
    textureContainerId: triangle.textureContainerId,
    norm: nA,
    norm2: nC,
    normals: [nA, nB, nC, nC],
    transval: triangle.transval,
    area: triangle.area,
    flags: triangle.flags,
    room: triangle.room,
  }
}

/**
 * How the two halves of a face are put back together.
 *
 * @remarks
 * `any` keeps every pair of triangles that makes a flat, convex quad, which is what a level of the game holds: a quad
 * of the source is the two halves of a rectangle, and the pair is what the renderer drew. `axis-aligned` only keeps a
 * quad whose edges run along the two axes of its plane: the faces of the `.rooms` builder are axis-aligned tiles, and a
 * pair of triangles from two **different** tiles makes a diamond that reads as a rhombus in the wireframe (the owner's
 * screenshot, 2026-12-07). The grid of a room stays its squares with this mode, and the cut boundary stays triangles.
 */
export type QuadMerge = 'any' | 'axis-aligned'

/**
 * Tells whether the perimeter of a quad runs along the two axes of its plane.
 *
 * @remarks
 * The normal of the quad names the axis it does not run along (the dominant component); on the two other axes, every
 * edge of the perimeter has to keep one of them. A tile of a room is such a quad; a diamond made of two triangles of
 * different tiles is not.
 *
 * @param polygon The quad to read.
 *
 * @returns True when every edge of the perimeter is parallel to an axis of the plane.
 */
function isAxisAligned(polygon: ArxPolygon): boolean {
  const [a, b, c, d] = polygon.vertices

  if (a === undefined || b === undefined || c === undefined || d === undefined) {
    return false
  }

  const normal = polygon.norm
  const x = Math.abs(normal.x)
  const y = Math.abs(normal.y)
  const z = Math.abs(normal.z)
  let first = 0
  let second = 1

  if (x >= y && x >= z) {
    first = 1
    second = 2
  } else if (y >= z) {
    first = 0
    second = 2
  } else {
    first = 0
    second = 1
  }

  // the perimeter of a quad is `a, b, d, c`: the diagonal `b-c` is not an edge of the shape
  const loop = [a, b, d, c]

  for (let at = 0; at < loop.length; at = at + 1) {
    const from = loop[at]
    const to = loop[(at + 1) % loop.length]

    if (from === undefined || to === undefined) {
      return false
    }

    const one = [from.x, from.y, from.z][first] ?? 0
    const other = [to.x, to.y, to.z][first] ?? 0
    const oneOnSecond = [from.x, from.y, from.z][second] ?? 0
    const otherOnSecond = [to.x, to.y, to.z][second] ?? 0
    const staysOnFirst = Math.abs(one - other) <= 1e-3
    const staysOnSecond = Math.abs(oneOnSecond - otherOnSecond) <= 1e-3

    if (!staysOnFirst && !staysOnSecond) {
      return false
    }
  }

  return true
}

/**
 * A corner of a quad: the corner of the triangle and the normal the CSG carried for it.
 */
type QuadCorner = {
  /**
   * The corner itself.
   */
  readonly vertex: ArxVertex
  /**
   * The normal of the corner.
   */
  readonly normal: ArxVector3
}

/**
 * Builds the face of a quad from two triangles that share an edge.
 *
 * @remarks
 * The corners of the quad are stored `a, b, c, d`, and the two triangles are `a, b, c` and `c, b, d`: the edge `b-c`
 * is the diagonal. The first triangle gives the first three corners, and the corner of the second one that is not on
 * the shared edge is the fourth.
 *
 * @param first The triangle the quad starts from.
 * @param corners The four corners of the quad, in the order of the file.
 * @param area The area of the two triangles together.
 *
 * @returns The face of the quad.
 */
function polygonOfQuad(
  first: ResultTriangle,
  corners: readonly [QuadCorner, QuadCorner, QuadCorner, QuadCorner],
  area: number,
): ArxPolygon {
  const [a, b, c, d] = corners

  return {
    vertices: [a.vertex, b.vertex, c.vertex, d.vertex],
    textureContainerId: first.textureContainerId,
    norm: a.normal,
    norm2: c.normal,
    normals: [a.normal, b.normal, c.normal, d.normal],
    transval: first.transval,
    area,
    flags: first.flags | ArxPolygonFlags.Quad,
    room: first.room,
  }
}

/**
 * Tells whether the quad of two triangles is convex.
 *
 * @remarks
 * The corners of the quad are stored `a, b, c, d`, and the boundary runs `a, b, d, c` (the diagonal is `b-c`). A quad
 * whose boundary turns back on itself would draw a bow tie, so the two triangles stay two triangles: every turn has to
 * keep the direction of the normal of the plane.
 *
 * @param vertices The four corners of the quad, in the order of the file.
 * @param normal The normal of the plane of the quad.
 *
 * @returns True when the boundary of the quad is convex.
 */
function isConvex(vertices: readonly [ArxVertex, ArxVertex, ArxVertex, ArxVertex], normal: ArxVector3): boolean {
  const [a, b, c, d] = vertices
  const loop: readonly ArxVertex[] = [a, b, d, c]

  for (const [at, corner] of loop.entries()) {
    const previous = loop[(at + loop.length - 1) % loop.length]
    const next = loop[(at + 1) % loop.length]

    if (previous === undefined || next === undefined) {
      return false
    }

    const before = differenceOf(vectorOfVertex(corner), vectorOfVertex(previous))
    const after = differenceOf(vectorOfVertex(next), vectorOfVertex(corner))

    if (dotOf(crossOf(before, after), normal) <= CONVEX_EPSILON) {
      return false
    }
  }

  return true
}

/**
 * Tells whether two triangles are the two halves of one face.
 *
 * @remarks
 * Two triangles make a quad when they share an edge, lie on the same plane, and belong to the same face: the same
 * texture, room, flags and opacity. The shared edge is not a seam of the source (the two halves of a quad are such a
 * pair), and a cut that split a face into more than two pieces may pair two of them when they form a convex quad.
 *
 * @param first The first triangle.
 * @param second The second triangle.
 *
 * @returns True when the two triangles may be one quad.
 */
function areHalves(first: ResultTriangle, second: ResultTriangle): boolean {
  if (first.textureContainerId !== second.textureContainerId || first.room !== second.room) {
    return false
  }

  if (first.flags !== second.flags || first.transval !== second.transval) {
    return false
  }

  return dotOf(first.normal, second.normal) > 1 - 1e-6
}

/**
 * Puts the two halves of a quad back together.
 *
 * @remarks
 * The result of the CSG is triangles, and a level of the game holds quads where it can: every pair of triangles that
 * share an edge and make a flat, convex quad is joined, so the number of faces, the colors of the palette and the time
 * the game spends on them stay close to the source. A triangle that has no pair stays a triangle.
 *
 * The pairing walks the triangles in their order and takes the first edge with a free neighbour, so the same result
 * gives the same faces.
 *
 * @param triangles The triangles of the result.
 * @param quadMerge How the two halves of a face are put back together.
 *
 * @returns The faces, triangles and quads.
 */
function mergeQuadsOf(triangles: readonly ResultTriangle[], quadMerge: QuadMerge): ArxPolygon[] {
  const edges = new Map<string, Neighbour>()
  const used = new Set<number>()
  const polygons: ArxPolygon[] = []

  for (const [index, triangle] of triangles.entries()) {
    const [a, b, c] = triangle.corners
    const [nA, nB, nC] = triangle.cornerNormals

    for (const [from, to, corner, cornerNormal] of [
      [a, b, c, nC],
      [b, c, a, nA],
      [c, a, b, nB],
    ] as const) {
      edges.set(`${positionKeyOf(from)}|${positionKeyOf(to)}`, { index, corner, cornerNormal })
    }
  }

  for (const [index, triangle] of triangles.entries()) {
    if (used.has(index)) {
      continue
    }

    const [a, b, c] = triangle.corners
    const [nA, nB, nC] = triangle.cornerNormals
    let merged = false

    for (const [from, to, third, fromNormal, toNormal, thirdNormal] of [
      [a, b, c, nA, nB, nC],
      [b, c, a, nB, nC, nA],
      [c, a, b, nC, nA, nB],
    ] as const) {
      const neighbour = edges.get(`${positionKeyOf(to)}|${positionKeyOf(from)}`)

      if (neighbour === undefined || used.has(neighbour.index) || neighbour.index === index) {
        continue
      }

      const other = triangles[neighbour.index]

      if (other === undefined || !areHalves(triangle, other)) {
        continue
      }

      const neighbourVector = vectorOfVertex(neighbour.corner)
      const cornerVector = vectorOfVertex(a)
      const distance = Math.abs(dotOf(differenceOf(neighbourVector, cornerVector), triangle.normal))
      const cornerA = { vertex: third, normal: thirdNormal }
      const cornerB = { vertex: from, normal: fromNormal }
      const cornerC = { vertex: to, normal: toNormal }
      const cornerD = { vertex: neighbour.corner, normal: neighbour.cornerNormal }
      const quad = polygonOfQuad(triangle, [cornerA, cornerB, cornerC, cornerD], triangle.area + other.area)

      if (distance > PLANE_EPSILON || !isConvex(quad.vertices, triangle.normal)) {
        continue
      }

      if (quadMerge === 'axis-aligned' && !isAxisAligned(quad)) {
        continue
      }

      used.add(index)
      used.add(neighbour.index)
      polygons.push(quad)
      merged = true

      break
    }

    if (!merged) {
      polygons.push(polygonOfTriangle(triangle))
    }
  }

  return polygons
}

/**
 * The options of the polygonizer.
 */
export type PolygonizeOptions = {
  /**
   * How the two halves of a face are put back together.
   *
   * @default 'any'
   */
  readonly quadMerge?: QuadMerge
}

/**
 * Turns the result of a CSG operation into the faces of the game.
 *
 * @remarks
 * The operation of the library returns a solid with its faces looking **outward**, and the caller's faces may have
 * looked inward (the walls of a room are drawn from the inside). The `inward` option says which one the result takes:
 * the faces are turned around at the end, the normals with them, so the faces of the level keep the side the game draws
 * them on.
 *
 * The triangles are joined into quads where they make one, and a degenerate triangle is dropped. The `quadMerge` option
 * decides whether a pair from two different tiles of the `.rooms` builder may make a diamond (2026-12-07).
 *
 * @param geometry The geometry of the result.
 * @param inward Whether the faces of the result look inward.
 * @param options How the quads are made.
 *
 * @returns The faces of the result, in the order the geometry holds them.
 */
export function polygonsOf(geometry: BufferGeometry, inward: boolean, options: PolygonizeOptions = {}): ArxPolygon[] {
  const triangles = trianglesOf(geometry).filter((triangle) => {
    return triangle.keep !== 0
  })
  const polygons = mergeQuadsOf(triangles, options.quadMerge ?? 'any')

  if (!inward) {
    return polygons
  }

  return polygons.map((polygon) => {
    return reversePolygon(polygon)
  })
}
