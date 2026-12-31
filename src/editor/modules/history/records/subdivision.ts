import type { ArxPolygon } from 'arx-convert/types'
import { HISTORY_RECORD_VERSION, type SubdivideFacesRecord } from './types.ts'

/**
 * Builds the record of the permanent split of model faces.
 *
 * @remarks
 * The record carries the model face list before and after the split: the before list is what the undo puts back, the
 * after list is the baked tile polygons that take the large faces' place. The faces are the indices of the model faces
 * in the before list, so the label can name how many were split.
 *
 * @param faces The model faces, by their index in the before list.
 * @param before The model faces before the split.
 * @param after The model faces after the split.
 *
 * @returns The record of the step.
 */
export function createSubdivideFacesRecord(
  faces: readonly number[],
  before: readonly ArxPolygon[],
  after: readonly ArxPolygon[],
): SubdivideFacesRecord {
  return {
    version: HISTORY_RECORD_VERSION,
    kind: 'subdivideFaces',
    faces: [...faces],
    before: [...before],
    after: [...after],
  }
}
