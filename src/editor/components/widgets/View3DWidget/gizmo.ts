/**
 * The parts the gizmos of the walkable view share: the turn of the game's axes, the guard of the press, the turn a
 * quaternion says, and the scale a drag of the center handle gives.
 *
 * @remarks
 * The parts live in files of their own under `gizmo/`: `frame.ts` (the half turn between the frame of the scene and the
 * frame of the game), `press.ts` (the window a drag opens for the click of the camera), `turn.ts` (the axis and angle of
 * a turn) and `scale.ts` (the scale of the selection, kept away from zero). The gizmo of the selection, of a light and of
 * the spawn import from here, so none of them is the home of the machine of the others (2026-11-29, the housekeeping).
 */
export * from './gizmo/frame.ts'
export * from './gizmo/press.ts'
export * from './gizmo/scale.ts'
export * from './gizmo/turn.ts'
