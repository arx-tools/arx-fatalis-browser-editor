import { Ray, Vector3, Vector4, type Box3, type Camera, type Vector2 } from 'three'

/**
 * How far from the middle of the view the handle may stand, in the units of the clip space.
 *
 * @remarks
 * The handle is drawn over the selection, and its arrows reach a little farther than the middle of it: a place that
 * projects this close to the edge of the view is the last one whose handles are still inside the canvas. The margin
 * stays in the middle of the view on both axes: a handle pulled to the very edge of the canvas sits in a corner of it,
 * which the author has to look away from the mesh to find (2026-11-27, the owner).
 */
const VIEW_MARGIN = 0.55

/**
 * Reads where the handle stands: on its point of the selection, and as close to the middle of the view as the place
 * allows.
 *
 * @remarks
 * A point of a big selection (or a camera turned away from it) can leave the view: the author would have to zoom out to
 * reach the arrows, and lose the precision the zoom gave. So the handle keeps its point while that point is on the view,
 * and when it is not, the point is **pulled toward the middle** of the view, as far as the canvas allows (the margin
 * keeps the arrows inside it) (2026-11-27, the owner; the 330 kept the margin when the common gizmo took the handle).
 *
 * The drag reads the same world units wherever the handle stands (a move of the handle along an axis is one length,
 * whatever the place of it is), so a selection moves the same way from a placed handle.
 *
 * @param camera The camera the view draws through.
 * @param point The point of the selection, in the world.
 *
 * @returns Where the handle stands: the point itself when it is on the view, or the nearest place to the middle.
 */
export function gizmoPlaceOf(camera: Camera, point: Vector3): Vector3 {
  const projected = point.clone().project(camera)
  const onView = Math.abs(projected.x) <= VIEW_MARGIN && Math.abs(projected.y) <= VIEW_MARGIN && projected.z <= 1

  if (onView) {
    return point.clone()
  }

  // the nearest place to the middle of the view (a point behind the camera goes to the far plane, where the handle still
  // stands in front of the level: the gizmo draws over it)
  const pulled = new Vector3(
    Math.max(-VIEW_MARGIN, Math.min(VIEW_MARGIN, projected.x)),
    Math.max(-VIEW_MARGIN, Math.min(VIEW_MARGIN, projected.y)),
    Math.min(projected.z, 0.9999),
  )

  return pulled.unproject(camera)
}

/**
 * A point of the surface of the box of the selection.
 *
 * @remarks
 * The handle of the selection rides on the surface of the box of the whole selection, whatever kind of item is selected
 * (2026-12-17, the owner). The point is kept by its place in the box, three shares from the low side to the high side,
 * the way a point of a face was kept by its face and its corners before: a drag, an undo or a model that arrives moves
 * the box, and the point goes with the same place of it.
 */
export type BoxSurfaceAnchor = {
  /**
   * The share of the X of the box, from the low side to the high side.
   */
  readonly x: number
  /**
   * The share of the Y of the box, from the low side to the high side.
   */
  readonly y: number
  /**
   * The share of the Z of the box, from the low side to the high side.
   */
  readonly z: number
}

/**
 * Reads the share of a coordinate between the low and the high side of a box.
 *
 * @param value The coordinate.
 * @param low The low side of the box on that axis.
 * @param high The high side of it.
 *
 * @returns The share of the coordinate, from zero to one; the middle of a box of no thickness on that axis.
 */
function shareOf(value: number, low: number, high: number): number {
  const extent = high - low

  if (Math.abs(extent) < 1e-9) {
    return 0.5
  }

  const share = (value - low) / extent

  return Math.max(0, Math.min(1, share))
}

/**
 * Reads the anchor of a point on the surface of a box.
 *
 * @param point The point, in the world, on the surface of the box.
 * @param box The box of the selection, in the world.
 *
 * @returns The anchor of the point: its share of each axis of the box.
 */
export function boxSurfaceAnchorOf(point: Vector3, box: Box3): BoxSurfaceAnchor {
  return {
    x: shareOf(point.x, box.min.x, box.max.x),
    y: shareOf(point.y, box.min.y, box.max.y),
    z: shareOf(point.z, box.min.z, box.max.z),
  }
}

/**
 * Reads where an anchor of the handle stands now, in the world.
 *
 * @param anchor The anchor of the handle.
 * @param box The box of the selection, in the world.
 *
 * @returns The point of the surface of the box, in the world.
 */
export function pointOfBoxSurfaceAnchor(anchor: BoxSurfaceAnchor, box: Box3): Vector3 {
  const extentX = box.max.x - box.min.x
  const extentY = box.max.y - box.min.y
  const extentZ = box.max.z - box.min.z
  const movedX = anchor.x * extentX
  const movedY = anchor.y * extentY
  const movedZ = anchor.z * extentZ

  return new Vector3(box.min.x + movedX, box.min.y + movedY, box.min.z + movedZ)
}

/**
 * A point in the normalized device coordinates of the view.
 */
type FlatPoint = {
  readonly x: number
  readonly y: number
}

/**
 * A corner of the box of the selection, as the camera of the view sees it.
 */
