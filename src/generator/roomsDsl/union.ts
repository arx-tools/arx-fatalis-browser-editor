import type { ArxPolygon } from 'arx-convert/types'

/**
 * The places of a face, as the text a key of a coincidence is made of.
 *
 * @remarks
 * The corners of a face are sorted, so two faces of the same rectangle are equal whatever the order they were built in:
 * the east wall of a room and the west wall of the one next to it are the same rectangle, one facing the other way. The
 * coordinates are rounded, so a float a few units in the last place does not make two coincident faces different.
 */
const KEY_PRECISION = 1000

/**
 * Rounds a place to the precision of a key.
 *
 * @param value The place to round.
 *
 * @returns The value, rounded.
 */
function roundOf(value: number): number {
  return Math.round(value * KEY_PRECISION) / KEY_PRECISION
}

/**
 * The key of the rectangle of a face: its four corners, sorted.
 *
 * @param polygon The face to read.
 *
 * @returns The key, or `undefined` for a triangle (the naive union only knows the quads of the source).
 */
function rectangleKeyOf(polygon: ArxPolygon): string | undefined {
  const corners = polygon.vertices.slice(0, 4).map((vertex) => {
    const x = Math.round(vertex.x * KEY_PRECISION) / KEY_PRECISION
    const y = Math.round(vertex.y * KEY_PRECISION) / KEY_PRECISION
    const z = Math.round(vertex.z * KEY_PRECISION) / KEY_PRECISION

    return `${x} ${y} ${z}`
  })

  if (corners.length !== 4) {
    return undefined
  }

  return corners.toSorted().join('|')
}

/**
 * The outline of a face: the plane it lies on, the way it faces, and the box of its pieces there.
 */
type OutlineOf = {
  readonly room: number
  readonly axis: 'x' | 'y' | 'z'
  readonly plane: number
  readonly sign: number
  minX: number
  maxX: number
  minY: number
  maxY: number
  minZ: number
  maxZ: number
  readonly pieces: number[]
}

/**
 * Reads the outline of a face: the plane of its normal, and the box of the face on it.
 *
 * @param polygon The face to read.
 *
 * @returns The outline, or `undefined` for a face that has no normal.
 */
function faceOutlineOf(polygon: ArxPolygon): OutlineOf | undefined {
  let axis: 'x' | 'y' | 'z' = 'z'

  if (Math.abs(polygon.norm.x) > 0.5) {
    axis = 'x'
  } else if (Math.abs(polygon.norm.y) > 0.5) {
    axis = 'y'
  }

  const first = polygon.vertices[0]

  if (first === undefined) {
    return undefined
  }

  let minX = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  let minZ = Number.POSITIVE_INFINITY
  let maxZ = Number.NEGATIVE_INFINITY

  for (const vertex of polygon.vertices) {
    minX = Math.min(minX, roundOf(vertex.x))
    maxX = Math.max(maxX, roundOf(vertex.x))
    minY = Math.min(minY, roundOf(vertex.y))
    maxY = Math.max(maxY, roundOf(vertex.y))
    minZ = Math.min(minZ, roundOf(vertex.z))
    maxZ = Math.max(maxZ, roundOf(vertex.z))
  }

  return {
    room: polygon.room,
    axis,
    plane: roundOf(first[axis]),
    sign: Math.sign(polygon.norm[axis]),
    minX,
    maxX,
    minY,
    maxY,
    minZ,
    maxZ,
    pieces: [],
  }
}

/**
 * Takes out the faces that are the same rectangle **as a whole**, whatever the pieces they are made of.
 *
 * @remarks
 * The CSG of a room draws its faces again, so a room that meets another one over a part of a wall has its **other** faces
 * cut into new pieces: a shared wall of a full-face meeting then has two tilings, and the naive union of the exact pieces
 * finds no twins (2026-12-09, the owner: the wall between the rooms 29 and 30 of the pantry stayed at the default tile
 * size of a `.rooms` source). The outline of a face is the box of its pieces on its plane: two rooms whose faces have the
 * same outline there, one facing the other way, lose both, the way they do when the pieces match.
 *
 * A face a cut goes through keeps a hole, and its outline is the box around it: the other room of a full-face meeting loses
 * its face with it, and the solid the cut left keeps its own walls.
 *
 * @param polygons The faces of the level, with the exact twins already out.
 *
 * @returns The faces that stay, in the order of the source.
 */
