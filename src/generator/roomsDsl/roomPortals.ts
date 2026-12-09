import type { ArxPolygon, ArxPortal, ArxVector3 } from 'arx-convert/types'
import { portalOfQuad } from '../portals.ts'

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
 * One room of a source, as the portals of the level read it: the box and the faces the level shows of it.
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
}

/**
 * The height of a portal between two flat rooms, in the units of the game.
 *
 * @remarks
 * A flat room is a floor with `wall off` and `ceiling off`: two of them meet along an edge, and there is no wall whose
 * height the opening could take. The owner's rule (2026-12-08) is three metres for those, twice the height of a door.
 */
export const FLAT_PORTAL_HEIGHT = 300

/**
 * How close two numbers have to be to count as the same place, in game units.
 */
const EPSILON = 1e-3

/**
 * The center of the box of a room.
 *
 * @param bounds The box of the room.
 *
 * @returns The point in the middle of the box.
 */
function centerOf(bounds: RoomsSolidBounds): ArxVector3 {
  return {
    x: (bounds.x0 + bounds.x1) / 2,
    y: (bounds.yFloor + bounds.yCeil) / 2,
    z: (bounds.z0 + bounds.z1) / 2,
  }
}

/**
 * Reads the room number of a solid.
 *
 * @param solid A room of the source.
 *
 * @returns The room its faces belong to.
 */
function roomOf(solid: RoomsSolid): number {
  return solid.polygons[0]?.room ?? 0
}

/**
 * Tells whether a room has a face on a plane of an axis.
 *
 * @remarks
 * The face of a room on the plane of a shared wall is what tells a wall from a flat meeting: a room with a wall there
 * has a polygon whose vertices all sit on the plane and whose normal runs along the axis. A floor has no such face on
 * the side of the room: its vertices span the room, so only some of them are on the plane.
 *
 * @param solid The room to read.
 * @param axis The axis of the plane.
 * @param value The place of the plane on the axis.
 *
 * @returns True when the room has a face on the plane.
 */
function hasFaceAt(solid: RoomsSolid, axis: 'x' | 'y' | 'z', value: number): boolean {
  return solid.polygons.some((polygon) => {
    return (
      Math.abs(polygon.norm[axis]) > 0.5 &&
      polygon.vertices.every((vertex) => {
        return Math.abs(vertex[axis] - value) <= EPSILON
      })
    )
  })
}

/**
 * Builds the portal of two rooms that overlap with a volume, if they do.
 *
 * @remarks
 * Two boxes that share a volume meet nowhere: the union takes the faces inside each other out, and the air of the two is
 * one space. The portal is a plane of that space where the room of the walker changes: the middle of the overlap on
 * the axis it is thinnest, the way the two rooms go into each other, with the quad of the overlap there (2026-12-08,
 * the owner's decision: a symmetric plane, no room preferred).
 *
 * @param one A room of the source.
 * @param other Another room of the source.
 *
 * @returns The portal, or `undefined` when the two rooms share no volume.
 */
function portalOfOverlap(one: RoomsSolid, other: RoomsSolid): ArxPortal | undefined {
  const bounds = {
    x0: Math.max(one.bounds.x0, other.bounds.x0),
    x1: Math.min(one.bounds.x1, other.bounds.x1),
    yFloor: Math.max(one.bounds.yFloor, other.bounds.yFloor),
    // the ceiling of a room is below its floor on the y axis of the game: the overlap takes the higher of the two
    yCeil: Math.max(one.bounds.yCeil, other.bounds.yCeil),
    z0: Math.max(one.bounds.z0, other.bounds.z0),
    z1: Math.min(one.bounds.z1, other.bounds.z1),
  }
  // the floor of a room is above its ceiling on the y axis of the game
  const sizes = { x: bounds.x1 - bounds.x0, y: bounds.yFloor - bounds.yCeil, z: bounds.z1 - bounds.z0 }

  if (sizes.x <= EPSILON || sizes.y <= EPSILON || sizes.z <= EPSILON) {
    return undefined
  }

  let thin: 'x' | 'y' | 'z' = 'x'

  if (sizes.y < sizes[thin]) {
    thin = 'y'
  }

  if (sizes.z < sizes[thin]) {
    thin = 'z'
  }

  let corners: [ArxVector3, ArxVector3, ArxVector3, ArxVector3]

  if (thin === 'x') {
    const planeX = (bounds.x0 + bounds.x1) / 2

    corners = [
      { x: planeX, y: bounds.yFloor, z: bounds.z0 },
      { x: planeX, y: bounds.yFloor, z: bounds.z1 },
      { x: planeX, y: bounds.yCeil, z: bounds.z0 },
      { x: planeX, y: bounds.yCeil, z: bounds.z1 },
    ]
  } else if (thin === 'y') {
    const planeY = (bounds.yFloor + bounds.yCeil) / 2

    corners = [
      { x: bounds.x0, y: planeY, z: bounds.z0 },
      { x: bounds.x1, y: planeY, z: bounds.z0 },
      { x: bounds.x0, y: planeY, z: bounds.z1 },
      { x: bounds.x1, y: planeY, z: bounds.z1 },
    ]
  } else {
    const planeZ = (bounds.z0 + bounds.z1) / 2

    corners = [
      { x: bounds.x0, y: bounds.yFloor, z: planeZ },
      { x: bounds.x1, y: bounds.yFloor, z: planeZ },
      { x: bounds.x0, y: bounds.yCeil, z: planeZ },
      { x: bounds.x1, y: bounds.yCeil, z: planeZ },
    ]
  }

  return portalOfQuad(corners, roomOf(one), roomOf(other), centerOf(one.bounds))
}

