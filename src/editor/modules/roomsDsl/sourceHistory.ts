/**
 * The applier of a step of the source of the `.rooms` editor: it puts a source on the editor on the screen, and runs the
 * rebuild of it.
 */
export type RoomsSourceApplier = (source: string, caret: number) => void

/**
 * The editor on the screen, the one the steps of the source of the history write to.
 *
 * @remarks
 * The step of the source is a command of the history, and the command outlives the widget it was built in: a layout
 * switch puts the editor away and back, and the undo of a step of the source must reach the widget that is on the screen
 * now, not the one that recorded the step (2026-12-12, the owner: the undo of a texture change only moved the 3D view
 * after a layout switch).
 */
let applier: RoomsSourceApplier | undefined

/**
 * Gives the steps of the source the editor on the screen.
 *
 * @param next The applier of the widget that just mounted.
 */
export function setRoomsSourceApplier(next: RoomsSourceApplier): void {
  applier = next
}

/**
 * Takes the applier away when its widget goes, unless another widget took the place already.
 *
 * @param owner The applier of the widget that goes away.
 */
export function clearRoomsSourceApplier(owner: RoomsSourceApplier): void {
  if (applier === owner) {
    applier = undefined
  }
}

/**
 * Puts a source on the editor on the screen.
 *
 * @param source The source the step brings back.
 * @param caret The place of the caret in the source, as an offset from the start of the text.
 */
export function applyRoomsSource(source: string, caret: number): void {
  applier?.(source, caret)
}
