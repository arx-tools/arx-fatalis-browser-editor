import type { ArxRotation, ArxVector3 } from 'arx-convert/types'
import type { Quaternion, Vector3 } from 'three'
import { arxVector3toVector3 } from '../../../../generator/meshes.ts'
import { entityAnglesOf, entityQuaternionOf } from '../../../modules/level/entities/interactiveModel/views.ts'

/**
 * The pose of an entity at the press of a drag: what the step keeps.
 */
export type EntityPose = {
  /**
   * The place of the entity, in the game's coordinates.
   */
  readonly position: ArxVector3
  /**
   * The angles of the entity, in degrees.
   */
  readonly orientation: ArxRotation
}

/**
 * The pose of an entity after a move of the world of the view.
 *
 * @remarks
 * The axes of the game are the mirrored axes of the scene: a move of +X on the screen takes the game's X the other
 * way, and the Z is the same. The orientation stays: a move does not turn the entity.
 *
 * @param pose The pose before the move.
 * @param offset The offset of the drag, in the world of the view.
 *
 * @returns The pose after the move.
 */
export function movedEntityPoseOf(pose: EntityPose, offset: Vector3): EntityPose {
  return {
    position: { x: pose.position.x - offset.x, y: pose.position.y - offset.y, z: pose.position.z + offset.z },
    orientation: { ...pose.orientation },
  }
}

/**
 * The pose of an entity after a turn of the world of the view around a pivot.
 *
 * @remarks
 * The whole group turns as one rigid body: the place of the entity turns around the pivot, and its model turns by the
 * same turn. The turn is the one of the proxy, in the world of the view; the mirrored axes of the game are taken at
 * the two ends of the conversion.
 *
 * @param pose The pose before the turn.
 * @param pivot The center of the turn, in the world of the view.
 * @param turn The turn of the drag since the press.
 *
 * @returns The pose after the turn.
 */
export function turnedEntityPoseOf(pose: EntityPose, pivot: Vector3, turn: Quaternion): EntityPose {
  const scene = arxVector3toVector3(pose.position).sub(pivot).applyQuaternion(turn).add(pivot)
  const quaternion = turn.clone().multiply(entityQuaternionOf(pose.orientation))

  return {
    position: { x: -scene.x, y: -scene.y, z: scene.z },
    orientation: entityAnglesOf(quaternion),
  }
}

/**
 * The pose of an entity after a scale of the world of the view around a pivot.
 *
 * @remarks
 * The place moves away from the pivot along the three axes, while the model keeps its shape: an entity has no size of
 * its own in the level, so the scale changes where it stands and not how large it is (2026-12-16, the owner).
 *
 * @param pose The pose before the scale.
 * @param pivot The center of the scale, in the world of the view.
 * @param scale The factors of the three axes.
 *
 * @returns The pose after the scale.
 */
export function scaledEntityPoseOf(pose: EntityPose, pivot: Vector3, scale: Vector3): EntityPose {
  const scene = arxVector3toVector3(pose.position).sub(pivot).multiply(scale).add(pivot)

  return {
    position: { x: -scene.x, y: -scene.y, z: scene.z },
    orientation: { ...pose.orientation },
  }
}