/**
 * Builds the portal of two rooms that touch over a face, if they do.
 *
 * @remarks
 * This is the touching case of the portal generation: two boxes side by side share a face, the union takes the shared
 * wall out, and the portal is the rectangle of that face. The height is the opening: the full overlap of the two
 * rooms' heights when the shared face has a wall (a wall of either room), and {@link FLAT_PORTAL_HEIGHT} when neither
 * room has a wall there (a flat meeting of two floors). The rooms that share a volume have no face to share:
 * {@link portalOfOverlap} builds their portal inside the space the two make.
 *
 * @param one A room of the source.
 * @param other Another room of the source.
 *
 * @returns The portal, or `undefined` when the two rooms do not touch over a face.
 */
function portalOf(one: RoomsSolid, other: RoomsSolid): ArxPortal | undefined {
  const x = Math.min(one.bounds.x1, other.bounds.x1) - Math.max(one.bounds.x0, other.bounds.x0)
  const y = Math.min(one.bounds.yFloor, other.bounds.yFloor) - Math.max(one.bounds.yCeil, other.bounds.yCeil)
  const z = Math.min(one.bounds.z1, other.bounds.z1) - Math.max(one.bounds.z0, other.bounds.z0)
  const lengths = [x, y, z]
  const touching = lengths.filter((length) => {
    return Math.abs(length) <= EPSILON
  }).length

  if (touching === 0) {
    // the boxes share a volume: the air of the two is one space, and the portal is a plane inside it
    return portalOfOverlap(one, other)
  }

  if (touching !== 1) {
    return undefined
  }

  if (
    lengths.some((length) => {
      return length < -EPSILON
    })
  ) {
    return undefined
  }

  const roomA = roomOf(one)
  const roomB = roomOf(other)
  const centerA = centerOf(one.bounds)
  const bottom = Math.min(one.bounds.yFloor, other.bounds.yFloor)
  const top = Math.max(one.bounds.yCeil, other.bounds.yCeil)
  const xMin = Math.max(one.bounds.x0, other.bounds.x0)
  const xMax = Math.min(one.bounds.x1, other.bounds.x1)
  const zMin = Math.max(one.bounds.z0, other.bounds.z0)
  const zMax = Math.min(one.bounds.z1, other.bounds.z1)
  let corners: [ArxVector3, ArxVector3, ArxVector3, ArxVector3]

  if (Math.abs(x) <= EPSILON) {
    let planeX = (one.bounds.x0 + other.bounds.x1) / 2

    if (Math.abs(one.bounds.x1 - other.bounds.x0) <= EPSILON) {
      planeX = one.bounds.x1
    }

    const wall = hasFaceAt(one, 'x', planeX) || hasFaceAt(other, 'x', planeX)
    let low = bottom - FLAT_PORTAL_HEIGHT

    if (wall) {
      low = top
    }

    if (bottom - low <= EPSILON) {
      return undefined
    }

    corners = [
      { x: planeX, y: bottom, z: zMin },
      { x: planeX, y: bottom, z: zMax },
      { x: planeX, y: low, z: zMin },
      { x: planeX, y: low, z: zMax },
    ]
  } else if (Math.abs(z) <= EPSILON) {
    let planeZ = (one.bounds.z0 + other.bounds.z1) / 2

    if (Math.abs(one.bounds.z1 - other.bounds.z0) <= EPSILON) {
      planeZ = one.bounds.z1
    }

    const wall = hasFaceAt(one, 'z', planeZ) || hasFaceAt(other, 'z', planeZ)
    let low = bottom - FLAT_PORTAL_HEIGHT

    if (wall) {
      low = top
    }

    if (bottom - low <= EPSILON) {
      return undefined
    }

    corners = [
      { x: xMin, y: bottom, z: planeZ },
      { x: xMax, y: bottom, z: planeZ },
      { x: xMin, y: low, z: planeZ },
      { x: xMax, y: low, z: planeZ },
    ]
  } else {
    let planeY = (one.bounds.yFloor + other.bounds.yCeil) / 2

    if (Math.abs(one.bounds.yCeil - other.bounds.yFloor) <= EPSILON) {
      planeY = one.bounds.yCeil
    }

    corners = [
      { x: xMin, y: planeY, z: zMin },
      { x: xMax, y: planeY, z: zMin },
      { x: xMin, y: planeY, z: zMax },
      { x: xMax, y: planeY, z: zMax },
    ]
  }

  return portalOfQuad(corners, roomA, roomB, centerA)
}

/**
 * Builds the portals of the rooms of a `.rooms` source that touch over a face.
 *
 * @remarks
 * Every pair of rooms is read, and a pair that touches over a face, or shares a volume, gets one portal. The portals
 * join the room numbers of the faces, one room per `room add`.
 *
 * @param solids The rooms of the source, with the box of each.
 *
 * @returns The portals of the rooms that meet.
 */
export function portalsOfRooms(solids: readonly RoomsSolid[]): ArxPortal[] {
  const portals: ArxPortal[] = []

  for (let index = 0; index < solids.length; index++) {
    for (let other = index + 1; other < solids.length; other++) {
      const portal = portalOf(solids[index], solids[other])

      if (portal !== undefined) {
        portals.push(portal)
      }
    }
  }

  return portals
}
