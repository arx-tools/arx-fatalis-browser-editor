import type { ArxPolygon } from 'arx-convert/types'
import { CsgError, unionOf, type CsgOptions } from '../csg/csg.ts'
import { isClosedVolume, signedVolumeOf } from '../csg/volume.ts'
import { uniteCoincidentFacesOf } from './union.ts'

/**
 * The six sides of a room, in the coordinates of the level.
 */
export type RoomsSolidBounds = {
  /**
   * The side of the room with the smaller `x`.
   */
  readonly x0: number
  /**
   * The side of the room with the larger `x`.
   */
  readonly x1: number
  /**
   * The floor of the room.
   */
  readonly yFloor: number
  /**
   * The ceiling of the room (the game's `y` grows downward, so this is the smaller one).
   */
  readonly yCeil: number
  /**
   * The side of the room with the smaller `z`.
   */
  readonly z0: number
  /**
   * The side of the room with the larger `z`.
   */
  readonly z1: number
}

/**
 * One room of a source: its faces, and the box they are placed in.
 */
export type RoomsSolid = {
  /**
   * The faces of the room, in the order the builder made them: what the level shows of it.
   */
  readonly polygons: readonly ArxPolygon[]
  /**
   * The box of the room, which is what the overlap of two rooms is read from.
   */
  readonly bounds: RoomsSolidBounds
  /**
   * The room as a **closed** volume, which is what the CSG works with.
   *
   * @remarks
   * The CSG needs a solid, and a source of the old generator is full of open rooms: an outside plane has no ceiling and
   * no wall on one of its sides. The brush is the box of the room with every face of its definition filled (the faces it
   * leaves out get the missing texture), and `filled` names the ones it added: they close the volume for the union, and
   * they are not surfaces of the level, so the union drops them from its result (2026-12-08, the owner: the windows of a
   * source came back as walls at a tile size where the faces of the two rooms do not line up for the naive union).
   */
  readonly solid: {
    readonly polygons: readonly ArxPolygon[]
    readonly filled: ReadonlySet<ArxPolygon>
  }
}

/**
 * Tells whether the brush of a room is a volume the CSG can work with.
 *
 * @remarks
 * A brush is closed when every edge of it meets one other face, and the library needs a volume: a phantom room of a
 * source (a room of a zero size, the offset of the old format) closes no volume, and it joins the level as it is.
 *
 * @param room The room to read.
 *
 * @returns True when the room is a closed volume with a volume.
 */
function isSolidOf(room: RoomsSolid): boolean {
  return isClosedVolume(room.solid.polygons) && Math.abs(signedVolumeOf(room.solid.polygons)) > 0
}

/**
 * Tells whether a room of a group is a volume the CSG can work with.
 *
 * @param room The room to read, or the hole a group of a missing solid leaves.
 *
 * @returns True when the room is a closed volume with a volume.
 */
function hasSolid(room: RoomsSolid | undefined): room is RoomsSolid {
  return room !== undefined && isSolidOf(room)
}

/**
 * How close two numbers have to be to count as the same place, in game units.
 */
const EPSILON = 1e-3

/**
 * Tells whether two rooms of a source are worth a CSG operation.
 *
 * @remarks
 * The rooms of a source are boxes, and two of them are joined when they **share a volume** or when their faces **touch
 * over a part** of one of them. A volume overlap is the case the CSG was written for (the `cursor move -50` of the
 * sample). A **partial** face touch (two rooms placed side by side with an offset that is not a tile) leaves the two
 * walls of the shared face in the level: the naive union only takes out the fully coincident faces, and the two walls
 * are not the same rectangle; the CSG union of the two closed boxes cuts the opening (2026-12-08, the owner: the two
 * rooms of `cursor move 0 0 7` and `x++`). A **full** face touch (the two faces are the same rectangle) is the naive
 * union's case: the source tiles of the two sides coincide, and both faces go; the CSG would split the grid of the
 * touched face for nothing, so the pair stays out of the group.
 *
 * An edge, a corner or a gap is not a joining: the naive union has nothing to take out there, and the CSG of two boxes
 * that only meet at an edge is not a solid. A room with a zero side (a plane) gives no face either.
 *
 * @param one The box of a room.
 * @param other The box of another room.
 *
 * @returns True when the two boxes share a volume, or touch over a part of a face.
 */
