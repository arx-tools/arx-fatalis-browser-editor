/**
 * The record type of the .rooms source steps.
 */

import type { FoldMark } from '../../../editorText/foldBlocks.ts'

/**
 * The step that changes the source of the `.rooms` editor.
 *
 * @remarks
 * The step is metadata: the level is rebuilt from the source, and the source is the one the draft of the editor keeps,
 * so the step is not replayed on a load. It **is** written down with the steps of the level, beside them: a load that
 * comes back to a level puts the source steps on the stack again, and the undo and the redo of an author survive it
 * (2026-12-12, the owner: the steps of the source were lost on a reload).
 *
 * The step keeps the **change**, not the two texts: a source of thousands of lines written into every step would fill
 * the storage of the browser in a few edits (the depth of the history is a hundred steps). The change is the piece the
 * two texts differ in, which is a word for a keystroke and the whole page for a paste.
 */
export type RoomsSourceRecord = {
  readonly version: number
  readonly kind: 'roomsSource'
  /**
   * The offset both texts share up to, from the start of the source.
   */
  readonly at: number
  /**
   * The text the step takes out of the source, at {@link RoomsSourceRecord.at}.
   */
  readonly removed: string
  /**
   * The text the step puts into the source, at {@link RoomsSourceRecord.at}.
   */
  readonly inserted: string
  /**
   * The place of the caret in the source after the step, as an offset from the start of the text.
   *
   * @remarks
   * The undo and the redo of the step put the caret on the place of the change, so a large source shows where the edit
   * was (TODO 425). The revert puts it on {@link RoomsSourceRecord.at}, which is the start of the change.
   */
  readonly cursor: number
  /**
   * The folds of the source before the step, when the step recorded them.
   *
   * @remarks
   * The fold is a view state of the source, and the host stores it beside the caret so an undo or a redo of a batch of
   * steps puts back the folds of the step it lands on. A record of an older build has no folds, and then the field
   * keeps the folds it maps through the change.
   */
  readonly foldsBefore?: readonly FoldMark[]
  /**
   * The folds of the source after the step, when the step recorded them.
   */
  readonly foldsAfter?: readonly FoldMark[]
}
