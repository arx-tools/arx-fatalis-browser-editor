import { ArxPolygonFlags, type ArxPolygon, type ArxVertex } from 'arx-convert/types'
import { getCellCoords, isQuad } from 'arx-convert/utils'
import { PLAYER_COLLISION_HEIGHT, PLAYER_COLLISION_RADIUS } from './Player.ts'

/**
 * The side of one background cell of the FTS grid, in the units of the game.
 */
const CELL_SIZE = 100

/**
 * The number of cells along one side of the background grid of the game.
 */
const CELL_COUNT = 160

/**
 * The subdivision of a triangle the player collision probe tests its points with.
 */
const SAMPLE_STEPS = 8

/**
 * The faces the background collision skips.
 */
const SKIP_FLAGS = ArxPolygonFlags.Water | ArxPolygonFlags.Transparent | ArxPolygonFlags.NoCollision

/**
 * A point in the game's coordinate system.
 */
type Point = {
  readonly x: number
  readonly y: number
  readonly z: number
}

/**
 * A point of the XZ plane.
 */
type XZPoint = {
  readonly x: number
  readonly z: number
}

/**
 * A face with the data the player collision probe reads from it.
 */
type ProbePolygon = {
  readonly index: number
  readonly polygon: ArxPolygon
  readonly center: Point
  readonly min: Point
  readonly max: Point
  readonly cellX: number
  readonly cellZ: number
  readonly triangles: ReadonlyArray<readonly [Point, Point, Point]>
}

/**
 * Reads the position of a vertex.
 *
 * @param vertex The vertex to read.
 *
 * @returns Its position.
 */
function positionOf(vertex: ArxVertex): Point {
  return { x: vertex.x, y: vertex.y, z: vertex.z }
}

/**
 * Reads how many corners a face has.
 *
 * @param polygon The face to read.
 *
 * @returns 4 for a quad, 3 for a triangle.
 */
function cornerCountOf(polygon: ArxPolygon): number {
  if (isQuad(polygon)) {
    return 4
  }

  return 3
}

/**
 * Reads an interpolated coordinate between two points.
 *
 * @param one The coordinate at the first point.
 * @param other The coordinate at the second point.
 * @param share How much of the first coordinate to take.
 *
 * @returns The interpolated coordinate.
 */
function mixOf(one: number, other: number, share: number): number {
  const first = one * share
  const second = other * (1 - share)

  return first + second
}

/**
 * Reads the x coordinate where an edge crosses a z line.
 *
 * @param current One end of the edge.
 * @param before The other end of the edge.
 * @param z The z coordinate of the line.
 *
 * @returns The x coordinate of the crossing.
 */
function crossingXOf(current: Point, before: Point, z: number): number {
  const slope = ((before.x - current.x) * (z - current.z)) / (before.z - current.z)

  return slope + current.x
}

/**
 * Reads the cross product of two vectors.
 *
 * @param one The first vector.
 * @param other The second vector.
 *
 * @returns The cross product.
 */
function crossOf(one: Point, other: Point): Point {
  const yz = one.y * other.z
  const zy = one.z * other.y
  const zx = one.z * other.x
  const xz = one.x * other.z
  const xy = one.x * other.y
  const yx = one.y * other.x

  return { x: yz - zy, y: zx - xz, z: xy - yx }
}

/**
 * Reads a weighted point of a triangle.
 *
 * @param a The first corner.
 * @param b The second corner.
 * @param c The third corner.
 * @param wa The weight of the first corner.
 * @param wb The weight of the second corner.
 * @param wc The weight of the third corner.
 *
 * @returns The point between the corners by their weights.
 */
function weightedPointOf(a: Point, b: Point, c: Point, wa: number, wb: number, wc: number): Point {
  const ax = a.x * wa
  const bx = b.x * wb
  const cx = c.x * wc
  const ay = a.y * wa
  const by = b.y * wb
  const cy = c.y * wc
  const az = a.z * wa
  const bz = b.z * wb
  const cz = c.z * wc

  return { x: ax + bx + cx, y: ay + by + cy, z: az + bz + cz }
}

/**
 * Reads the center of a face.
 *
 * @param polygon The face to read.
 *
 * @returns The average of its corners.
 */
