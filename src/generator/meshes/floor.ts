import { Raycaster, Vector3, type Intersection, type Mesh } from 'three'
import type { ArxInteractiveObject, ArxPolygon, ArxVector3 } from 'arx-convert/types'
import { MeshBVH } from 'three-mesh-bvh'
import type { ArxMap } from '../ArxMap.ts'
import { categoryOf, entityNameOf } from '../arxMap/entityNames.ts'

/**
 * How far above the feet of an entity the ray starts, in the units of the game.
 *
 * @remarks
 * The place of an entity is its **feet** (the model stands on it), so an entity that already stands on the floor has the
 * surface right under the ray. A ray that starts exactly on a face may miss it on the floating point numbers of the
 * geometry, so the ray starts a unit above: a surface the feet already touch is found, and a snap of a single unit is
 * nothing next to the height of a player (170).
 */
const RAY_RISE = 1

/**
 * How far around an entity the hint looks for the level, in the units of the game.
 *
 * @remarks
 * A wall lamp, a button of a door or a book on a shelf has no floor under its own origin (the shelf or the door frame
 * is beside it), yet the game draws all of them: the room of a polygon near the entity is the room of the entity. An
 * entity with **nothing** within this reach is one the level left outside its rooms (2026-11-28, the owner: the lamps of
 * the palace of level 1 in the design before the rebuild). The reach is a little more than the thickness of the walls of
 * the game: a leftover inside a wall is not one of these (it stays a part of the level the author can not see).
 */
const NEAR_REACH = 40

/**
 * Tells whether the level has a face near a place of the level.
 *
 * @remarks
 * The answer comes from the tree of the mesh (`closestPointToPoint`), so it is the distance to the nearest face and not
 * a set of rays: a wall that is five units away at an angle is still five units away, and six rays along the axes would
 * miss it (measured: a level read 27 leftovers with the rays and 2 with the tree, 2026-11-28). Every level carries the
 * tree its picking uses (`ArxMap` builds it at the load), and a level without one reads as "not near", which is the
 * noise the notice of the export shows rather than a silence.
 *
 * @param mesh The solid mesh of the level.
 * @param place The place, in the local space of the level.
 * @param reach How far from the place a face still counts, in the units of the game.
 *
 * @returns True when a face of the level is within the reach of the place.
 */
function isNearLevel(mesh: Mesh, place: ArxVector3, reach: number): boolean {
  const { boundsTree } = mesh.geometry

  if (!(boundsTree instanceof MeshBVH)) {
    return false
  }

  const closest = boundsTree.closestPointToPoint(new Vector3(-place.x, -place.y, place.z))

  // the thresholds of `closestPointToPoint` do not prune in this build of the tree (measured at 0.9.9: a point 490 units
  // away comes back with a max threshold of 12), so the distance is the one that answers
  return closest !== null && closest.distance <= reach
}

/**
 * How far above the feet the ray of the hint of a level without a floor starts, in the units of the game.
 *
 * @remarks
 * The drop to floor starts a unit above the feet, because it looks for the surface the entity stands on. The hint looks
 * for **any** surface under the entity, and an entity the game placed a little into the floor (a chicken in the mud, a
 * door in its doorway) has its own origin below the surface: a ray from the feet would miss the floor above it and the
 * level would read as one that leaves dozens of its entities without a floor.
 */
const HINT_RISE = 60

/**
 * Reads the first surface under a place of the level, from a height above it.
 *
 * @remarks
 * The place in the space of the mesh is `M(v) = (-x, -y, z)`, and the ray goes **down** from it. The mesh carries a BVH
 * with the first hit only, so the ray stops at the nearest face instead of reading every one under the level.
 *
 * @param mesh The solid mesh of the level.
 * @param place The place, in the local space of the level.
 * @param rise How far above the feet the ray starts, in the units of the game.
 *
 * @returns The first face the ray meets, or `undefined` when nothing is under the place.
 */
function firstSurfaceUnder(mesh: Mesh, place: ArxVector3, rise: number): Intersection | undefined {
  const raycaster = new Raycaster()

  raycaster.set(new Vector3(-place.x, -place.y + rise, place.z), new Vector3(0, -1, 0))
  raycaster.firstHitOnly = true

  return raycaster.intersectObject(mesh, false)[0]
}

