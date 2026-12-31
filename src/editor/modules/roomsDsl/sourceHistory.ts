import { onMetadataStep, type HistoryCommand } from '../history/history.ts'
import {
  appliedChangeOf,
  foldsOfRoomsSourceRecord,
  revertedChangeOf,
  type RoomsSourceChange,
} from '../history/records/roomsSource.ts'
import type { HistoryRecord } from '../history/records/types.ts'
import type { FoldMark } from '../editorText/foldBlocks.ts'
import { t as tr } from '../i18n/i18n.ts'

/**
 * The applier of a step of the source of the `.rooms` editor: it applies a change to the source on the screen, and runs
 * the rebuild of it.
 */
export type RoomsSourceApplier = (change: RoomsSourceChange, caret: number, folds?: readonly FoldMark[]) => void

/**
 * What the `.rooms` editor does around a history action.
 *
 * @remarks
 * The actions of the history are shared by every widget: the editor's own source is the one the `.rooms` editor keeps,
 * so before a step it has to take the pending text into the history, and the reset has to collect the changes it makes
 * in one batch. The widget that is on the screen registers these, the same way it registers the applier of the steps.
 */
export type RoomsSourceHistoryHooks = {
  /**
   * Puts the pending source of the editor on the history before the action.
   */
  readonly prepare: () => void
  /**
   * Starts the reset of the history: the changes of the source are collected until the end.
   */
  readonly beginReset: () => void
  /**
   * Ends the reset of the history: the collected changes are applied as one batch.
   */
  readonly endReset: () => void
  /**
   * Tells whether the source of the editor is still being applied, so another history action can not start now.
   */
  readonly isBusy: () => boolean
}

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
 * The hooks of the `.rooms` editor on the screen, when it has one.
 */
let historyHooks: RoomsSourceHistoryHooks | undefined

/**
 * Gives the steps of the history the hooks of the widget that just mounted.
 *
 * @param next The hooks of the widget.
 */
export function setRoomsSourceHistoryHooks(next: RoomsSourceHistoryHooks): void {
  historyHooks = next
}

/**
 * Takes the hooks away when the widget that registered them goes, unless another widget took the place already.
 *
 * @param owner The hooks of the widget that goes away.
 */
export function clearRoomsSourceHistoryHooks(owner: RoomsSourceHistoryHooks): void {
  if (historyHooks === owner) {
    historyHooks = undefined
  }
}

/**
 * Lets the `.rooms` editor commit the pending source before a history action.
 */
export function prepareRoomsSourceForHistory(): void {
  historyHooks?.prepare()
}

/**
 * Tells the `.rooms` editor that a reset of the history starts.
 */
export function beginRoomsSourceHistoryReset(): void {
  historyHooks?.beginReset()
}

/**
 * Tells the `.rooms` editor that the reset of the history has collected its steps.
 */
export function endRoomsSourceHistoryReset(): void {
  historyHooks?.endReset()
}

/**
 * Tells whether the source of the `.rooms` editor is still being applied.
 *
 * @returns True when a history action can not start now.
 */
export function isRoomsSourceHistoryBusy(): boolean {
  return historyHooks?.isBusy() ?? false
}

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
 * Tells whether a `.rooms` editor on the screen builds the drafts of the levels.
 *
 * @remarks
 * The editor applies the draft of a level it opens by itself. The watcher that builds the drafts of the layouts without
 * the editor must leave the level alone while an editor is on the screen: the two would build the same additive source
 * into the level twice.
 *
 * @returns True when a `.rooms` editor has registered its applier.
 */
export function hasRoomsSourceApplier(): boolean {
  return applier !== undefined
}

/**
 * Applies a change to the source on the editor on the screen.
 *
 * @param change The change of the step, in the direction the step goes.
 * @param caret The place of the caret in the source after the change, as an offset from the start of the text.
 * @param folds The folds of the source after the change, when the step recorded them.
 */
export function applyRoomsSource(change: RoomsSourceChange, caret: number, folds?: readonly FoldMark[]): void {
  applier?.(change, caret, folds)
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
  const folds = foldsOfRoomsSourceRecord(record)

  if (applied === undefined || reverted === undefined) {
    return undefined
  }

  return {
    get label(): string {
      return tr('ui.modules.roomsDsl.sourceHistory.editTheRoomsSource')
    },
    record,
    // the source is metadata of the level: the rebuild replaces every polygon, and the step of the text is not one of
    // the faces (a rebuild keeps it, see `History.dropLevelSteps`)
    metadata: true,
    apply: (): void => {
      applyRoomsSource(applied, record.cursor, folds.after)
    },
    revert: (): void => {
      applyRoomsSource(reverted, applied.at, folds.before)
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