function joins(one: RoomsSolidBounds, other: RoomsSolidBounds): boolean {
  const x = Math.min(one.x1, other.x1) - Math.max(one.x0, other.x0)
  const y = Math.min(one.yFloor, other.yFloor) - Math.max(one.yCeil, other.yCeil)
  const z = Math.min(one.z1, other.z1) - Math.max(one.z0, other.z0)
  const lengths = [x, y, z]
  const positive = lengths.filter((length) => {
    return length > EPSILON
  }).length

  if (positive === 3) {
    return true
  }

  if (positive !== 2) {
    return false
  }

  if (
    lengths.some((length) => {
      return length < -EPSILON
    })
  ) {
    return false
  }

  // a face touch: the plane is the **zero** length, and the shared rectangle is the two positive ones; the face of a
  // room on that side is the two extents of the room. A shared rectangle that covers both faces is the naive union's; a
  // smaller one is the CSG's
  let shared: number
  let firstFace: number
  let secondFace: number

  if (Math.abs(x) <= EPSILON) {
    shared = y * z
    firstFace = (one.yFloor - one.yCeil) * (one.z1 - one.z0)
    secondFace = (other.yFloor - other.yCeil) * (other.z1 - other.z0)
  } else if (Math.abs(y) <= EPSILON) {
    shared = x * z
    firstFace = (one.x1 - one.x0) * (one.z1 - one.z0)
    secondFace = (other.x1 - other.x0) * (other.z1 - other.z0)
  } else {
    shared = x * y
    firstFace = (one.x1 - one.x0) * (one.yFloor - one.yCeil)
    secondFace = (other.x1 - other.x0) * (other.yFloor - other.yCeil)
  }

  return shared < firstFace - EPSILON || shared < secondFace - EPSILON
}

/**
 * Reads the groups of the rooms that overlap one another.
 *
 * @remarks
 * The rooms are nodes of a graph, and two of them are joined when their boxes share a volume: a group is a component of
 * that graph (a room that overlaps one member of a group is in the group, even when it does not overlap the first one).
 * Only a group of two or more is worth a CSG operation; a room on its own is just its faces.
 *
 * @param solids The rooms of the source.
 *
 * @returns The indices of the rooms, grouped, in the order of their first member.
 */
export function groupsOf(solids: readonly RoomsSolid[]): number[][] {
  const parents = solids.map((_solid, at) => {
    return at
  })

  /**
   * Reads the root of a room of the graph.
   *
   * @param at The room to read.
   * @returns The root of its group.
   */
  function rootOf(at: number): number {
    let root = at

    while (parents[root] !== root) {
      root = parents[root] ?? root
    }

    let walk = at

    while (parents[walk] !== root) {
      const next = parents[walk] ?? root
      parents[walk] = root
      walk = next
    }

    return root
  }

  for (const [at, one] of solids.entries()) {
    for (let other = at + 1; other < solids.length; other = other + 1) {
      const second = solids[other]

      if (second === undefined || !joins(one.bounds, second.bounds)) {
        continue
      }

      const firstRoot = rootOf(at)
      const secondRoot = rootOf(other)

      if (firstRoot !== secondRoot) {
        parents[secondRoot] = firstRoot
      }
    }
  }

  const groups = Map.groupBy(solids.keys(), (at) => {
    return rootOf(at)
  })

  return groups.values().toArray()
}

/**
 * Pushes the faces the level shows of the rooms of a group.
 *
 * @param polygons The faces of the level, so far.
 * @param rooms The rooms of the group, in the order of the source.
 * @param joined The rooms a CSG operation took, whose faces are its result instead (every room when there is none).
 */
