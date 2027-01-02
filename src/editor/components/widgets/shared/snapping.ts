import { shallowRef } from 'vue'
import { isEditableTarget } from '../../../modules/keyboard/functions.ts'
import { parseJson } from '../../../modules/persistedRef/functions.ts'
import { persistedRef } from '../../../modules/persistedRef/persistedRef.ts'

/**
 * The turn the rotate gizmo snaps to when the author does not hold Shift, in degrees.
 *
 * @remarks
 * The rings of the gizmo follow the walls of a level, and 15 degrees gives the quarters, the halves and the eighths in
 * one drag. It is a **preference of the editor**, not a value of the level: a persisted ref, so a later control (the
 * magnet of the snapping round) can change it while the editor runs.
 */
export const DEFAULT_ROTATION_SNAP_DEGREES = 15

/**
 * The turn the rotate gizmo snaps to while Shift is held, in degrees.
 *
 * @remarks
 * The coarse step of a drag: the same four quarters, but a quarter in one move (45, 90, 135…). It is one of the three
 * steps of the rotate snap.
 */
export const COARSE_ROTATION_SNAP_DEGREES = 45

/**
 * The three steps of the rotate snap, in the order the control cycles through them.
 */
export const ROTATION_SNAP_STEPS = [1, 15, COARSE_ROTATION_SNAP_DEGREES] as const

/**
 * The step the rotate gizmo snaps to, in degrees.
 *
 * @remarks
 * The three steps are 1, 15 and 45 degrees, and 15 is the default. A stored value outside the three falls back to the
 * default: an older build may have kept another number in the same key.
 */
export const rotationSnapDegrees = persistedRef<number>({
  key: 'rotationSnapDegrees',
  defaultValue: DEFAULT_ROTATION_SNAP_DEGREES,
  persistInLocalStorage: true,
  deserialize: (raw: string): number | undefined => {
    const value = parseJson(raw)

    if (typeof value === 'number' && ROTATION_SNAP_STEPS.includes(value as (typeof ROTATION_SNAP_STEPS)[number])) {
      return value
    }

    return undefined
  },
})

/**
 * Whether Shift is held, as the last key event of the window said.
 *
 * @remarks
 * It is a ref of the **editor**, not of a widget: the magnet of the 3D view and the rotate gizmo both read it, and the
 * view has to flip the two switches on the key itself, before the pointer moves (the key event is the whole gesture on
 * those two switches). Holding Shift negates the clicked state of both. The listeners live in {@link startSnapModifier}.
 */
export const snapModifierHeld = shallowRef(false)

/**
 * Whether the listeners of Shift are on.
 */
let snapModifierStarted = false

/**
 * The state of the Shift the editor follows, from a key event of the window.
 *
 * @remarks
 * A text field has the keyboard while the author types in it: Shift selects the text there, so the magnet of the
 * walkable view and the coarse step of the rotate gizmo must not light up on it (2026-11-23, the owner). The state
 * falls back to false while a field is focused, so a Shift held before the focus does not stay on either.
 *
 * @param target The target of the key event.
 * @param shiftKey Whether the event says Shift is held.
 *
 * @returns The state the modifier takes.
 */
export function snapModifierOfEvent(target: unknown, shiftKey: boolean): boolean {
  if (isEditableTarget(target)) {
    return false
  }

  return shiftKey
}

/**
 * Starts following the Shift key.
 *
 * @remarks
 * A key event is the only source: `keydown` and `keyup` both carry `shiftKey`, so a Shift pressed while the pointer
 * stands still still moves the state, and `blur` lets the key go when the window loses the focus (a release outside the
 * page would leave the coarse step on). The listeners stay for the life of the page, and a second call is a no-op.
 */
export function startSnapModifier(): void {
  if (snapModifierStarted) {
    return
  }

  snapModifierStarted = true

  /**
   * Writes the Shift of a key event.
   *
   * @param event The key event of the window.
   */
  function update(event: KeyboardEvent): void {
    snapModifierHeld.value = snapModifierOfEvent(event.target, event.shiftKey)
  }

  /**
   * Lets the key go when the window loses the focus.
   */
  function reset(): void {
    snapModifierHeld.value = false
  }

  globalThis.addEventListener('keydown', update)
  globalThis.addEventListener('keyup', update)
  window.addEventListener('blur', reset)
}

