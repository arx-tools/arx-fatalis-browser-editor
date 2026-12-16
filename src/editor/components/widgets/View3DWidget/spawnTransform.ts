import { MathUtils, type Quaternion, type Vector3 } from 'three'
import { arxVector3toVector3 } from '../../../../generator/meshes.ts'
import type { PlayerSpawn } from '../../../modules/level/entities/playerSpawn.ts'
import { turnAxisAngleOf } from './gizmo/turn.ts'

/**
 * The spawn of a level, moved by an offset of the world of the view.
 *
 * @remarks
 * The offset is the one of the drag in the world of the view, and the game's axes are the mirrored ones: a move of +X
 * on the screen takes the game's X the other way, and the Z is the same. The yaw stays: a move does not turn the player.
 *
 * @param spawn The spawn before the move, with the feet at the spawn.
 * @param offset The offset of the drag, in the world of the view.
 *
 * @returns The spawn after the move.
 */
export function movedSpawnOf(spawn: PlayerSpawn, offset: Vector3): PlayerSpawn {
  return {
    position: { x: spawn.position.x - offset.x, y: spawn.position.y - offset.y, z: spawn.position.z + offset.z },
    yaw: spawn.yaw,
  }
}

/**
 * The spawn of a level, turned around the vertical axis by a rotation of the world of the view.
 *
 * @remarks
 * The turn of the gizmo is a rotation of the view's world, and the yaw of the game is the rotation of the model around
 * the same vertical: the two are the same angle, and only the vertical part of the turn counts. The pitch and the roll
 * of the player are not edited, because the game zeroes the pitch on a load.
 *
 * @param spawn The spawn before the turn.
 * @param turn The rotation the gizmo applied to the proxy, in the world of the view.
 *
 * @returns The spawn after the turn.
 */
export function turnedSpawnOf(spawn: PlayerSpawn, turn: Quaternion): PlayerSpawn {
  const { axis, angle } = turnAxisAngleOf(turn)
  const degrees = MathUtils.radToDeg(axis.y * angle)

  return { position: { ...spawn.position }, yaw: spawn.yaw + degrees }
}

/**
 * The spawn of a level, turned around a pivot by a rotation of the world of the view.
 *
 * @remarks
 * The place of the spawn turns around the pivot the way the models of the entities do, and its yaw takes the vertical
 * part of the turn: the player still turns around the vertical axis only, and its feet keep their height under a Y
 * turn. The group of entities and the spawn shares the box center as the pivot (2026-12-16, the owner).
 *
 * @param spawn The spawn before the turn.
 * @param pivot The center of the turn, in the world of the view.
 * @param turn The rotation the gizmo applied to the proxy, in the world of the view.
 *
 * @returns The spawn after the turn.
 */
export function turnedSpawnAroundPivotOf(spawn: PlayerSpawn, pivot: Vector3, turn: Quaternion): PlayerSpawn {
  const scene = arxVector3toVector3(spawn.position).sub(pivot).applyQuaternion(turn).add(pivot)
  const turned = turnedSpawnOf(spawn, turn)

  return {
    position: { x: -scene.x, y: -scene.y, z: scene.z },
    yaw: turned.yaw,
  }
}

/**
 * The spawn of a level, moved away from a pivot by a scale of the world of the view.
 *
 * @remarks
 * The place scales around the pivot along the three axes, while the player keeps its size and its yaw: the model of a
 * player is not scaled by the level (2026-12-16, the owner).
 *
 * @param spawn The spawn before the scale.
 * @param pivot The center of the scale, in the world of the view.
 * @param scale The factors of the three axes.
 *
 * @returns The spawn after the scale.
 */
export function scaledSpawnOf(spawn: PlayerSpawn, pivot: Vector3, scale: Vector3): PlayerSpawn {
  const scene = arxVector3toVector3(spawn.position).sub(pivot).multiply(scale).add(pivot)

  return {
    position: { x: -scene.x, y: -scene.y, z: scene.z },
    yaw: spawn.yaw,
  }
}