function centerOf(polygon: ArxPolygon): Point {
  const count = cornerCountOf(polygon)
  let x = 0
  let y = 0
  let z = 0

  for (let index = 0; index < count; index = index + 1) {
    const vertex = polygon.vertices[index]

    if (vertex !== undefined) {
      x = x + vertex.x
      y = y + vertex.y
      z = z + vertex.z
    }
  }

  return { x: x / count, y: y / count, z: z / count }
}

/**
 * Reads the bounding box of a face.
 *
 * @param polygon The face to read.
 *
 * @returns The minimum and maximum corners of its box.
 */
function boundsOf(polygon: ArxPolygon): { readonly min: Point; readonly max: Point } {
  const count = cornerCountOf(polygon)
  const first = positionOf(polygon.vertices[0] ?? { x: 0, y: 0, z: 0, u: 0, v: 0, llfColorIdx: 0 })
  let min = first
  let max = first

  for (let index = 1; index < count; index = index + 1) {
    const vertex = polygon.vertices[index]

    if (vertex !== undefined) {
      const point = positionOf(vertex)

      min = {
        x: Math.min(min.x, point.x),
        y: Math.min(min.y, point.y),
        z: Math.min(min.z, point.z),
      }
      max = {
        x: Math.max(max.x, point.x),
        y: Math.max(max.y, point.y),
        z: Math.max(max.z, point.z),
      }
    }
  }

  return { min, max }
}

/**
 * Splits a face into the triangles the engine's face read uses.
 *
 * @param polygon The face to split.
 *
 * @returns Its one or two triangles.
 */
function trianglesOf(polygon: ArxPolygon): ReadonlyArray<readonly [Point, Point, Point]> {
  const [first, second, third, fourth] = polygon.vertices

  if (first === undefined || second === undefined || third === undefined) {
    return []
  }

  const a = positionOf(first)
  const b = positionOf(second)
  const c = positionOf(third)

  if (fourth !== undefined && isQuad(polygon)) {
    const d = positionOf(fourth)

    return [
      [a, b, c],
      [c, b, d],
    ]
  }

  return [[a, b, c]]
}

/**
 * Reads a face into the shape the player collision probe uses.
 *
 * @param polygon The face to read.
 * @param index The place of the face in the level.
 *
 * @returns The probe face.
 */
function probePolygonOf(polygon: ArxPolygon, index: number): ProbePolygon {
  const bounds = boundsOf(polygon)
  const [cellX, cellZ] = getCellCoords(polygon.vertices)

  return {
    center: centerOf(polygon),
    ...bounds,
    cellX,
    cellZ,
    index,
    polygon,
    triangles: trianglesOf(polygon),
  }
}

/**
 * Groups the probe faces into the background cells of the game.
 *
 * @param probes The faces to group.
 *
 * @returns The faces by their cell key.
 */
function buildCellsOf(probes: readonly ProbePolygon[]): Map<string, ProbePolygon[]> {
  const cells = new Map<string, ProbePolygon[]>()

  for (const probe of probes) {
    const key = `${probe.cellX}/${probe.cellZ}`
    const cell = cells.get(key)

    if (cell === undefined) {
      cells.set(key, [probe])
    } else {
      cell.push(probe)
    }
  }

  return cells
}

/**
 * Tells whether a point is within a vertical slice of the player cylinder.
 *
 * @param origin The bottom of the cylinder.
 * @param point The point to test.
 *
 * @returns True when the point is inside the cylinder.
 */
function inPlayerCylinder(origin: Point, point: Point): boolean {
  const low = Math.min(origin.y, origin.y + PLAYER_COLLISION_HEIGHT)
  const high = Math.max(origin.y, origin.y + PLAYER_COLLISION_HEIGHT)

  if (point.y < low || point.y > high) {
    return false
  }

  const dx = origin.x - point.x
  const dz = origin.z - point.z

  return Math.hypot(dx, dz) <= PLAYER_COLLISION_RADIUS
}

/**
 * Tells whether the player cylinder reaches a face, like `IsPolyInCylinder` of the engine.
 *
 * @param probe The face to test.
 * @param origin The bottom of the cylinder.
 *
 * @returns True when the cylinder hits the face.
 */