/**
 * The next step of the three-step rotate snap.
 *
 * @param step The current step of the rotate snap.
 *
 * @returns The next step: 1 to 15, 15 to 45, 45 to 1.
 */
export function nextRotationSnapOf(step: number): number {
  const index = ROTATION_SNAP_STEPS.indexOf(step as (typeof ROTATION_SNAP_STEPS)[number])

  if (index === -1) {
    return DEFAULT_ROTATION_SNAP_DEGREES
  }

  const next = ROTATION_SNAP_STEPS[(index + 1) % ROTATION_SNAP_STEPS.length]

  return next ?? DEFAULT_ROTATION_SNAP_DEGREES
}

/**
 * The step the rotate gizmo uses now, with the Shift key taken into account.
 *
 * @param shiftHeld Whether the author holds Shift.
 *
 * @returns The step in degrees: the next one while Shift is held, the stored one otherwise.
 */
export function rotationSnapFor(shiftHeld: boolean): number {
  if (shiftHeld) {
    return nextRotationSnapOf(rotationSnapDegrees.value)
  }

  return rotationSnapDegrees.value
}

/**
 * The step the rotate gizmo uses for a selection.
 *
 * @remarks
 * The faces take the effective step, with Shift showing its next one. The point-like kinds keep their free turn and
 * take only the coarse 45 degree step, as before the three-step control.
 *
 * @param hasFaces Whether the selection holds faces.
 * @param shiftHeld Whether Shift is held.
 *
 * @returns The step in degrees, or `undefined` when the turn is free.
 */
export function rotationSnapStepOf(hasFaces: boolean, shiftHeld: boolean): number | undefined {
  const step = rotationSnapFor(shiftHeld)

  if (hasFaces || step === COARSE_ROTATION_SNAP_DEGREES) {
    return step
  }

  return undefined
}

/**
 * The distance, in the pixels of the canvas, a snap may take the selection, when the author did not set one.
 *
 * @remarks
 * A screen-space distance is the same gesture at every zoom: the author aims at a corner of the view, not at a number of
 * world units that grow with the distance of the camera. It was 12, and the owner asked for 20 so the snap is easier to
 * see (2026-11-21); the settings widget lets the author change it.
 */
export const DEFAULT_SNAP_THRESHOLD_PX = 20

/**
 * The farthest, in pixels of the canvas, a snap may take the selection.
 *
 * @remarks
 * The three snaps of the translate drag (the vertex, the edge rail and the plane) read this one, and the Edit Settings
 * widget writes it. A stored value this build can not use falls back to the default.
 */
export const snapThresholdPx = persistedRef<number>({
  key: 'snapThresholdPx',
  defaultValue: DEFAULT_SNAP_THRESHOLD_PX,
  persistInLocalStorage: true,
  deserialize: (raw: string): number | undefined => {
    const value = parseJson(raw)

    if (
      typeof value === 'number' &&
      Number.isFinite(value) &&
      Number.isSafeInteger(value) &&
      value >= 1 &&
      value <= 80
    ) {
      return value
    }

    return undefined
  },
})

/**
 * Whether the translate gizmo snaps the selection at all.
 *
 * @remarks
 * The magnet of the 3D view is this switch, and it starts **off**: the snap is a help, not the rule. Holding Shift
 * negates it for the length of a drag, the same way it negates the coarse switch of the rotate gizmo. The Edit Settings
 * widget shows the same switch, and picks which of the snaps it runs.
 */
export const snapEnabled = persistedRef<boolean>({
  key: 'vertexSnapEnabled',
  defaultValue: false,
  persistInLocalStorage: true,
})

/**
 * Whether the snap of a drag may take a corner to a vertex of the level.
 */
export const snapVertexEnabled = persistedRef<boolean>({
  key: 'snapVertexEnabled',
  defaultValue: true,
  persistInLocalStorage: true,
})

/**
 * Whether the snap of a drag may rail the edge of the selection on an edge of the level.
 */
