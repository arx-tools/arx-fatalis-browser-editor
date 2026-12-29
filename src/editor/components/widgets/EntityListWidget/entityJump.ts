import type { ArxMap } from '../../../../generator/ArxMap.ts'
import { arxVector3toVector3 } from '../../../../generator/meshes.ts'
import { ENTITY_JUMP_DISTANCE, type EntityRow } from '../../../modules/level/entities/entityRows.ts'
import { playerEyeOf } from '../../../modules/level/entities/playerSpawn.ts'
import { worldPositionToGame } from '../camera/cameraPose.ts'
import { cameraStore } from '../camera/cameraStore.ts'
import { jumpPoseOf } from '../camera/jumpPose.ts'

/**
 * Moves the camera to an entity.
 *
 * @remarks
 * The jump keeps the orientation the camera has, so the entity lands in the middle of the view (the way the light
 * inspector jumps, 2026-11-22, the owner). The camera of the view is the only one: the fixed views frame the whole level.
 *
 * @param map The level on the screen.
 * @param row The row of the list.
 */
export function jumpToEntityOf(map: ArxMap, row: EntityRow): void {
  const pose = cameraStore.pose.value

  if (pose === undefined) {
    return
  }

  // the DLF position of an entity is the local space of the level, which is where the model of the door of level 0 is
  // (the map is `M(v - scenePosition)`), and the camera's pose is the game's own space: the way back is the inverse of
  // the one the view applies (2026-11-22, the owner: the jump of the rows went out of the level)
  const target = worldPositionToGame(arxVector3toVector3(row.position), map.scenePosition)

  cameraStore.moveCamera(jumpPoseOf(pose, target, ENTITY_JUMP_DISTANCE))
}

/**
 * Moves the camera to the spawn of the player.
 *
 * @remarks
 * The spawn is not an entity of the DLF: it is the `player` of the header, and the row of the list jumps to it the way
 * the rows of the entities do (the camera keeps its own orientation).
 *
 * @param map The level on the screen.
 */
export function jumpToPlayerOf(map: ArxMap): void {
  const pose = cameraStore.pose.value

  if (pose === undefined) {
    return
  }

  // the camera goes to the eye of the player, which is where the walkable view starts, not to the feet
  const eye = playerEyeOf(map)
  const target = worldPositionToGame(arxVector3toVector3(eye), map.scenePosition)

  cameraStore.moveCamera(jumpPoseOf(pose, target, ENTITY_JUMP_DISTANCE))
}
