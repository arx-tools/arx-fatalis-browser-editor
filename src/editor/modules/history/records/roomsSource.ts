import { HISTORY_RECORD_VERSION, type RoomsSourceRecord } from './types.ts'

/**
 * One change of the source of the `.rooms` editor: the text it takes out and the one it puts in, at an offset.
 *
 * @remarks
 * The step of the source is a change of a text, and the two texts it makes are the same change in the two directions:
 * the undo takes {@link RoomsSourceChange.inserted} back out and puts {@link RoomsSourceChange.removed} in its place,
 * and the redo does the other way round (see {@link appliedChangeOf} and {@link revertedChangeOf}).
 */
export type RoomsSourceChange = {
  /**
   * The offset both texts share up to, from the start of the source.
   */
  readonly at: number
  /**
   * The text the change takes out, at {@link RoomsSourceChange.at}.
   */
  readonly removed: string
  /**
   * The text the change puts in, at {@link RoomsSourceChange.at}.
   */
  readonly inserted: string
}

/**
 * Reads the place two sources of the editor differ at.
 *
 * @remarks
 * The step of a source is a change of a text: the undo puts the source before the change back, and the caret stands at
 * the first character the two sources do not share, which is the start of the change (the caret of the step is the one
 * after it). The same source has the end of it, which is where a caret after the change would stand.
 *
 * @param from The source before the step.
 * @param to The source after the step.
 *
 * @returns The offset of the first difference, from the start of the text.
 */
export function editPointOf(from: string, to: string): number {
  const length = Math.min(from.length, to.length)
  let at = 0

  while (at < length && from[at] === to[at]) {
    at = at + 1
  }

  return at
}

/**
 * Reads the number of characters the end of the two sources shares.
 *
 * @param from The source before the step.
 * @param to The source after the step.
 * @param limit The number of characters the two may share, at most.
 *
 * @returns The length of the shared end.
 */
function sharedEndOf(from: string, to: string, limit: number): number {
  let length = 0

  while (length < limit && from[from.length - 1 - length] === to[to.length - 1 - length]) {
    length = length + 1
  }

  return length
}

/**
 * Builds the change the two sources differ in.
 *
 * @remarks
 * The change is the shortest piece of the two texts that makes one of the other: the shared start and the shared end
 * stay out of it, so a keystroke is one character and a paste is the text that was pasted. The two ends are counted
 * so the two do not overlap: a source that starts with the other keeps its difference in the middle.
 *
 * @param from The source before the step.
 * @param to The source after the step.
 *
 * @returns The change of the step.
 */
export function changeOfSources(from: string, to: string): RoomsSourceChange {
  const at = editPointOf(from, to)
  const limit = Math.min(from.length, to.length) - at
  const end = sharedEndOf(from, to, limit)

  return {
    at,
    removed: from.slice(at, from.length - end),
    inserted: to.slice(at, to.length - end),
  }
}

/**
 * Builds the step that changes the source of the `.rooms` editor.
 *
 * @param from The source of the editor before the step.
 * @param to The source of the editor after the step.
 * @param cursor The place of the caret in the source after the step, as an offset from the start of the text.
 *
 * @returns The record of the step.
 */
export function createRoomsSourceRecord(from: string, to: string, cursor: number): RoomsSourceRecord {
  return { version: HISTORY_RECORD_VERSION, kind: 'roomsSource', ...changeOfSources(from, to), cursor }
}

/**
 * Reads the change a record of a step makes to the source.
 *
 * @param record The record of the step.
 *
 * @returns The change the step makes when it is run, or `undefined` when the record is not one of this build.
 */
export function appliedChangeOf(record: RoomsSourceRecord): RoomsSourceChange | undefined {
  if (typeof record.at !== 'number' || typeof record.removed !== 'string' || typeof record.inserted !== 'string') {
    return undefined
  }

  return { at: record.at, removed: record.removed, inserted: record.inserted }
}

/**
 * Reads the change that takes a step back.
 *
 * @param record The record of the step.
 *
 * @returns The change the undo makes, or `undefined` when the record is not one of this build.
 */
export function revertedChangeOf(record: RoomsSourceRecord): RoomsSourceChange | undefined {
  const change = appliedChangeOf(record)

  if (change === undefined) {
    return undefined
  }

  return { at: change.at, removed: change.inserted, inserted: change.removed }
}

/**
 * Tells whether the source stands on the state the change goes from.
 *
 * @remarks
 * The step of the source is a change and not a text: it applies to the source of the moment, so a record on a text it
 * was not made on would write the change to the wrong place. The editor checks the text at the place before it applies
 * one (see `RoomsEditorWidget.applySourceFromHistory`).
 *
 * @param source The source of the editor now.
 * @param change The change of the step.
 *
 * @returns True when the text of the source at the place of the change is the one the change goes from.
 */
export function isChangeOfSource(source: string, change: RoomsSourceChange): boolean {
  return change.at <= source.length && source.slice(change.at, change.at + change.removed.length) === change.removed
}

/**
 * Applies a change of the source to a text.
 *
 * @param source The source of the editor now.
 * @param change The change of the step.
 *
 * @returns The source after the change.
 */
export function changedSourceOf(source: string, change: RoomsSourceChange): string {
  return source.slice(0, change.at) + change.inserted + source.slice(change.at + change.removed.length)
}