/**
 * Finds the highest surface under a place of the level.
 *
 * @remarks
 * The drop to floor of an entity and of the spawn of the player: the ray goes **down** from the x/z of the place and the
 * nearest face it meets is the floor under it. The place is the local space of the level, the one the DLF keeps (see
 * `playerSpawn`), so the ray is built in the space of the mesh: the level is `M(v - scenePosition)` of the file, and the
 * place `d` is `M(d)` of the same space (`M` mirrors X and Y). The game's Y points **down**, so a step down the game's
 * axis is a step down the world's Y as well, and the height of the hit comes back the same way it went in: `y = -hit.y`.
 *
 * The mesh is the level's own (`map.solidMeshes[0]`): its matrix is the identity, and its geometry is the faces of the
 * level in that space. Its BVH carries the first hit only, so the answer is the nearest face of the ray, which is the
 * highest surface under the entity.
 *
 * @param mesh The solid mesh of the level.
 * @param place The place of the entity or the spawn, in the local space of the level.
 *
 * @returns The height of the floor under the place, in the same space, or `undefined` when nothing is under it.
 */
export function floorBelow(mesh: Mesh, place: ArxVector3): number | undefined {
  const hit = firstSurfaceUnder(mesh, place, RAY_RISE)

  if (hit === undefined) {
    return undefined
  }

  // what `M` mirrored on the way in, it mirrors back on the way out. The subtraction and not the unary minus: a floor
  // at the origin of the level would come back as a negative zero, and a step of the history would hold a place that is
  // not the one the author sees
  return 0 - hit.point.y
}

/**
 * The floor under a selection of faces, and the bottom of the selection.
 *
 * @remarks
 * A face selection can be a floating mesh (the faces of an imported OBJ, or a piece of the level moved by its faces).
 * The ray goes down from the top of the selection on the corners and the middle of its box, and skips the selected
 * polygons: the first face it meets below them is the floor. The highest floor of the probes is the one the selection
 * lands on. The bottom is the **largest** game y of the vertices, because the game's Y points down: moving the bottom
 * to the floor is one rigid translation of the whole selection.
 */
export type FaceFloor = {
  /**
   * The height of the floor, in the game's coordinates of the level.
   */
  readonly floor: number
  /**
   * The lowest point of the selection, the largest y of its vertices in the game's coordinates.
   */
  readonly bottom: number
}

/**
 * Reads the first face below a probe that is not one of the selected polygons.
 *
 * @param mesh The solid mesh of the level.
 * @param selected The selected polygons to skip.
 * @param triangleToPolygon The polygon of every triangle of the mesh.
 * @param probeX The x of the probe, in the local space of the level.
 * @param probeZ The z of the probe, in the local space of the level.
 * @param top The top of the selection, in the local space of the level.
 *
 * @returns The first hit of another face, or `undefined` when the ray meets none.
 */
function firstUnselectedSurfaceUnder(
  mesh: Mesh,
  selected: ReadonlySet<number>,
  triangleToPolygon: readonly number[],
  probeX: number,
  probeZ: number,
  top: number,
): Intersection | undefined {
  const raycaster = new Raycaster()

  raycaster.set(new Vector3(-probeX, -top + RAY_RISE, probeZ), new Vector3(0, -1, 0))
  raycaster.firstHitOnly = false

  for (const hit of raycaster.intersectObject(mesh, false)) {
    const { face } = hit

    if (face === null || face === undefined || typeof face.a !== 'number') {
      continue
    }

    const triangle = Math.trunc(face.a / 3)
    const polygon = triangleToPolygon[triangle]

    if (polygon !== undefined && selected.has(polygon)) {
      continue
    }

    return hit
  }

  return undefined
}

/**
 * Reads the surface under a selection of faces, skipping the selected faces themselves.
 *
 * @param mesh The solid mesh of the level.
 * @param polygons The polygons of the level.
 * @param faces The selected polygons.
 * @param triangleToPolygon The polygon of every triangle of the mesh.
 * @param scenePosition The scene position of the level, which turns the file's coordinates into the local space.
 *
 * @returns The floor and the bottom of the selection, or `undefined` when no face lies under the selection.
 */
