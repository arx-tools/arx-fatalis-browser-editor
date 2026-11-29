/**
 * How long after a drag of a gizmo the canvas counts as the gizmo's, and not as a click that locks the camera.
 *
 * @remarks
 * The click of the canvas comes after the release of the pointer, so a drag is over by then: the window is what tells
 * the two apart without a flag that a drag (which may fire no click) would leave behind. A click of the gizmo that
 * moved nothing does not start the window, so the user can click the middle of the view to walk again.
 */
export const LOCK_GUARD_MS = 300

/**
 * The guard that keeps the release of a drag away from the click of the camera.
 */
export type PressGuard = {
  /**
   * Notes that the gizmo moved something, so the click that comes after the drag is not a click of the camera.
   */
  touch: () => void
  /**
   * Tells whether the click that comes now belongs to the gizmo.
   *
   * @returns True while the window of the last drag is open.
   */
  isGizmoClick: () => boolean
}

/**
 * Builds the guard of a gizmo: every drag notes the time of its last move, and the click of the camera reads it.
 *
 * @returns The guard of the gizmo.
 */
export function createPressGuard(): PressGuard {
  let lastPress = Number.NEGATIVE_INFINITY

  return {
    touch: (): void => {
      lastPress = performance.now()
    },
    isGizmoClick: (): boolean => {
      return performance.now() - lastPress > LOCK_GUARD_MS
    },
  }
}