export const snapEdgeEnabled = persistedRef<boolean>({
  key: 'snapEdgeEnabled',
  defaultValue: true,
  persistInLocalStorage: true,
})

/**
 * Whether the snap of a drag may land a corner on the plane of a face of the level.
 */
export const snapPlaneEnabled = persistedRef<boolean>({
  key: 'snapPlaneEnabled',
  defaultValue: true,
  persistInLocalStorage: true,
})

/**
 * One axis of the game the gizmo of a drag moves along.
 */
export type SnapAxis = 'x' | 'y' | 'z'

/**
 * The axes a drag may snap on, from the handle of the gizmo.
 *
 * @remarks
 * The handle says which arrows are under the pointer: one for an axis, two for a plane. The snap corrects only those
 * coordinates, so a drag along the game's Z keeps the X and Y the author chose, and a plane brings both of its axes.
 *
 * @param axis The handle of the gizmo, like `X` or `XZ`.
 *
 * @returns The axes, or none when the handle is not one of the arrows (the screen-space ring).
 */
export function snapAxesOf(axis: string | null | undefined): readonly SnapAxis[] {
  if (axis === null || axis === undefined) {
    return []
  }

  const handles: Readonly<Record<string, readonly SnapAxis[]>> = {
    X: ['x'],
    Y: ['y'],
    Z: ['z'],
    XY: ['x', 'y'],
    YZ: ['y', 'z'],
    XZ: ['x', 'z'],
  }

  return handles[axis.toUpperCase()] ?? []
}

/**
 * A corner or a vertex, as the canvas shows it.
 */
export type ScreenPoint = {
  readonly x: number
  readonly y: number
}

/**
 * The closest pair of a corner and a vertex, within the threshold.
 */
export type SnapPair = {
  /**
   * The index of the corner in the list it came from.
   */
  readonly corner: number
  /**
   * The index of the vertex in the list it came from.
   */
  readonly target: number
  /**
   * How far the two are on the canvas, in pixels.
   */
  readonly distance: number
}

/**
 * How far two points of the canvas are.
 *
 * @param from One point.
 * @param to The other.
 *
 * @returns The distance in pixels.
 */
export function screenDistance(from: ScreenPoint, to: ScreenPoint): number {
  return Math.hypot(from.x - to.x, from.y - to.y)
}

/**
 * Reads the closest vertex of every corner of a frame.
 *
 * @remarks
 * Every corner gets its own nearest vertex: a face has four of them, and three of those may stand over a vertex at the
 * same time. The pairs are what the marker of the snap shows, and the closest of them is the one the translation
 * follows.
 *
 * @param corners The corners of the selection, as the canvas shows them.
 * @param targets The vertices of the level, as the canvas shows them.
 * @param threshold The farthest a pair may be, in pixels.
 *
 * @returns The nearest vertex of each corner, within the threshold.
 */
export function nearestSnapPairs(
  corners: readonly ScreenPoint[],
  targets: readonly ScreenPoint[],
  threshold = snapThresholdPx.value,
): SnapPair[] {
  const pairs: SnapPair[] = []

  for (const [cornerIndex, from] of corners.entries()) {
    let best: SnapPair | undefined

    for (const [target, to] of targets.entries()) {
      const distance = screenDistance(from, to)

      if (!Number.isFinite(distance) || distance > threshold) {
        continue
      }

      if (best === undefined || distance < best.distance) {
        best = { corner: cornerIndex, target, distance }
      }
    }

    if (best !== undefined) {
      pairs.push(best)
    }
  }

  return pairs
}

/**
 * Reads the closest corner-to-vertex pair of a frame.
 *
 * @param corners The corners of the selection, as the canvas shows them.
 * @param targets The vertices of the level, as the canvas shows them.
 * @param threshold The farthest a pair may be, in pixels.
 *
 * @returns The closest pair within the threshold, or `undefined` when there is none.
 */
export function nearestSnapPair(
  corners: readonly ScreenPoint[],
  targets: readonly ScreenPoint[],
  threshold = snapThresholdPx.value,
): SnapPair | undefined {
  return nearestSnapPairs(corners, targets, threshold).toSorted((one, other) => {
    return one.distance - other.distance
  })[0]
}