export function floorBelowFacesOf(
  mesh: Mesh,
  polygons: readonly ArxPolygon[],
  faces: Iterable<number>,
  triangleToPolygon: readonly number[],
  scenePosition: ArxVector3,
): FaceFloor | undefined {
  const selected = new Set(faces)
  let minX = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let minZ = Number.POSITIVE_INFINITY
  let maxZ = Number.NEGATIVE_INFINITY
  let top = Number.POSITIVE_INFINITY
  let bottom = Number.NEGATIVE_INFINITY

  for (const index of selected) {
    const polygon = polygons[index]

    if (polygon === undefined) {
      continue
    }

    for (const vertex of polygon.vertices) {
      const x = vertex.x - scenePosition.x
      const y = vertex.y - scenePosition.y
      const z = vertex.z - scenePosition.z

      minX = Math.min(minX, x)
      maxX = Math.max(maxX, x)
      minZ = Math.min(minZ, z)
      maxZ = Math.max(maxZ, z)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
    }
  }

  if (minX === Number.POSITIVE_INFINITY) {
    return undefined
  }

  const centerX = (minX + maxX) / 2
  const centerZ = (minZ + maxZ) / 2
  const probes = [
    { x: minX, z: minZ },
    { x: maxX, z: minZ },
    { x: maxX, z: maxZ },
    { x: minX, z: maxZ },
    { x: centerX, z: centerZ },
  ]

  let floor: number | undefined

  for (const probe of probes) {
    const hit = firstUnselectedSurfaceUnder(mesh, selected, triangleToPolygon, probe.x, probe.z, top)

    if (hit === undefined) {
      continue
    }

    const height = 0 - hit.point.y

    if (floor === undefined || height < floor) {
      floor = height
    }
  }

  if (floor === undefined) {
    return undefined
  }

  return { bottom, floor }
}

/**
 * Reads the fixed objects of a level the level left outside its rooms.
 *
 * @remarks
 * Only the **fixed** interactive objects are read: the items of a level are often not a part of it, because a script puts
 * them into the inventory of an NPC or a chest (`items/quest_item/key_base` of the palace of level 0 hangs in the air,
 * and the game shows it the moment the chest opens), and the `system` objects are the helpers of a cutscene (2026-11-28,
 * the owner).
 *
 * @param mesh The solid mesh of the level.
 * @param entities The interactive objects of the DLF.
 *
 * @returns The fixed objects with nothing under them and nothing near them, by the index of the DLF and their name.
 */
function strandedOf(
  mesh: Mesh,
  entities: readonly ArxInteractiveObject[],
): Array<{ readonly index: number; readonly name: string }> {
  const stranded: Array<{ readonly index: number; readonly name: string }> = []

  for (const [index, entity] of entities.entries()) {
    if (categoryOf(entity.name) !== 'fix_inter') {
      continue
    }

    // a wall lamp has no floor under its own origin: the room it stands in is the one of the faces around it
    if (isNearLevel(mesh, entity.position, NEAR_REACH)) {
      continue
    }

    if (firstSurfaceUnder(mesh, entity.position, HINT_RISE) !== undefined) {
      continue
    }

    stranded.push({ index, name: entityNameOf(entity) })
  }

  return stranded
}

/**
 * The fixed objects of a level that the level left outside its rooms.
 *
 * @remarks
 * A design that was rebuilt leaves entities behind: the palace of level 0 still has the lamps of the room it had before
 * the rebuild, at a place where the level has no floor and no wall any more (`lamp_human_palace_room_0002`,
 * `public_notice_0018`). The game draws an interactive object in the room of the polygon it stands on, so such an entity
 * never appears there, and the author can not reach it either.
 *
 * The list is a **hint** of the export: the notice names the first few of them (see {@link strandedTextOf}).
 *
 * @param map The level to read.
 *
 * @returns The fixed objects outside the rooms, by the index of the DLF and the name the game gives them.
 */
export function entitiesWithoutFloorOf(
  map: Pick<ArxMap, 'entities' | 'solidMeshes'>,
): Array<{ readonly index: number; readonly name: string }> {
  const mesh = map.solidMeshes[0]

  if (mesh === undefined) {
    return []
  }

  return strandedOf(mesh, map.entities)
}

/**
 * How many of the entities the notice of the export names.
 */
export const STRANDED_NAMES_SHOWN = 6

/**
 * Reads the entities the level left outside its rooms, as one short notice of the export.
 *
 * @remarks
 * The game draws an entity in the room of the polygon it stands on, so one with nothing under it and nothing around it
 * (the lamps of the palace of level 0, from the design before the rebuild) never appears in it. The notice names a few of
 * them: the author opens the entity list on the rest.
 *
 * @param names The entities outside the rooms, by the name the game gives them.
 *
 * @returns The notice, or an empty text when every fixed object of the level stands in a room.
 */
export function strandedTextOf(names: readonly string[]): string {
  if (names.length === 0) {
    return ''
  }

  const listed = names.slice(0, STRANDED_NAMES_SHOWN)
  const rest = names.length - listed.length
  let more = ''

  if (rest > 0) {
    more = ` and ${rest} more`
  }

  if (names.length === 1) {
    return `1 entity stands outside the level (nothing is under it or near it), so the game may not show it: ${listed[0] ?? ''}.`
  }

  return `${names.length} entities stand outside the level (nothing is under them or near them), so the game may not show them: ${listed.join(', ')}${more}.`
}
