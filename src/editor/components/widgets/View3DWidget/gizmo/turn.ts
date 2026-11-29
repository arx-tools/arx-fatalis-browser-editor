import { MathUtils, Vector3, type Quaternion } from 'three'

/**
 * The axis and the angle of a turn.
 */
export type TurnAxisAngle = {
  /**
   * The unit axis of the turn.
   */
  readonly axis: Vector3
  /**
   * The angle of the turn, in radians, in the 0..π range of the **shorter** way around.
   */
  readonly angle: number
}

/**
 * Reads the axis and the angle of a quaternion, the way a step stores a turn.
 *
 * @remarks
 * A quaternion says the same rotation in two ways (the axis and the angle, or the negated axis and the negative angle),
 * and the record of a step keeps the shorter one: the angle is taken in 0..π, and a quaternion with a negative half
 * angle flips its axis instead. A quaternion with no turn at all has no axis: the Z axis is the one it reports, with an
 * angle of zero, which is a step nobody makes.
 *
 * @param turn The turn to read.
 *
 * @returns The axis and the angle of it.
 */
export function turnAxisAngleOf(turn: Quaternion): TurnAxisAngle {
  let half = MathUtils.clamp(turn.w, -1, 1)
  let sign = 1

  if (half < 0) {
    half = -half
    sign = -1
  }

  const angle = 2 * Math.acos(MathUtils.clamp(half, -1, 1))
  const squared = half * half
  const sine = Math.sqrt(Math.max(0, 1 - squared))
  const axis = new Vector3(0, 0, sign)

  if (sine > 1e-6) {
    axis.set((sign * turn.x) / sine, (sign * turn.y) / sine, (sign * turn.z) / sine)
  }

  return { axis, angle }
}
