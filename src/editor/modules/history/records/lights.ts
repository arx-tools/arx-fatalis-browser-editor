import type { ArxLight } from 'arx-convert/types'
import {
  HISTORY_RECORD_VERSION,
  type DeleteLightsRecord,
  type InsertLightsRecord,
  type SetLightEdit,
  type SetLightRecord,
} from './types.ts'

/**
 * Copies a light of a step, so the record does not share the vectors of the level.
 *
 * @param light The light to copy.
 *
 * @returns A light with vectors of its own.
 */
export function copyLightOf(light: ArxLight): ArxLight {
  return {
    ...light,
    position: { ...light.position },
    color: { ...light.color },
    exFlicker: { ...light.exFlicker },
  }
}

/**
 * Builds the record of a light edit, the way a step writes it down.
 *
 * @remarks
 * The lights are sorted by their index and a light that comes twice is one, so the same selection gives the same record
 * whatever order the store held it in. The two snapshots are copied: the map keeps the live light, and a later edit of
 * it must not reach back into the step.
 *
 * @param edits The lights the step writes, with their two snapshots.
 *
 * @returns The record of the step.
 */
export function createSetLightRecord(edits: Iterable<SetLightEdit>): SetLightRecord {
  const byIndex = new Map<number, SetLightEdit>()

  for (const edit of edits) {
    if (!byIndex.has(edit.index)) {
      byIndex.set(edit.index, edit)
    }
  }

  const sorted = byIndex
    .values()
    .toArray()
    .toSorted((one, other) => {
      return one.index - other.index
    })

  return {
    version: HISTORY_RECORD_VERSION,
    kind: 'setLight',
    indices: sorted.map((edit) => {
      return edit.index
    }),
    before: sorted.map((edit) => {
      return copyLightOf(edit.before)
    }),
    after: sorted.map((edit) => {
      return copyLightOf(edit.after)
    }),
  }
}

/**
 * Builds the record of a delete of lights, the way a step writes it down.
 *
 * @remarks
 * The lights are sorted by their index and a light that comes twice is one, so the same selection gives the same record
 * whatever order the store held it in (the rule of the edit record). The lights are copied: the map keeps the live ones
 * until the step takes them out, and a later edit of a light must not reach back into the step that restores it.
 *
 * @param removals The lights the step takes out, with their index.
 *
 * @returns The record of the step.
 */
export function createDeleteLightsRecord(
  removals: Iterable<{ readonly index: number; readonly light: ArxLight }>,
): DeleteLightsRecord {
  const byIndex = new Map<number, { readonly index: number; readonly light: ArxLight }>()

  for (const removal of removals) {
    if (!byIndex.has(removal.index)) {
      byIndex.set(removal.index, removal)
    }
  }

  const sorted = byIndex
    .values()
    .toArray()
    .toSorted((one, other) => {
      return one.index - other.index
    })

  return {
    version: HISTORY_RECORD_VERSION,
    kind: 'deleteLights',
    indices: sorted.map((removal) => {
      return removal.index
    }),
    lights: sorted.map((removal) => {
      return copyLightOf(removal.light)
    }),
  }
}

/**
 * Builds the record of a light insertion, the way a step writes it down.
 *
 * @remarks
 * The insertions are sorted by their index and an insertion that comes twice is one, so the same selection gives the
 * same record whatever order the store held it in. The lights are copied: the map keeps the live light, and a later edit
 * of it must not reach back into the step.
 *
 * @param insertions The new lights, with the index each of them takes.
 *
 * @returns The record of the step.
 */
export function createInsertLightsRecord(
  insertions: Iterable<{ readonly index: number; readonly light: ArxLight }>,
): InsertLightsRecord {
  const byIndex = new Map<number, { readonly index: number; readonly light: ArxLight }>()

  for (const insertion of insertions) {
    if (!byIndex.has(insertion.index)) {
      byIndex.set(insertion.index, insertion)
    }
  }

  const sorted = byIndex
    .values()
    .toArray()
    .toSorted((one, other) => {
      return one.index - other.index
    })

  return {
    version: HISTORY_RECORD_VERSION,
    kind: 'insertLights',
    indices: sorted.map((insertion) => {
      return insertion.index
    }),
    lights: sorted.map((insertion) => {
      return copyLightOf(insertion.light)
    }),
  }
}