function hitsPlayerCylinderOf(probe: ProbePolygon, origin: Point): boolean {
  const { polygon } = probe

  if (origin.y + PLAYER_COLLISION_HEIGHT > probe.max.y || origin.y < probe.min.y) {
    return false
  }

  const count = cornerCountOf(polygon)
  const vertices = polygon.vertices.slice(0, count).map(positionOf)
  let nearest = Number.POSITIVE_INFINITY

  for (const vertex of vertices) {
    nearest = Math.min(nearest, Math.hypot(vertex.x - origin.x, vertex.z - origin.z))
  }

  if (nearest > Math.max(82, PLAYER_COLLISION_RADIUS)) {
    return false
  }

  const extra = PLAYER_COLLISION_RADIUS < 30 || PLAYER_COLLISION_HEIGHT > -80 || polygon.area > 5000

  if (!extra && polygon.area < 100) {
    return false
  }

  if (!extra && inPlayerCylinder(origin, probe.center)) {
    return true
  }

  for (let index = 0; index < count; index = index + 1) {
    const current = vertices[index]
    const next = vertices[(index + 1) % count]

    if (current === undefined || next === undefined) {
      continue
    }

    if (extra) {
      for (let part = 0; part < 5; part = part + 1) {
        const share = part * 0.2
        const point = {
          x: mixOf(current.x, probe.center.x, share),
          y: mixOf(current.y, probe.center.y, share),
          z: mixOf(current.z, probe.center.z, share),
        }

        if (inPlayerCylinder(origin, point)) {
          return true
        }
      }
    }

    if (extra || polygon.area > 2000) {
      const edge = { x: (current.x + next.x) / 2, y: (current.y + next.y) / 2, z: (current.z + next.z) / 2 }

      if (inPlayerCylinder(origin, edge)) {
        return true
      }

      if (extra || polygon.area > 4000) {
        const half = {
          x: (current.x + probe.center.x) / 2,
          y: (current.y + probe.center.y) / 2,
          z: (current.z + probe.center.z) / 2,
        }

        if (inPlayerCylinder(origin, half)) {
          return true
        }

        if (extra || polygon.area > 6000) {
          const further = { x: (half.x + current.x) / 2, y: (half.y + current.y) / 2, z: (half.z + current.z) / 2 }

          if (inPlayerCylinder(origin, further)) {
            return true
          }
        }
      }
    }

    if (inPlayerCylinder(origin, current)) {
      return true
    }
  }

  return false
}

/**
 * Tells whether a point is inside a face's 2D projection, like `PointIn2DPolyXZ` of the engine.
 *
 * @param probe The face to test.
 * @param x The x coordinate.
 * @param z The z coordinate.
 *
 * @returns True when the point falls inside the projection.
 */
function pointIn2DPolyOf(probe: ProbePolygon, x: number, z: number): boolean {
  const vertices = probe.polygon.vertices.slice(0, cornerCountOf(probe.polygon))
  let first = 0
  let second = 0

  for (let index = 0, previous = 2; index < 3; previous = index, index = index + 1) {
    const current = vertices[index]
    const before = vertices[previous]

    if (current === undefined || before === undefined) {
      continue
    }

    if (((current.z <= z && z < before.z) || (before.z <= z && z < current.z)) && x < crossingXOf(current, before, z)) {
      first = 1 - first
    }
  }

  if (isQuad(probe.polygon) && vertices.length === 4) {
    for (let index = 1, previous = 3; index < 4; previous = index, index = index + 1) {
      const current = vertices[index]
      const before = vertices[previous]

      if (current === undefined || before === undefined) {
        continue
      }

      if (
        ((current.z <= z && z < before.z) || (before.z <= z && z < current.z)) &&
        x < crossingXOf(current, before, z)
      ) {
        second = 1 - second
      }
    }
  }

  return first + second > 0
}

/**
 * Reads the height of a face at a point of its projection, like `GetTruePolyY` of the engine.
 *
 * @param probe The face to read.
 * @param x The x coordinate.
 * @param z The z coordinate.
 *
 * @returns The height, or `undefined` for a face without a horizontal normal component.
 */
