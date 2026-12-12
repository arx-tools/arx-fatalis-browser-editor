import { onMetadataStep, type HistoryCommand } from '../history/history.ts'
import { appliedChangeOf, revertedChangeOf, type RoomsSourceChange } from '../history/records/roomsSource.ts'
import type { HistoryRecord } from '../history/records/types.ts'

/**
 * The applier of a step of the source of the `.rooms` editor: it applies a change to the source on the screen, and runs
 * the rebuild of it.
 */
export type RoomsSourceApplier = (change: RoomsSourceChange, caret: number) => void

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
 * Applies a change to the source on the editor on the screen.
 *
 * @param change The change of the step, in the direction the step goes.
 * @param caret The place of the caret in the source after the change, as an offset from the start of the text.
 */
export function applyRoomsSource(change: RoomsSourceChange, caret: number): void {
  applier?.(change, caret)
}

/**
 * Builds the step of a stored change of the source.
 *
 * @param record The record of the step.
 *
 * @returns The step, or `undefined` when the record is not a change of this build.
 */
export function roomsSourceCommandOf(record: HistoryRecord): HistoryCommand | undefined {
  if (record.kind !== 'roomsSource') {
    return undefined
  }

  const applied = appliedChangeOf(record)
  const reverted = revertedChangeOf(record)

  if (applied === undefined || reverted === undefined) {
    return undefined
  }

  return {
    label: 'Edit the .rooms source',
    record,
    // the source is metadata of the level: the rebuild replaces every polygon, and the step of the text is not one of
    // the faces (a rebuild keeps it, see `History.dropLevelSteps`)
    metadata: true,
    apply: (): void => {
      applyRoomsSource(applied, record.cursor)
    },
    revert: (): void => {
      applyRoomsSource(reverted, applied.at)
    },
  }
}

/**
 * Starts the steps of the source: the builder the replay of a level puts them on the stack with.
 *
 * @remarks
 * The steps of the source are written down with the steps of the level, and the replay of a level puts a metadata step
 * back on the stack without running it (the text of the source comes from the draft of the level). The builder lives
 * here, beside the applier it reaches the editor on the screen through, and the app starts it with the other modules of
 * the level, before the first map opens (2026-12-12, the owner: the source steps were lost on a reload).
 */
export function startRoomsSourceHistory(): void {
  onMetadataStep(roomsSourceCommandOf)
}
