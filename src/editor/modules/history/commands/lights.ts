/**
 * The commands of the light records.
 */

import type { ArxLight } from 'arx-convert/types'
import type { HistoryCommand } from '../history.ts'
import { labelOf } from '../records/label.ts'
import type { DeleteLightsRecord, LightInsertion, MutableLevel, SetLightRecord } from '../records/types.ts'

/**
 * Builds the command of a light edit.
 *
 * @remarks
 * The two halves are the two snapshots of the record: the step writes the light after the edit, the undo the one before
 * it. The lists are aligned (the index, the light before it and the light after it), and a record whose lists do not line
 * up, or a light the level no longer has, gives no command instead of writing the wrong index.
 *
 * @param record The record of the step.
 * @param level The level the step changes.
 *
 * @returns The command, or undefined when a light of the record is not in the level.
 */
export function lightCommandOf(record: SetLightRecord, level: MutableLevel): HistoryCommand | undefined {
  if (record.before.length !== record.indices.length || record.after.length !== record.indices.length) {
    return undefined
  }

  for (const index of record.indices) {
    if (level.lights[index] === undefined) {
      return undefined
    }
  }

  return {
    label: labelOf(record),
    record,
    apply: (): void => {
      level.setLights(
        record.after.map((light, at) => {
          return { index: record.indices[at], light }
        }),
      )
    },
    revert: (): void => {
      level.setLights(
        record.before.map((light, at) => {
          return { index: record.indices[at], light }
        }),
      )
    },
  }
}

/**
 * Builds the command of a delete of lights.
 *
 * @remarks
 * The two halves are the two lists of the record: the step takes the lights out, and the undo puts them back at the
 * indices they had, so the lights after them are the ones of the level again. The lists are aligned (the index and the
 * light at the same place), and a record whose lists do not line up, or a light the level no longer has, gives no
 * command instead of taking out the wrong index.
 *
 * @param record The record of the step.
 * @param level The level the step changes.
 *
 * @returns The command, or undefined when a light of the record is not in the level.
 */
export function deleteLightsCommandOf(record: DeleteLightsRecord, level: MutableLevel): HistoryCommand | undefined {
  if (record.lights.length !== record.indices.length) {
    return undefined
  }

  const captured: ArxLight[] = []

  for (const index of record.indices) {
    const light = level.lights[index]

    if (light === undefined) {
      return undefined
    }

    captured.push(light)
  }

  return {
    label: labelOf(record),
    record,
    apply: (): void => {
      level.removeLights(record.indices)
    },
    revert: (): void => {
      const insertions: LightInsertion[] = []

      for (const [at, index] of record.indices.entries()) {
        // the light of the level goes back, not a copy: a group holds the object (TODO 379)
        const light = captured[at]

        if (light !== undefined) {
          insertions.push({ index, light })
        }
      }

      level.insertLights(insertions)
    },
  }
}