function heightOf(probe: ProbePolygon, x: number, z: number): number | undefined {
  const [first, second, third] = probe.polygon.vertices

  if (first === undefined || second === undefined || third === undefined) {
    return undefined
  }

  const ab = { x: second.x - first.x, y: second.y - first.y, z: second.z - first.z }
  const ac = { x: third.x - first.x, y: third.y - first.y, z: third.z - first.z }
  const normal = crossOf(ab, ac)

  if (normal.y === 0) {
    return undefined
  }

  const xPart = (first.x - x) * normal.x
  const yPart = first.y * normal.y
  const zPart = (first.z - z) * normal.z
  const y = (xPart + yPart + zPart) / normal.y

  return Math.min(probe.max.y, Math.max(probe.min.y, y))
}

/**
 * Tells whether a point is inside a box of the XZ plane.
 *
 * @param point The point to test.
 * @param minX The low x edge.
 * @param maxX The high x edge.
 * @param minZ The low z edge.
 * @param maxZ The high z edge.
 *
 * @returns True when the point is in the box.
 */
function inBoxOf(point: XZPoint, minX: number, maxX: number, minZ: number, maxZ: number): boolean {
  return point.x >= minX && point.x <= maxX && point.z >= minZ && point.z <= maxZ
}

/**
 * Builds the polygon list of one background cell the way `EERIEPOLY_Compute_PolyIn` does.
 *
 * @param tileX The x cell.
 * @param tileZ The z cell.
 * @param cells The faces by their source cell.
 * @param cache The already built cell lists.
 *
 * @returns The faces the cell's polygon lookup reads.
 */
function polyInOfTile(
  tileX: number,
  tileZ: number,
  cells: Map<string, ProbePolygon[]>,
  cache: Map<string, ProbePolygon[]>,
): ProbePolygon[] {
  const key = `${tileX}/${tileZ}`
  const cached = cache.get(key)

  if (cached !== undefined) {
    return cached
  }

  const found = new Map<number, ProbePolygon>()
  const minX = Math.max(tileX - 2, 0)
  const minZ = Math.max(tileZ - 2, 0)
  const maxX = Math.min(tileX + 2, CELL_COUNT - 1)
  const maxZ = Math.min(tileZ + 2, CELL_COUNT - 1)
  const tileLeft = tileX * CELL_SIZE
  const tileTop = tileZ * CELL_SIZE
  const boxMinX = tileLeft - 10
  const boxMaxX = boxMinX + 120
  const boxMinZ = tileTop - 10
  const boxMaxZ = boxMinZ + 120
  const boxCenterX = tileLeft + 50
  const boxCenterZ = tileTop + 50

  for (let z = minZ; z < maxZ; z = z + 1) {
    for (let x = minX; x < maxX; x = x + 1) {
      for (const probe of cells.get(`${x}/${z}`) ?? []) {
        if (Math.hypot(probe.center.x - boxCenterX, probe.center.z - boxCenterZ) > 120) {
          continue
        }

        const count = cornerCountOf(probe.polygon)
        let inside = inBoxOf(probe.center, boxMinX, boxMaxX, boxMinZ, boxMaxZ)

        if (!inside) {
          for (let corner = 0; corner < count; corner = corner + 1) {
            const vertex = probe.polygon.vertices[corner]

            if (vertex === undefined) {
              continue
            }

            if (inBoxOf(vertex, boxMinX, boxMaxX, boxMinZ, boxMaxZ)) {
              inside = true
              break
            }

            const middle = { x: (vertex.x + probe.center.x) / 2, z: (vertex.z + probe.center.z) / 2 }

            if (inBoxOf(middle, boxMinX, boxMaxX, boxMinZ, boxMaxZ)) {
              inside = true
              break
            }
          }
        }

        if (inside) {
          found.set(probe.index, probe)
        }
      }
    }
  }

  const result = found.values().toArray()

  cache.set(key, result)

  return result
}

/**
 * Tells whether the engine's `CheckInPoly` fallback finds a floor under a point.
 *
 * @param point The point to test.
 * @param cells The faces by their source cell.
 * @param cache The already built cell lists.
 *
 * @returns True when a face is found under the point.
 */
