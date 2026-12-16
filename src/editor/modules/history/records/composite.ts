import { HISTORY_RECORD_VERSION, type CompositeRecord, type HistoryRecord } from './types.ts'

/**
 * Builds the record of one gesture that touched more than one kind of the selection.
 *
 * @param records The records of the kinds the gesture moved, in the order they are applied.
 *
 * @returns The composite record, with a copy of the list.
 */
export function createCompositeRecord(records: readonly HistoryRecord[]): CompositeRecord {
  return {
    version: HISTORY_RECORD_VERSION,
    kind: 'composite',
    records: [...records],
  }
}