type ProjectedCorner = FlatPoint & {
  /**
   * The corner, in the world.
   */
  readonly corner: Vector3
  /**
   * The clip space W of the corner, for the share of a turn along an edge in the view.
   */
  readonly w: number
}

/**
 * Reads the corners of a box as the camera sees them, in normalized device coordinates.
 *
 * @param box The box of the selection, in the world.
 * @param camera The camera the view draws through.
 *
 * @returns The corners, or `undefined` when any of them is behind the camera plane: the box is not a silhouette the
 * view can read then.
 */
function projectedCornersOf(box: Box3, camera: Camera): ProjectedCorner[] | undefined {
  const { max, min } = box
  const xs = [min.x, max.x]
  const ys = [min.y, max.y]
  const zs = [min.z, max.z]
  const corners: ProjectedCorner[] = []

  for (const x of xs) {
    for (const y of ys) {
      for (const z of zs) {
        const corner = new Vector3(x, y, z)
        const view = corner.clone().applyMatrix4(camera.matrixWorldInverse)

        // a corner behind the camera plane (or on it) has no place on the view the author looks at
        if (view.z >= 0) {
          return undefined
        }

        const clip = new Vector4(view.x, view.y, view.z, 1).applyMatrix4(camera.projectionMatrix)

        if (Math.abs(clip.w) < 1e-9) {
          return undefined
        }

        corners.push({ corner, w: clip.w, x: clip.x / clip.w, y: clip.y / clip.w })
      }
    }
  }

  return corners
}

/**
 * Reads the turn of three points on the plane of the view.
 *
 * @param a The first point.
 * @param b The second point.
 * @param c The third point.
 *
 * @returns The cross product of `b - a` and `c - a`.
 */
function crossOf(a: FlatPoint, b: FlatPoint, c: FlatPoint): number {
  const abx = b.x - a.x
  const aby = b.y - a.y
  const acx = c.x - a.x
  const acy = c.y - a.y
  const first = abx * acy
  const second = aby * acx

  return first - second
}

/**
 * Reads the turn of the last two points of a hull and a new point.
 *
 * @param corners The corners of the box.
 * @param hull The hull so far, as indices of the corners.
 * @param current The new point.
 *
 * @returns The cross product, or zero when the hull is too short.
 */
function turnOf(corners: readonly ProjectedCorner[], hull: readonly number[], current: FlatPoint): number {
  const a = corners[hull.at(-2) ?? 0]
  const b = corners[hull.at(-1) ?? 0]

  if (a === undefined || b === undefined) {
    return 0
  }

  return crossOf(a, b, current)
}

/**
 * Reads the convex hull of the corners of the box in the view, the silhouette of it.
 *
 * @remarks
 * The three faces of the box toward the camera cover the silhouette of the box, and a point of the silhouette is a point
 * of those faces (2026-12-17, the owner). The hull is what says whether the crosshair looks at the box, and which edge
 * of it is nearest the crosshair when it does not.
 *
 * @param corners The corners of the box, in normalized device coordinates.
 *
 * @returns The indices of the corners on the hull, in order.
 */
function hullOf(corners: readonly ProjectedCorner[]): number[] {
  const indices = corners.map((_corner, index) => {
    return index
  })

  indices.sort((one, other) => {
    const a = corners[one]
    const b = corners[other]

    if (a === undefined || b === undefined) {
      return 0
    }

    if (a.x !== b.x) {
      return a.x - b.x
    }

    return a.y - b.y
  })

  const unique: number[] = []

  for (const index of indices) {
    const current = corners[index]

    if (current === undefined) {
      continue
    }

    const previousIndex = unique.at(-1)

    if (previousIndex !== undefined) {
      const previous = corners[previousIndex]

      if (
        previous !== undefined &&
        Math.abs(previous.x - current.x) < 1e-12 &&
        Math.abs(previous.y - current.y) < 1e-12
      ) {
        continue
      }
    }

    unique.push(index)
  }

  if (unique.length <= 2) {
    return unique
  }

  const lower: number[] = []

  for (const index of unique) {
    const current = corners[index]

    if (current === undefined) {
      continue
    }

    while (lower.length >= 2 && turnOf(corners, lower, current) <= 1e-12) {
      lower.pop()
    }

    lower.push(index)
  }

  const upper: number[] = []

  for (let position = unique.length - 1; position >= 0; position--) {
    const index = unique[position]

    if (index === undefined) {
      continue
    }

    const current = corners[index]

    if (current === undefined) {
      continue
    }

    while (upper.length >= 2 && turnOf(corners, upper, current) <= 1e-12) {
      upper.pop()
    }

    upper.push(index)
  }

  lower.pop()
  upper.pop()

  return [...lower, ...upper]
}

/**
 * The closest point of a segment of the view to a point of it.
 */
type ClosestOnSegment = {
  /**
   * How far the closest point stands from the point asked.
   */
  readonly distance: number
  /**
   * The share of the segment, from its first end to its second.
   */
  readonly share: number
}

/**
 * Reads the closest point of a segment of the view to a point of it.
 *
 * @param point The point asked.
 * @param a One end of the segment.
 * @param b The other end of it.
 *
 * @returns The distance and the share of the closest point.
 */