function checkInPolyHitAt(
  point: Point,
  cells: Map<string, ProbePolygon[]>,
  cache: Map<string, ProbePolygon[]>,
): boolean {
  const tileX = Math.trunc(point.x / CELL_SIZE)
  const tileZ = Math.trunc(point.z / CELL_SIZE)

  if (tileX <= 0 || tileX >= CELL_COUNT - 1 || tileZ <= 0 || tileZ >= CELL_COUNT - 1) {
    return false
  }

  const tileLeft = tileX * CELL_SIZE
  const tileTop = tileZ * CELL_SIZE
  const rx = point.x - tileLeft
  const rz = point.z - tileTop
  let minX: number
  let maxX: number
  let minZ: number
  let maxZ: number

  if (rx < -40) {
    minX = tileX - 1
    maxX = tileX - 1
  } else if (rx < 40) {
    minX = tileX - 1
    maxX = tileX
  } else if (rx > 60) {
    minX = tileX
    maxX = tileX + 1
  } else {
    minX = tileX
    maxX = tileX
  }

  if (rz < -40) {
    minZ = tileZ - 1
    maxZ = tileZ - 1
  } else if (rz < 40) {
    minZ = tileZ - 1
    maxZ = tileZ
  } else if (rz > 60) {
    minZ = tileZ
    maxZ = tileZ + 1
  } else {
    minZ = tileZ
    maxZ = tileZ
  }

  for (let z = minZ; z <= maxZ; z = z + 1) {
    for (let x = minX; x <= maxX; x = x + 1) {
      for (const probe of polyInOfTile(x, z, cells, cache)) {
        if ((probe.polygon.flags & SKIP_FLAGS) !== 0) {
          continue
        }

        if (point.x < probe.min.x || point.x > probe.max.x || point.z < probe.min.z || point.z > probe.max.z) {
          continue
        }

        if (probe.max.y < point.y) {
          continue
        }

        if (!pointIn2DPolyOf(probe, point.x, point.z)) {
          continue
        }

        const y = heightOf(probe, point.x, point.z)

        if (y !== undefined && y >= point.y) {
          return true
        }
      }
    }
  }

  return false
}

/**
 * Tells whether the cell search around a point skips the cell of a face, like the engine's cell loop.
 *
 * @param probe The face to test.
 * @param point The point of the player's base.
 *
 * @returns True when the game's cell loop does not read the cell of the face.
 */
function cellSearchMissesOf(probe: ProbePolygon, point: Point): boolean {
  const cellX = Math.trunc(point.x / CELL_SIZE)
  const cellZ = Math.trunc(point.z / CELL_SIZE)
  const range = Math.trunc((PLAYER_COLLISION_RADIUS + 100) / CELL_SIZE)
  let nearest = Number.POSITIVE_INFINITY

  for (const corner of [
    { x: probe.cellX * CELL_SIZE, z: probe.cellZ * CELL_SIZE },
    { x: (probe.cellX + 1) * CELL_SIZE, z: probe.cellZ * CELL_SIZE },
    { x: probe.cellX * CELL_SIZE, z: (probe.cellZ + 1) * CELL_SIZE },
    { x: (probe.cellX + 1) * CELL_SIZE, z: (probe.cellZ + 1) * CELL_SIZE },
  ]) {
    nearest = Math.min(nearest, Math.hypot(corner.x - point.x, corner.z - point.z))
  }

  if (nearest > Math.max(82, PLAYER_COLLISION_RADIUS)) {
    return true
  }

  return Math.abs(cellX - probe.cellX) > range || Math.abs(cellZ - probe.cellZ) > range
}

/**
 * Tells whether any background face, or the engine's floor fallback, catches a point.
 *
 * @param point The point of the player's base.
 * @param cells The faces by their source cell.
 * @param cache The already built cell lists.
 *
 * @returns True when the background collision finds something.
 */
