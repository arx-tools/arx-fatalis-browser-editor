import type { ArxPolygon, ArxVector3, ArxVertex } from 'arx-convert/types'
import { isQuad } from 'arx-convert/utils'

/**
 * How many decimals of a position the key of an edge keeps.
 *
 * @remarks
 * The coordinates of the model are floats, and a closed volume built from the same corners keeps them exactly; the
 * rounding is for the volumes that come from another source (a selection of the editor, a mesh of a file), where two
 * corners that meet may differ in the last place. A thousandth of a unit is far below the size of any face of the game.
 */
const KEY_PRECISION = 1000

/**
 * The three corners of one of the triangles of a face.
 */
export type PolygonTriangle = readonly [ArxVertex, ArxVertex, ArxVertex]

/**
 * Reads the triangles of a face, the way the renderer and the CSG library read them.
 *
 * @remarks
 * A quad is not a loop: the file stores its four corners in the order `a, b, c, d`, and the two triangles are `a, b, c`
 * and `c, b, d` (the diagonal is `b-c`). The fourth corner of a triangle is the third one, so a triangle gives one
 * triangle and not a degenerate second one.
 *
 * @param polygon The face to read.
 *
 * @returns The one or two triangles of the face.
 */
export function trianglesOf(polygon: ArxPolygon): readonly PolygonTriangle[] {
  const [a, b, c, d] = polygon.vertices

  if (a === undefined || b === undefined || c === undefined) {
    return []
  }

  if (!isQuad(polygon)) {
    return [[a, b, c]]
  }

  if (d === undefined) {
    return [[a, b, c]]
  }

  return [
    [a, b, c],
    [c, b, d],
  ]
}

/**
 * Reads a corner as the key of a position.
 *
 * @param vertex The corner to read.
 *
 * @returns The key, with the coordinates rounded.
 */
export function positionKeyOf(vertex: ArxVertex): string {
  const x = Math.round(vertex.x * KEY_PRECISION)
  const y = Math.round(vertex.y * KEY_PRECISION)
  const z = Math.round(vertex.z * KEY_PRECISION)

  return `${x} ${y} ${z}`
}

/**
 * Reads the key of an edge that does not care which way it runs.
 *
 * @param from The first corner of the edge.
 * @param to The other corner of the edge.
 *
 * @returns The key of the edge, the two corners sorted.
 */
function edgeKeyOf(from: ArxVertex, to: ArxVertex): string {
  const one = positionKeyOf(from)
  const other = positionKeyOf(to)

  if (one <= other) {
    return `${one}|${other}`
  }

  return `${other}|${one}`
}

/**
 * Tells whether the faces of a selection make a closed volume.
 *
 * @remarks
 * The CSG library builds a half-edge structure from the mesh, and the solid it works with has to be closed: every edge
 * of a face has to meet exactly one other face along the same edge. The check reads the faces the way the library
 * reads them (a quad is its two triangles), so a closed box of the `.rooms` builder passes, and a selection that is a
 * single flat face or a wall with a missing side does not. An edge with more than two faces is not closed either: the
 * library would have no one side to put it on.
 *
 * @param polygons The faces to read.
 *
 * @returns True when the faces are a closed volume.
 */
export function isClosedVolume(polygons: readonly ArxPolygon[]): boolean {
  const counts = new Map<string, number>()

  for (const polygon of polygons) {
    for (const triangle of trianglesOf(polygon)) {
      const [a, b, c] = triangle

      for (const [from, to] of [
        [a, b],
        [b, c],
        [c, a],
      ] as const) {
        const key = edgeKeyOf(from, to)
        counts.set(key, (counts.get(key) ?? 0) + 1)
      }
    }
  }

  if (counts.size === 0) {
    return false
  }

  for (const count of counts.values()) {
    if (count !== 2) {
      return false
    }
  }

  return true
}

/**
 * Reads the signed volume of a closed set of faces.
 *
 * @remarks
 * The volume is the sum of the tetrahedra the triangles make with the origin, and its **sign** says which way the faces
 * of the volume look: a positive volume is the outward-facing one (the way the CSG library wants a brush), and a
 * negative one is the inward-facing one (the way the `.rooms` builder stores the walls of a room, which the game draws
 * from the inside). The value is only meaningful for a closed volume; the open one of a broken selection gives a
 * number that says nothing.
 *
 * @param polygons The faces to read.
 *
 * @returns The signed volume, in the units of the game.
 */
export function signedVolumeOf(polygons: readonly ArxPolygon[]): number {
  let volume = 0

  for (const polygon of polygons) {
    for (const [a, b, c] of trianglesOf(polygon)) {
      const bycz = b.y * c.z
      const bzcy = b.z * c.y
      const bzcx = b.z * c.x
      const bxcz = b.x * c.z
      const bxcy = b.x * c.y
      const bycx = b.y * c.x
      const crossX = bycz - bzcy
      const crossY = bzcx - bxcz
      const crossZ = bxcy - bycx
      const ax = a.x * crossX
      const ay = a.y * crossY
      const az = a.z * crossZ
      const tetrahedron = ax + ay + az
      const sixth = tetrahedron / 6

      volume = volume + sixth
    }
  }

  return volume
}

/**
 * Reads a vector the other way around.
 *
 * @param vector The vector to turn.
 *
 * @returns A copy of it, negated.
 */
function negatedOf(vector: ArxVector3): ArxVector3 {
  return { x: -vector.x, y: -vector.y, z: -vector.z }
}

/**
 * Turns a face inside out.
 *
 * @remarks
 * The order of a quad is not a loop: `a, b, c, d` is the two triangles `a, b, c` and `c, b, d`, and the diagonal is
 * `b-c`. Swapping the middle two corners keeps the diagonal and turns both triangles around, so the same four corners
 * describe the other side of the same rectangle. A triangle swaps its second and third corner, and its fourth corner
 * follows the third (the file always holds four).
 *
 * The normals of the face turn with it, the corners' normals included, so the face draws the way it did and only its
 * side changed.
 *
 * @param polygon The face to turn.
 *
 * @returns A copy of the face, the other way around.
 */
export function reversePolygon(polygon: ArxPolygon): ArxPolygon {
  const [a, b, c, d] = polygon.vertices
  const normals = polygon.normals ?? [polygon.norm, polygon.norm, polygon.norm, polygon.norm2]
  const [n0, n1, n2, n3] = normals

  if (
    a === undefined ||
    b === undefined ||
    c === undefined ||
    n0 === undefined ||
    n1 === undefined ||
    n2 === undefined
  ) {
    return polygon
  }

  if (d !== undefined && isQuad(polygon)) {
    const fourthNormal = n3 ?? n2

    return {
      ...polygon,
      vertices: [a, c, b, d],
      // the order turns to `a, c, b, d`: the third corner of the turned face is the second one of the source
      norm: negatedOf(n0),
      norm2: negatedOf(n1),
      normals: [negatedOf(n0), negatedOf(n2), negatedOf(n1), negatedOf(fourthNormal)],
    }
  }

  return {
    ...polygon,
    vertices: [a, c, b, { ...b }],
    norm: negatedOf(n0),
    norm2: negatedOf(n1),
    normals: [negatedOf(n0), negatedOf(n2), negatedOf(n1), negatedOf(n1)],
  }
}
