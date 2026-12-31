import type { HistoryCommand } from '../history.ts'
import { labelOf } from '../records/label.ts'
import type { MutableLevel, SubdivideFacesRecord } from '../records/types.ts'

/**
 * Builds the command of a permanent split of model faces.
 *
 * @remarks
 * The step replaces the model face list of the level with the baked tiles. The level of a test that has no model faces
 * (or no way to set them) can not run the step: the command is then missing, the same way a face step is missing when
 * the face is no longer in the level.
 *
 * @param record The record of the step.
 * @param level The level the step changes.
 *
 * @returns The command, or undefined when the level has no model face state to change.
 */
export function subdivideFacesCommandOf(record: SubdivideFacesRecord, level: MutableLevel): HistoryCommand | undefined {
  const { setModelPolygons } = level

  if (setModelPolygons === undefined) {
    return undefined
  }

  const setModel = setModelPolygons.bind(level)

  return {
    label: labelOf(record),
    record,
    apply: (): void => {
      setModel(record.after)
    },
    revert: (): void => {
      setModel(record.before)
    },
  }
}