function backgroundHitAt(
  point: Point,
  cells: Map<string, ProbePolygon[]>,
  cache: Map<string, ProbePolygon[]>,
): boolean {
  const cellX = Math.trunc(point.x / CELL_SIZE)
  const cellZ = Math.trunc(point.z / CELL_SIZE)
  const range = Math.trunc((PLAYER_COLLISION_RADIUS + 100) / CELL_SIZE)

  for (let z = Math.max(0, cellZ - range); z <= Math.min(CELL_COUNT - 1, cellZ + range); z = z + 1) {
    for (let x = Math.max(0, cellX - range); x <= Math.min(CELL_COUNT - 1, cellX + range); x = x + 1) {
      let nearest = Number.POSITIVE_INFINITY

      for (const corner of [
        { x: x * CELL_SIZE, z: z * CELL_SIZE },
        { x: (x + 1) * CELL_SIZE, z: z * CELL_SIZE },
        { x: x * CELL_SIZE, z: (z + 1) * CELL_SIZE },
        { x: (x + 1) * CELL_SIZE, z: (z + 1) * CELL_SIZE },
      ]) {
        nearest = Math.min(nearest, Math.hypot(corner.x - point.x, corner.z - point.z))
      }

      if (nearest > Math.max(82, PLAYER_COLLISION_RADIUS)) {
        continue
      }

      for (const probe of cells.get(`${x}/${z}`) ?? []) {
        if ((probe.polygon.flags & SKIP_FLAGS) !== 0) {
          continue
        }

        if (hitsPlayerCylinderOf(probe, point)) {
          return true
        }
      }
    }
  }

  return checkInPolyHitAt({ x: point.x, y: point.y + PLAYER_COLLISION_HEIGHT, z: point.z }, cells, cache)
}

/**
 * Reads the interior sample points of a face: the triangle grid without its boundary.
 *
 * @param probe The face to sample.
 *
 * @returns The points of the face the player collision probe tests.
 */
function samplePointsOf(probe: ProbePolygon): Point[] {
  const points: Point[] = []
  const seen = new Set<string>()

  for (const [a, b, c] of probe.triangles) {
    for (let row = 0; row <= SAMPLE_STEPS; row = row + 1) {
      for (let column = 0; column <= SAMPLE_STEPS - row; column = column + 1) {
        if (row === 0 || column === 0 || row + column === SAMPLE_STEPS) {
          continue
        }

        const u = row / SAMPLE_STEPS
        const v = column / SAMPLE_STEPS
        const w = 1 - u - v
        const point = weightedPointOf(a, b, c, w, u, v)
        const key = `${Math.round(point.x * 1000)}/${Math.round(point.y * 1000)}/${Math.round(point.z * 1000)}`

        if (!seen.has(key)) {
          seen.add(key)
          points.push(point)
        }
      }
    }
  }

  return points
}

/**
 * Reads the faces the player cylinder still misses inside the face.
 *
 * @remarks
 * The probe follows `CheckAnythingInCylinder` and `IsPolyInCylinder` of Arx Libertatis with the collision metrics of
 * the player. It includes the `CheckInPoly` fallback at the top of the cylinder and leaves out the points on the face
 * boundary: the engine's 2D tests use strict boundaries, so a point exactly on an edge is not a support point of the
 * face, yet the player does not stand with its base exactly on that mathematical edge. A face is returned when at least
 * one interior sample point is found by neither a background face nor that fallback.
 *
 * @param polygons The level's faces.
 *
 * @returns The indices of the faces the player cylinder misses inside the face.
 */
export function playerCollisionProblemFaceIndicesOf(polygons: readonly ArxPolygon[]): ReadonlySet<number> {
  const probes = polygons.map(probePolygonOf)
  const cells = buildCellsOf(probes)
  const cache = new Map<string, ProbePolygon[]>()
  const problems = new Set<number>()

  for (const probe of probes) {
    if ((probe.polygon.flags & SKIP_FLAGS) !== 0 || probe.polygon.area < 100) {
      continue
    }

    for (const point of samplePointsOf(probe)) {
      if (!cellSearchMissesOf(probe, point) && hitsPlayerCylinderOf(probe, point)) {
        continue
      }

      if (!backgroundHitAt(point, cells, cache)) {
        problems.add(probe.index)
        break
      }
    }
  }

  return problems
}
