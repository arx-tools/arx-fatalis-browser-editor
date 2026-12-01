import type { ArxZone } from 'arx-convert/types'
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  ShapeUtils,
  Vector2,
  Vector3,
  type Scene,
} from 'three'
import { arxVector3toVector3 } from '../../../../generator/meshes.ts'

/**
 * The color of a zone that names none of its own.
 *
 * @remarks
 * The zones and the portals are both reads of the level over the mesh: the portal is the cyan of the game's debug view,
 * so the zone takes a violet that is far enough from it and from the room colors (2026-11-30, the owner).
 */
const ZONE_COLOR = 0xcc_4d_ff

/**
 * How much of the inside of a zone the fill paints.
 *
 * @remarks
 * The fill is a read of where the zone is, not a surface of the level: a low opacity keeps the texture under it, and the
 * outline is what the author follows.
 */
const ZONE_FILL_OPACITY = 0.22

/**
 * The outline of the zones of a level, over the mesh of a view.
 */
export type ZoneOverlay = {
  /**
   * The zones the overlay draws.
   */
  readonly count: number
  /**
   * Shows or hides the zones.
   *
   * @param visible Whether the zones should be drawn.
   */
  readonly setVisible: (visible: boolean) => void
  /**
   * Frees the geometries and the materials of the overlay.
   */
  readonly dispose: () => void
}

/**
 * The normal of a polygon of 3D points, by Newell's method.
 *
 * @param points The corners of the polygon.
 *
 * @returns The normal, not normalized.
 */
function normalOf(points: readonly Vector3[]): Vector3 {
  const normal = new Vector3()

  for (let index = 0; index < points.length; index = index + 1) {
    const point = points[index]
    const next = points[(index + 1) % points.length]

    if (point === undefined || next === undefined) {
      continue
    }

    const acrossX = (point.y - next.y) * (point.z + next.z)
    const acrossY = (point.z - next.z) * (point.x + next.x)
    const acrossZ = (point.x - next.x) * (point.y + next.y)

    normal.x = normal.x + acrossX
    normal.y = normal.y + acrossY
    normal.z = normal.z + acrossZ
  }

  return normal
}

/**
 * Projects the points of a zone onto the plane its normal points at.
 *
 * @remarks
 * A zone is a polygon of 3D points, and its points are not always on one horizontal plane: the normal of the polygon
 * chooses the plane the triangulation is read in, so a sloped or vertical zone is filled as the outline the author
 * sees, not as a fan of triangles from its first point (2026-12-01, the owner: the fan overlapped on a non quad).
 *
 * @param points The corners of the polygon.
 *
 * @returns The 2D points of the triangulation.
 */
function projectionOf(points: readonly Vector3[]): readonly Vector2[] {
  const normal = normalOf(points)
  const x = Math.abs(normal.x)
  const y = Math.abs(normal.y)
  const z = Math.abs(normal.z)

  if (y >= x && y >= z) {
    // the horizontal zone: the plan is the (x, z) plane
    return points.map((point) => {
      return new Vector2(point.x, point.z)
    })
  }

  if (x >= z) {
    // the zone is mostly on the (z, y) plane
    return points.map((point) => {
      return new Vector2(point.z, point.y)
    })
  }

  // the zone is mostly on the (x, y) plane
  return points.map((point) => {
    return new Vector2(point.x, point.y)
  })
}

/**
 * Adds a triangle to a fill, when all three of its corners are there.
 *
 * @param fill The positions of the triangles.
 * @param one The first corner.
 * @param other The second corner.
 * @param third The third corner.
 */
function addTriangle(
  fill: number[],
  one: Vector3 | undefined,
  other: Vector3 | undefined,
  third: Vector3 | undefined,
): void {
  if (one === undefined || other === undefined || third === undefined) {
    return
  }

  fill.push(one.x, one.y, one.z, other.x, other.y, other.z, third.x, third.y, third.z)
}

/**
 * Adds the outline of a polygon to its lines.
 *
 * @param points The corners of the polygon.
 * @param lines The positions of the line segments to add to.
 */
function addOutline(points: readonly Vector3[], lines: number[]): void {
  for (let index = 0; index < points.length; index = index + 1) {
    const point = points[index]
    const next = points[(index + 1) % points.length]

    if (point === undefined || next === undefined) {
      continue
    }

    lines.push(point.x, point.y, point.z, next.x, next.y, next.z)
  }
}

/**
 * Adds the fill and the outline of a flat zone, by the triangulation of its projected polygon.
 *
 * @param points The corners of the polygon.
 * @param fill The positions of the triangles to add to.
 * @param lines The positions of the line segments to add to.
 */
function addPlan(points: readonly Vector3[], fill: number[], lines: number[]): void {
  const faces = ShapeUtils.triangulateShape([...projectionOf(points)], [])

  for (const [a, b, c] of faces) {
    addTriangle(fill, points[a], points[b], points[c])
  }

  addOutline(points, lines)
}

/**
 * Adds the fill and the outline of a zone volume.
 *
 * @remarks
 * The game keeps the bounding box of a zone with a positive height between `y - height` and `y`; the overlay draws the
 * two caps of that prism and its walls, so a vertical zone reads as a volume, not as a flat plan (2026-12-01, the owner).
 *
 * @param points The corners of the polygon.
 * @param height The positive height of the zone.
 * @param fill The positions of the triangles to add to.
 * @param lines The positions of the line segments to add to.
 */
