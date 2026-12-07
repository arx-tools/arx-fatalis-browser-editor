import { HISTORY_RECORD_VERSION, type RoomsSourceRecord } from './types.ts'

/**
 * Builds the step that replaces the source of the `.rooms` editor.
 *
 * @param from The source of the editor before the step.
 * @param to The source of the editor after the step.
 *
 * @returns The record of the step.
 */
export function createRoomsSourceRecord(from: string, to: string): RoomsSourceRecord {
  return { version: HISTORY_RECORD_VERSION, kind: 'roomsSource', from, to }
}
