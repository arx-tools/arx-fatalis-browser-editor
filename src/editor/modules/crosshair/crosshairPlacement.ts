import type { ArxVector3 } from 'arx-convert/types'
import type { ArxMap } from '../../../generator/ArxMap.ts'
import type { CameraPose } from '../../components/widgets/camera/cameraPose.ts'

/**
 * How far a new object stands before the camera when the crosshair is on no face.
 */
export const CROSSHAIR_FALLBACK_DISTANCE = 300

/**
 * Reads the place of a new object from the crosshair.
 *
 * @remarks
 * The point of the crosshair is the exact intersection of the ray with the terrain, in the game's coordinates. The
 * lights and the entities of the level hold their place relative to the scene, so the scene position is taken off it.
 * Without a terrain hit the object lands in front of the camera; without a camera it goes to the origin of the scene.
 *
 * @param map The level on the screen.
 * @param point The point of the crosshair on the terrain, in the game's coordinates.
 * @param pose The pose of the camera, when there is one.
 *
 * @returns The place of the new object, relative to the scene position of the level.
 */
export function crosshairPlacementOf(
  map: ArxMap,
  point: ArxVector3 | undefined,
  pose: CameraPose | undefined,
): ArxVector3 {
  if (point !== undefined) {
    return {
      x: point.x - map.scenePosition.x,
      y: point.y - map.scenePosition.y,
      z: point.z - map.scenePosition.z,
    }
  }

  if (pose !== undefined) {
    const pitch = (pose.angle.pitch * Math.PI) / 180
    const yaw = (pose.angle.yaw * Math.PI) / 180
    const forward = {
      x: -Math.cos(pitch) * Math.sin(yaw),
      y: Math.sin(pitch),
      z: Math.cos(pitch) * Math.cos(yaw),
    }
    const offset = {
      x: forward.x * CROSSHAIR_FALLBACK_DISTANCE,
      y: forward.y * CROSSHAIR_FALLBACK_DISTANCE,
      z: forward.z * CROSSHAIR_FALLBACK_DISTANCE,
    }

    return {
      x: pose.position.x - map.scenePosition.x + offset.x,
      y: pose.position.y - map.scenePosition.y + offset.y,
      z: pose.position.z - map.scenePosition.z + offset.z,
    }
  }

  return { x: 0, y: 0, z: 0 }
}
