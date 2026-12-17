import type { ArxVector3 } from 'arx-convert/types'
import type { CameraPose } from '../camera/cameraPose.ts'
import { jumpDistanceOf, jumpPoseOf } from '../camera/jumpPose.ts'
import type { ArxMap } from '../../../../generator/ArxMap.ts'
import type { GroupMemberIndices } from '../../../modules/groups/groupQueries.ts'
import type { FaceGroupRow } from '../../../modules/groups/groupTypes.ts'
import { playerSpawnOf } from '../../../modules/level/entities/playerSpawn.ts'
import { formatCount } from '../../../modules/format.ts'

/**
 * Where a group is and how big it is.
 */
export type FaceGroupExtent = {
  /**
   * The middle of the group: the median of the centers of its members, in the game's coordinates.
   */
  readonly center: ArxVector3
  /**
   * The typical size of the group: the median of the distances of its members from the middle, in the units of the
   * level.
   */
  readonly radius: number
}

/**
 * Reads the middle of a list of numbers.
 *
 * @param values The numbers; the list is not changed.
 *
 * @returns The middle value, or the average of the two middle ones.
 */
function medianOf(values: readonly number[]): number {
  if (values.length === 0) {
    return 0
  }

  const sorted = [...values].toSorted((one, other) => {
    return one - other
  })
  const middle = Math.floor(sorted.length / 2)

  if (sorted.length % 2 === 1) {
    return sorted[middle] ?? 0
  }

  return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
}

/**
 * Reads the middle of a list of points.
 *
 * @param points The points of the level.
 *
 * @returns The median point, or `undefined` when the list is empty.
 */
function medianPointOf(points: readonly ArxVector3[]): ArxVector3 | undefined {
  if (points.length === 0) {
    return undefined
  }

  return {
    x: medianOf(
      points.map((point) => {
        return point.x
      }),
    ),
    y: medianOf(
      points.map((point) => {
        return point.y
      }),
    ),
    z: medianOf(
      points.map((point) => {
        return point.z
      }),
    ),
  }
}

/**
 * Reads where the members of a group are and how big the group is.
 *
 * @remarks
 * The middle and the size are **medians** of the members, not the box of the group: a group can hold a few faces far
 * away from the rest (the texture area of a double click reaches the surfaces that share the texture of the face, wherever
 * they are), and the box of such a group is a box in the empty space between them — the jump of the inspector went out
 * of the level with it (2026-11-18, the owner). The median stays in the cluster the group is mostly made of, and the
 * middle distance is the size of that cluster.
 *
 * The faces are absolute in the game's coordinates, and the lights, the entities and the spawn are relative to the scene
 * position of the level, so the scene position is added to them.
 *
 * @param map The level the members are on.
 * @param members The present members of the group, by their index in their list.
 *
 * @returns The middle and the size, or `undefined` when no member of the group is on the level.
 */
export function groupExtentOf(map: ArxMap, members: GroupMemberIndices): FaceGroupExtent | undefined {
  const centers: ArxVector3[] = []
  const scene = map.scenePosition

  for (const index of members.faces) {
    const polygon = map.polygons[index]

    if (polygon === undefined) {
      continue
    }

    let x = 0
    let y = 0
    let z = 0

    for (const vertex of polygon.vertices) {
      x = x + vertex.x
      y = y + vertex.y
      z = z + vertex.z
    }

    const count = polygon.vertices.length

    if (count > 0) {
      centers.push({ x: x / count, y: y / count, z: z / count })
    }
  }

  for (const index of members.lights) {
    const light = map.lights[index]

    if (light !== undefined) {
      centers.push({
        x: scene.x + light.position.x,
        y: scene.y + light.position.y,
        z: scene.z + light.position.z,
      })
    }
  }

  for (const index of members.entities) {
    const entity = map.entities[index]

    if (entity !== undefined) {
      centers.push({
        x: scene.x + entity.position.x,
        y: scene.y + entity.position.y,
        z: scene.z + entity.position.z,
      })
    }
  }

  if (members.spawn) {
    const spawn = playerSpawnOf(map)

    centers.push({
      x: scene.x + spawn.position.x,
      y: scene.y + spawn.position.y,
      z: scene.z + spawn.position.z,
    })
  }

  const center = medianPointOf(centers)

  if (center === undefined) {
    return undefined
  }

  const distances = centers.map((point) => {
    return Math.hypot(point.x - center.x, point.y - center.y, point.z - center.z)
  })

  return { center, radius: medianOf(distances) }
}