function addVolume(points: readonly Vector3[], height: number, fill: number[], lines: number[]): void {
  // the points are already in the space of three (the conversion negates the game's y): the game's positive height
  // grows toward the game's y+ (down), which is +height in three, not -height (2026-12-01, the owner)
  const top = points[0]?.y ?? 0
  const bottom = top + height
  const topPoints = points.map((point) => {
    return new Vector3(point.x, top, point.z)
  })
  const bottomPoints = points.map((point) => {
    return new Vector3(point.x, bottom, point.z)
  })
  const faces = ShapeUtils.triangulateShape(
    points.map((point) => {
      return new Vector2(point.x, point.z)
    }),
    [],
  )

  for (const [a, b, c] of faces) {
    addTriangle(fill, topPoints[a], topPoints[b], topPoints[c])
    addTriangle(fill, bottomPoints[a], bottomPoints[c], bottomPoints[b])
  }

  for (let index = 0; index < points.length; index = index + 1) {
    const next = (index + 1) % points.length
    const topA = topPoints[index]
    const topB = topPoints[next]
    const bottomA = bottomPoints[index]
    const bottomB = bottomPoints[next]

    addTriangle(fill, topA, bottomA, bottomB)
    addTriangle(fill, topA, bottomB, topB)
  }

  addOutline(topPoints, lines)
  addOutline(bottomPoints, lines)

  for (let index = 0; index < points.length; index = index + 1) {
    const topPoint = topPoints[index]
    const bottomPoint = bottomPoints[index]

    if (topPoint === undefined || bottomPoint === undefined) {
      continue
    }

    lines.push(topPoint.x, topPoint.y, topPoint.z, bottomPoint.x, bottomPoint.y, bottomPoint.z)
  }
}

/**
 * The color of a zone: its own background when the level names one, the violet of the overlay otherwise.
 *
 * @param zone The zone of the DLF.
 *
 * @returns The color of the fill and of the line.
 */
function colorOf(zone: ArxZone): Color {
  const background = zone.backgroundColor as { readonly r: number; readonly g: number; readonly b: number } | undefined

  if (background !== undefined && background.r + background.g + background.b > 0) {
    return new Color(background.r / 255, background.g / 255, background.b / 255)
  }

  return new Color(ZONE_COLOR)
}

/**
 * Builds the zones of a level as filled polygons and their outlines.
 *
 * @remarks
 * A zone is the DLF's named polygon list (its points are in the local space of the level, like the entities), and the
 * first slice draws it as a translucent fill and a line. A zone with a positive `height` is a **volume** of the game,
 * and the overlay draws its prism; a zone without a height is the polygon of its points, triangulated in the plane of
 * its normal, so a non quad or a sloped zone does not overlap itself (2026-12-01, the owner). The edit itself is a later
 * slice (TODO 203).
 *
 * @param scene The scene to put the zones into.
 * @param zones The zones of the level.
 *
 * @returns The overlay, with the zones already in the scene but hidden.
 */
export function createZoneOverlay(scene: Scene, zones: readonly ArxZone[]): ZoneOverlay {
  const group = new Group()
  const fillGeometries: BufferGeometry[] = []
  const fillMaterials: MeshBasicMaterial[] = []
  const lineGeometries: BufferGeometry[] = []
  const lineMaterials: LineBasicMaterial[] = []
  let count = 0

  for (const zone of zones) {
    const points = zone.points.map((point) => {
      return arxVector3toVector3(point.position)
    })

    if (points.length < 3) {
      continue
    }

    const fillPoints: number[] = []
    const linePoints: number[] = []
    let height = 0

    if (Number.isFinite(zone.height) && zone.height > 0) {
      height = zone.height
    }

    if (height > 0) {
      addVolume(points, height, fillPoints, linePoints)
    } else {
      addPlan(points, fillPoints, linePoints)
    }

    const fillGeometry = new BufferGeometry()

    fillGeometry.setAttribute('position', new BufferAttribute(new Float32Array(fillPoints), 3))
    fillGeometry.computeBoundingSphere()

    const fillMaterial = new MeshBasicMaterial({
      color: colorOf(zone),
      transparent: true,
      opacity: ZONE_FILL_OPACITY,
      depthTest: false,
      depthWrite: false,
      side: DoubleSide,
    })
    const fill = new Mesh(fillGeometry, fillMaterial)

    fill.renderOrder = 7
    fill.frustumCulled = false
    group.add(fill)
    fillGeometries.push(fillGeometry)
    fillMaterials.push(fillMaterial)

    const lineGeometry = new BufferGeometry()

    lineGeometry.setAttribute('position', new BufferAttribute(new Float32Array(linePoints), 3))
    lineGeometry.computeBoundingSphere()

    const lineMaterial = new LineBasicMaterial({
      color: colorOf(zone),
      transparent: true,
      opacity: 1,
      depthTest: false,
      depthWrite: false,
    })
    const lines = new LineSegments(lineGeometry, lineMaterial)

    lines.renderOrder = 8
    lines.frustumCulled = false
    group.add(lines)
    lineGeometries.push(lineGeometry)
    lineMaterials.push(lineMaterial)
    count = count + 1
  }

  group.visible = false
  scene.add(group)

  return {
    count,
    setVisible: (visible: boolean): void => {
      group.visible = visible
    },
    dispose: (): void => {
      scene.remove(group)

      for (const geometry of fillGeometries) {
        geometry.dispose()
      }

      for (const material of fillMaterials) {
        material.dispose()
      }

      for (const geometry of lineGeometries) {
        geometry.dispose()
      }

      for (const material of lineMaterials) {
        material.dispose()
      }

      group.clear()
    },
  }
}
