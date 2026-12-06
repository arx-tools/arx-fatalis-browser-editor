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

  return polygons.filter((polygon) => {
    const key = rectangleKeyOf(polygon)

    if (key === undefined) {
      return true
    }

    return (counts.get(key) ?? 0) < 2
  })
}
