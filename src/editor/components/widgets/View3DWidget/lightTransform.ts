import type { ArxVector3 } from 'arx-convert/types'
import type { Quaternion, Vector3 } from 'three'
import { MIN_SCALE_FACTOR } from '../../../../generator/ArxMap.ts'
import { arxVector3toVector3 } from '../../../../generator/meshes.ts'

/**
 * The place of a light in the space of the scene.
 *
 * @remarks
 * The renderer mirrors the two first axes of the game, the way the mesh does: the game's X and Y point the other way
 * in three's world, and the Z is the same. The lights of the LLF are relative to the scene, so no offset comes in.
 *
 * @param position The position of the light, in the game's coordinates.
 *
 * @returns The same place, in the world of the view.
 */
export function worldPositionOf(position: ArxVector3): Vector3 {
  return arxVector3toVector3(position)
}

/**
 * The place of a light in the game's coordinates, from a point of the world.
 *
 * @param world The point of the world.
 *
 * @returns The place, in the game's coordinates.
 */
export function gamePositionOf(world: Vector3): ArxVector3 {
  return { x: -world.x, y: -world.y, z: world.z }
}

/**
 * The place a light takes when the gizmo moves it by an offset of the world.
 *
 * @remarks
 * The offset is the one of the drag in the world of the view, and the game's axes are the mirrored ones: a move of +X
 * on the screen takes the game's X the other way, and the Z is the same.
 *
 * @param position The place of the light before the move, in the game's coordinates.
 * @param offset The offset of the drag, in the world of the view.
 *
 * @returns The place after the move, in the game's coordinates.
 */
export function movedGamePositionOf(position: ArxVector3, offset: ArxVector3): ArxVector3 {
  return { x: position.x - offset.x, y: position.y - offset.y, z: position.z + offset.z }
}

/**
 * The place of a light after a turn around a pivot of the world.
 *
 * @remarks
 * The light has no orientation of its own, so the turn moves its place around the pivot and leaves the light otherwise
 * as it was. The axes are the mirrored ones of the scene at the two ends of the conversion.
 *
 * @param position The place of the light before the turn, in the game's coordinates.
 * @param pivot The center of the turn, in the world of the view.
 * @param turn The turn of the drag since the press.
 *
 * @returns The place after the turn, in the game's coordinates.
 */
export function turnedGamePositionAroundPivotOf(position: ArxVector3, pivot: Vector3, turn: Quaternion): ArxVector3 {
  const scene = arxVector3toVector3(position).sub(pivot).applyQuaternion(turn).add(pivot)

  return { x: -scene.x, y: -scene.y, z: scene.z }
}

/**
 * The place of a light after a scale around a pivot of the world.
 *
 * @remarks
 * The place moves away from the pivot along the three axes, while the shape of the light is scaled by the factor of the
 * falloff (see {@link scaleFactorOf}): a light has one radius for both of its two spheres.
 *
 * @param position The place of the light before the scale, in the game's coordinates.
 * @param pivot The center of the scale, in the world of the view.
 * @param scale The factors of the three axes.
 *
 * @returns The place after the scale, in the game's coordinates.
 */
export function scaledGamePositionAroundPivotOf(position: ArxVector3, pivot: Vector3, scale: Vector3): ArxVector3 {
  const scene = arxVector3toVector3(position).sub(pivot).multiply(scale).add(pivot)

  return { x: -scene.x, y: -scene.y, z: scene.z }
}

/**
 * The factor of a drag of the scale gizmo.
 *
 * @remarks
 * The scale gizmo of three gives three factors, one per axis, and a light has one: the falloff is a sphere. The factor
 * of the drag is the one of the axis that moved the most, so a drag of any handle scales the two radii together. A
 * drag of the middle handle moves all three of them the same way, and the factor is that one.
 *
 * @param scale The scale the proxy of the gizmo has taken.
 *
 * @returns The factor of the two radii, 1 for a drag that did not move.
 */
export function scaleFactorOf(scale: Vector3): number {
  let factor = 1

  for (const axis of [scale.x, scale.y, scale.z]) {
    if (Math.abs(axis - 1) > Math.abs(factor - 1)) {
      factor = axis
    }
  }

  return factor
}

/**
 * The two radii of a light, scaled by one factor.
 *
 * @remarks
 * The two radii scale together, so the shape of the falloff is the one the light had, only bigger or smaller. A factor
 * below {@link MIN_SCALE_FACTOR} keeps the smallest radius the level takes, the way a scale of faces does: a light does
 * not turn inside out.
 *
 * @param fallStart The start of the falloff of the light.
 * @param fallEnd The end of it.
 * @param factor The factor of the drag.
 *
 * @returns The two radii after the drag.
 */
export function scaledRadiiOf(
  fallStart: number,
  fallEnd: number,
  factor: number,
): { readonly fallEnd: number; readonly fallStart: number } {
  const clamped = Math.max(MIN_SCALE_FACTOR, factor)

  return { fallEnd: fallEnd * clamped, fallStart: fallStart * clamped }
}