function pushRoomsOf(
  polygons: ArxPolygon[],
  rooms: ReadonlyArray<RoomsSolid | undefined>,
  joined?: ReadonlySet<RoomsSolid>,
): void {
  for (const room of rooms) {
    if (room === undefined || joined?.has(room) === true) {
      continue
    }

    for (const polygon of room.polygons) {
      polygons.push(polygon)
    }
  }
}

/**
 * Joins the rooms of a source into one level.
 *
 * @remarks
 * The rooms of a source are boxes, and two of them may overlap: the `cursor move` of the sample moves the second room
 * fifty units into the first one, and a naive removal of the fully coincident faces leaves both walls there and takes a
 * strip of the floor out. This is the real union of the **closed** boxes: every room of a group is a closed volume for
 * the CSG (the faces its definition leaves out are filled, and the union drops the filled ones from its result), so a
 * room of a source of the old generator, an outside plane with no ceiling, is joined like the others (2026-12-08, the
 * owner: the openings of the windows of such a source stayed walls at the default tile size, where the two faces of a
 * meeting are split differently and the naive union could not match them).
 *
 * The faces of the rooms that do not overlap are passed through as they are, and the naive union runs on the result at
 * the end: a shared wall of two rooms that only touch is still taken out, the way the old generator did it. A group the
 * CSG can not run on (a self-intersecting shape, a library failure) falls back to its own faces and the naive union, so a
 * source of an author never breaks the editor. A phantom room (a room of a zero size) encloses no volume: it keeps its
 * faces as they are.
 *
 * @param solids The rooms of the source, in the order of the source.
 * @param options How the CSG makes its quads (the `.rooms` builder asks for the axis-aligned ones).
 *
 * @returns The faces of the level, without the faces the union takes out.
 *
 * @throws When the CSG fails with an error that is not a {@link CsgError}.
 */
/**
 * Joins the rooms of one group of the union.
 *
 * @remarks
 * The rooms of the group the CSG can work with go through it (a room of a zero size, a phantom of the old format, is no
 * volume and keeps its faces), and the faces the brushes are closed with are dropped from the result: they are the
 * missing texture of a definition, a volume for the CSG and not a surface of the level.
 *
 * @param rooms The rooms of the group, in the order of the source.
 * @param options How the CSG makes its quads.
 *
 * @returns The faces of the group, before the naive union of the level.
 *
 * @throws When the CSG fails with an error that is not a {@link CsgError}.
 */
export function unionGroupOf(rooms: ReadonlyArray<RoomsSolid | undefined>, options: CsgOptions = {}): ArxPolygon[] {
  const polygons: ArxPolygon[] = []
  const closed = rooms.filter(hasSolid)
  const joined = new Set(closed)

  if (closed.length > 1) {
    // the faces the brushes are closed with are not surfaces of the level: the union drops them from its result
    const filled = new Set<ArxPolygon>()

    for (const room of closed) {
      for (const polygon of room.solid.filled) {
        filled.add(polygon)
      }
    }

    try {
      for (const polygon of unionOf(
        closed.map((room) => {
          return room.solid.polygons
        }),
        {
          ...options,
          keepOf: (polygon) => {
            return !filled.has(polygon)
          },
        },
      )) {
        polygons.push(polygon)
      }

      pushRoomsOf(polygons, rooms, joined)

      return polygons
    } catch (error) {
      if (!(error instanceof CsgError)) {
        throw error
      }
    }
  }

  // the rooms the CSG does not join keep the faces the level shows of them
  const faces: ArxPolygon[] = []

  pushRoomsOf(faces, rooms)

  return faces
}

export function uniteRoomsOf(solids: readonly RoomsSolid[], options: CsgOptions = {}): ArxPolygon[] {
  const polygons: ArxPolygon[] = []

  for (const group of groupsOf(solids)) {
    for (const polygon of unionGroupOf(
      group.map((at) => {
        return solids[at]
      }),
      options,
    )) {
      polygons.push(polygon)
    }
  }

  return uniteCoincidentFacesOf(polygons)
}
