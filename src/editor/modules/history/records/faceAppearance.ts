import { HISTORY_RECORD_VERSION, type SetBlendRecord, type SetFlagsRecord } from './types.ts'

/**
 * A face whose flags a step changes.
 */
export type FaceFlagChange = {
  readonly index: number
  readonly before: number
  readonly after: number
}

/**
 * Builds the record of a flag change, the way a step writes it down.
 *
 * @param changes The faces and their flags before and after the step.
 *
 * @returns The record of the step.
 */
export function createSetFlagsRecord(changes: Iterable<FaceFlagChange>): SetFlagsRecord {
  const byFace = new Map<number, FaceFlagChange>()

  for (const change of changes) {
    byFace.set(change.index, change)
  }

  const sorted = byFace
    .values()
    .toArray()
    .toSorted((one, other) => {
      return one.index - other.index
    })

  return {
    version: HISTORY_RECORD_VERSION,
    kind: 'setFlags',
    faces: sorted.map((change) => {
      return change.index
    }),
    before: sorted.map((change) => {
      return change.before
    }),
    after: sorted.map((change) => {
      return change.after
    }),
  }
}

/**
 * A face whose blend a step changes.
 */
export type FaceBlendChange = {
  readonly index: number
  readonly beforeFlags: number
  readonly beforeTransval: number
  readonly afterFlags: number
  readonly afterTransval: number
}

/**
 * Builds the record of a blend change, the way a step writes it down.
 *
 * @param changes The faces and their two states.
 *
 * @returns The record of the step.
 */
export function createSetBlendRecord(changes: Iterable<FaceBlendChange>): SetBlendRecord {
  const byFace = new Map<number, FaceBlendChange>()

  for (const change of changes) {
    byFace.set(change.index, change)
  }

  const sorted = byFace
    .values()
    .toArray()
    .toSorted((one, other) => {
      return one.index - other.index
    })

  return {
    version: HISTORY_RECORD_VERSION,
    kind: 'setBlend',
    faces: sorted.map((change) => {
      return change.index
    }),
    beforeFlags: sorted.map((change) => {
      return change.beforeFlags
    }),
    beforeTransval: sorted.map((change) => {
      return change.beforeTransval
    }),
    afterFlags: sorted.map((change) => {
      return change.afterFlags
    }),
    afterTransval: sorted.map((change) => {
      return change.afterTransval
    }),
  }
}