function withoutTwinFacesOf(polygons: readonly ArxPolygon[]): ArxPolygon[] {
  const outliners = new Map<string, OutlineOf>()
  const owners = new Set<string>()

  for (const [at, polygon] of polygons.entries()) {
    const face = faceOutlineOf(polygon)

    if (face === undefined) {
      continue
    }

    const key = `${face.room}|${face.axis}|${face.plane}|${face.sign}`
    const outline = outliners.get(key)

    if (outline === undefined) {
      outliners.set(key, { ...face, pieces: [at] })

      continue
    }

    outline.minX = Math.min(outline.minX, face.minX)
    outline.maxX = Math.max(outline.maxX, face.maxX)
    outline.minY = Math.min(outline.minY, face.minY)
    outline.maxY = Math.max(outline.maxY, face.maxY)
    outline.minZ = Math.min(outline.minZ, face.minZ)
    outline.maxZ = Math.max(outline.maxZ, face.maxZ)
    outline.pieces.push(at)
  }

  // the outlines of the faces, with the groups they belong to
  const byShape = new Map<string, Array<{ key: string; room: number; sign: number }>>()

  for (const [key, outline] of outliners) {
    const shape = `${outline.axis} ${outline.plane} ${outline.minX},${outline.maxX},${outline.minY},${outline.maxY},${outline.minZ},${outline.maxZ}`
    const shapes = byShape.get(shape) ?? []

    byShape.set(shape, [...shapes, { key, room: outline.room, sign: outline.sign }])
  }

  const taken = new Set<number>()

  for (const shapes of byShape.values()) {
    for (const one of shapes) {
      const twin = shapes.find((other) => {
        return other.room !== one.room && other.sign === -one.sign
      })

      if (twin === undefined) {
        continue
      }

      owners.add(one.key)
      owners.add(twin.key)
    }
  }

  for (const key of owners) {
    const outline = outliners.get(key)

    for (const at of outline?.pieces ?? []) {
      taken.add(at)
    }
  }

  return polygons.filter((_polygon, at) => {
    return !taken.has(at)
  })
}

/**
 * Takes the fully coincident faces of the rooms out of a level.
 *
 * @remarks
 * This is the **naive union** of the old generator: it removes every face that has a twin of the same rectangle, which is
 * what a shared wall of two rooms is (one of them facing the other way). Both sides go, so a hole stays where the wall was,
 * and the rooms open into each other (2026-12-06, the owner: the simple CSG until the real one comes with the big face).
 *
 * The limits are the ones of the old union, and they are **known**: only the fully coincident faces are touched (a wall
 * that overlaps a part of another stays, so a door, a window or a stair needs the real CSG), and a shared floor or ceiling
 * of two rooms above each other goes as well (the old code says the same: it is ideal for walls, and not always for the
 * floors).
 *
 * @param polygons The faces of the rooms of the source, in their order.
 *
 * @returns The faces that stay, in the order of the source.
 */
export function uniteCoincidentFacesOf(polygons: readonly ArxPolygon[]): ArxPolygon[] {
  const counts = new Map<string, number>()

  for (const polygon of polygons) {
    const key = rectangleKeyOf(polygon)

    if (key !== undefined) {
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
  }

  const exact = polygons.filter((polygon) => {
    const key = rectangleKeyOf(polygon)

    if (key === undefined) {
      return true
    }

    return (counts.get(key) ?? 0) < 2
  })

  return withoutTwinFacesOf(exact)
}