function closestOnSegmentOf(point: FlatPoint, a: FlatPoint, b: FlatPoint): ClosestOnSegment {
  const abx = b.x - a.x
  const aby = b.y - a.y
  const abxSquared = abx * abx
  const abySquared = aby * aby
  const lengthSquared = abxSquared + abySquared
  const apx = point.x - a.x
  const apy = point.y - a.y
  const apxTimesAbx = apx * abx
  const apyTimesAby = apy * aby
  const dot = apxTimesAbx + apyTimesAby
  let share = 0

  if (lengthSquared > 1e-12) {
    share = dot / lengthSquared
  }

  const clamped = Math.max(0, Math.min(1, share))
  const offsetX = abx * clamped
  const offsetY = aby * clamped
  const closestX = a.x + offsetX
  const closestY = a.y + offsetY
  const distanceX = closestX - point.x
  const distanceY = closestY - point.y

  return { distance: Math.hypot(distanceX, distanceY), share: clamped }
}

/**
 * Reads the share of the box edge a point of the view stands at.
 *
 * @remarks
 * A segment of the world projects to a segment of the view, but the share of a point along the two is not the same
 * one: the far end is pulled toward the middle of the view. The clip space W of the two ends turns the share of the view
 * back to the share of the edge.
 *
 * @param share The share of the point along the segment of the view.
 * @param firstW The clip space W of the first end.
 * @param secondW The clip space W of the second end.
 *
 * @returns The share of the point along the edge of the world.
 */
function edgeShareOf(share: number, firstW: number, secondW: number): number {
  const oneMinusShare = 1 - share
  const first = oneMinusShare * secondW
  const second = share * firstW
  const denominator = first + second

  if (Math.abs(denominator) < 1e-12) {
    return share
  }

  return second / denominator
}

/**
 * Reads the point of the hull of the box nearest to a point of the view.
 *
 * @param point The point asked, the crosshair of the view.
 * @param corners The corners of the box.
 * @param hull The indices of the corners on the hull.
 *
 * @returns The point on the silhouette of the box, in the world, or `undefined` when there is no hull.
 */
function nearestHullPointOf(
  point: FlatPoint,
  corners: readonly ProjectedCorner[],
  hull: readonly number[],
): Vector3 | undefined {
  if (hull.length === 0) {
    return undefined
  }

  if (hull.length === 1) {
    const only = corners[hull[0] ?? 0]

    return only?.corner.clone()
  }

  let bestDistance = Number.POSITIVE_INFINITY
  let best: Vector3 | undefined

  for (let index = 0; index < hull.length; index++) {
    const a = corners[hull[index] ?? 0]
    const b = corners[hull[(index + 1) % hull.length] ?? 0]

    if (a === undefined || b === undefined) {
      continue
    }

    const closest = closestOnSegmentOf(point, a, b)

    if (closest.distance >= bestDistance) {
      continue
    }

    const share = edgeShareOf(closest.share, a.w, b.w)

    bestDistance = closest.distance
    best = a.corner.clone().lerp(b.corner, share)
  }

  return best
}

/**
 * Reads the ray of the view through a point of it.
 *
 * @param camera The camera the view draws through.
 * @param point The point, in normalized device coordinates.
 *
 * @returns The ray, from the near plane of the camera through the point.
 */
function rayOf(camera: Camera, point: FlatPoint): Ray {
  const near = new Vector3(point.x, point.y, -1).unproject(camera)
  const far = new Vector3(point.x, point.y, 1).unproject(camera)
  const direction = far.sub(near).normalize()

  return new Ray(near, direction)
}

/**
 * Reads the point of the surface of the box the crosshair looks at.
 *
 * @remarks
 * The handle of the selection moves on the three faces of the box of the selection toward the camera, whatever kind of
 * item is selected (2026-12-17, the owner). The silhouette of the box is the hull of its corners in the view, and the
 * faces toward the camera cover it:
 *
 * - a crosshair that looks at the box takes the point of the ray where it meets the box, so the handle glides over the
 * faces the way it did over the plane of a selected face,
 * - a crosshair beside the box takes the point of the silhouette nearest to it, so the handle stays on the box where the
 * author can reach it.
 *
 * A camera inside the box takes the point of the far side along the ray: the surface is there as well, and the box of
 * a big selection may stand around the author.
 *
 * @param box The box of the selection, in the world.
 * @param camera The camera the view draws through.
 * @param point The crosshair of the view, in normalized device coordinates.
 *
 * @returns The point of the surface of the box, in the world, or `undefined` when the box is not in front of the camera.
 */
export function boxSurfacePointOf(box: Box3, camera: Camera, point: Vector2): Vector3 | undefined {
  camera.updateMatrixWorld()

  const hit = rayOf(camera, point).intersectBox(box, new Vector3())

  if (hit !== null) {
    return hit
  }

  const corners = projectedCornersOf(box, camera)

  if (corners === undefined) {
    return undefined
  }

  const hull = hullOf(corners)

  if (hull.length === 0) {
    return undefined
  }

  return nearestHullPointOf(point, corners, hull)
}
