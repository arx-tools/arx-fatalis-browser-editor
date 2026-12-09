import { HISTORY_RECORD_VERSION, type RoomsSourceRecord } from './types.ts'

/**
 * Builds the step that replaces the source of the `.rooms` editor.
 *
 * @param from The source of the editor before the step.
 * @param to The source of the editor after the step.
 * @param cursor The place of the caret in the source after the step, as an offset from the start of the text.
 *
 * @returns The record of the step.
 */
export function createRoomsSourceRecord(from: string, to: string, cursor: number): RoomsSourceRecord {
  return { version: HISTORY_RECORD_VERSION, kind: 'roomsSource', from, to, cursor }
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