/**
 * The pose of a camera that goes to a group: the middle of its box, from the distance of the size of the box.
 *
 * @remarks
 * A group of a few members is looked at from close, a wall of the level from further: the distance follows the radius
 * ({@link jumpDistanceOf}), so the jump frames what the group is whatever the size. The angles of the camera stay, the
 * way the Light Inspector jumps to a light (2026-11-18, the owner).
 *
 * @param pose The pose the camera has.
 * @param extent The box of the group.
 *
 * @returns The pose the camera stands at after the jump.
 */
export function faceGroupJumpPoseOf(pose: CameraPose, extent: FaceGroupExtent): CameraPose {
  return jumpPoseOf(pose, extent.center, jumpDistanceOf(extent.radius))
}

/**
 * The part of the count of a row for one kind of member.
 *
 * @param count How many of the kind the level holds.
 * @param singular The word for one of them.
 * @param plural The word for more of them.
 *
 * @returns The label, or `undefined` when the row holds none of the kind.
 */
function memberCountPartOf(count: number, singular: string, plural: string): string | undefined {
  if (count === 0) {
    return undefined
  }

  if (count === 1) {
    return `1 ${singular}`
  }

  return `${formatCount(count)} ${plural}`
}

/**
 * One kind of the present members of a group, as the breakdown of the row writes it.
 */
export type GroupMemberPart = {
  /**
   * The kind of the member.
   */
  readonly kind: 'face' | 'light' | 'entity' | 'player'
  /**
   * The count with its word, e.g. `3 faces`.
   */
  readonly label: string
}

/**
 * The present members of a row, by kind, in the order the breakdown lists them.
 *
 * @param row The row to read.
 *
 * @returns The kinds the level holds of the group, each with its count.
 */
export function groupMemberPartsOf(row: FaceGroupRow): readonly GroupMemberPart[] {
  const parts: GroupMemberPart[] = []
  const faces = memberCountPartOf(row.faceCount, 'face', 'faces')
  const lights = memberCountPartOf(row.lightCount, 'light', 'lights')
  const entities = memberCountPartOf(row.entityCount, 'entity', 'entities')

  if (faces !== undefined) {
    parts.push({ kind: 'face', label: faces })
  }

  if (lights !== undefined) {
    parts.push({ kind: 'light', label: lights })
  }

  if (entities !== undefined) {
    parts.push({ kind: 'entity', label: entities })
  }

  if (row.spawn) {
    parts.push({ kind: 'player', label: '1 player' })
  }

  return parts
}

/**
 * Counts the present members of a row, every kind together.
 *
 * @param row The row to read.
 *
 * @returns How many members of the group the level holds.
 */
export function groupMemberCountOf(row: FaceGroupRow): number {
  let count = row.faceCount + row.lightCount + row.entityCount

  if (row.spawn) {
    count = count + 1
  }

  return count
}

/**
 * Writes what the row shows of the members of a group: the total, every kind together.
 *
 * @remarks
 * The line has no room for the breakdown, so it says how many elements the group holds (`7 elements`), and the row can
 * always be folded out to the kinds one by one (2026-12-17, the owner).
 *
 * @param row The row to read.
 *
 * @returns The label of the count line, with the unit of an element.
 */
export function groupCountLabelOf(row: FaceGroupRow): string {
  const count = groupMemberCountOf(row)

  if (count === 1) {
    return '1 element'
  }

  return `${formatCount(count)} elements`
}
