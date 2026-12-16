import type { ArxInteractiveObject, ArxLight } from 'arx-convert/types'
import type { HistoryRecord, MutableLevel } from './types.ts'
import { createCompositeRecord } from './composite.ts'
import { createDeleteEntitiesRecord } from './entities.ts'
import { createDeleteFacesRecord } from './faces.ts'
import { createDeleteLightsRecord } from './lights.ts'

/**
 * The selected indices of the kinds a delete can take out of the level.
 */
export type DeleteSelectionIndices = {
  /**
   * The selected polygon indices.
   */
  readonly faces: readonly number[]
  /**
   * The selected indices of the lights.
   */
  readonly lights: readonly number[]
  /**
   * The selected indices of the interactive objects.
   */
  readonly entities: readonly number[]
}

/**
 * Builds the record of a delete of the selection.
 *
 * @remarks
 * The faces, the lights and the entities are three lists of the level, so a delete of all of them is one step of the
 * history: a composite of the records of the kinds the selection holds (TODO 254). The spawn is not in the selection of
 * this builder: it can not be deleted. An index that the level does not have is left out, so a stale pick can not take
 * away the valid ones with its missing command.
 *
 * @param level The level the selection stands in.
 * @param selected The selected indices of the three kinds.
 *
 * @returns The record of the step, or `undefined` when the selection holds nothing the level has.
 */
export function createDeleteSelectionRecord(
  level: Pick<MutableLevel, 'entities' | 'lights' | 'polygons'>,
  selected: DeleteSelectionIndices,
): HistoryRecord | undefined {
  const records: HistoryRecord[] = []

  const faces = selected.faces.filter((index) => {
    return level.polygons[index] !== undefined
  })

  if (faces.length > 0) {
    records.push(createDeleteFacesRecord(faces))
  }

  const lights: Array<{ readonly index: number; readonly light: ArxLight }> = []

  for (const index of selected.lights) {
    const light = level.lights[index]

    if (light !== undefined) {
      lights.push({ index, light })
    }
  }

  if (lights.length > 0) {
    records.push(createDeleteLightsRecord(lights))
  }

  const entities: Array<{ readonly index: number; readonly entity: ArxInteractiveObject }> = []

  for (const index of selected.entities) {
    const entity = level.entities[index]

    if (entity !== undefined) {
      entities.push({ index, entity })
    }
  }

  if (entities.length > 0) {
    records.push(createDeleteEntitiesRecord(entities))
  }

  if (records.length === 0) {
    return undefined
  }

  if (records.length === 1) {
    const only = records[0]

    if (only !== undefined) {
      return only
    }
  }

  return createCompositeRecord(records)
}
