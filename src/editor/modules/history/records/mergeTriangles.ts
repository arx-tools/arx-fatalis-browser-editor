import type { ArxPolygon } from 'arx-convert/types'
import { HISTORY_RECORD_VERSION, type MergeTrianglesRecord } from './types.ts'

/**
 * Builds the record of a merge of two triangles, the way a step writes it down.
 *
 * @param faces The two triangles, by their index in the level.
 * @param polygon The quad that takes their place.
 *
 * @returns The record of the step.
 */
export function createMergeTrianglesRecord(faces: Iterable<number>, polygon: ArxPolygon): MergeTrianglesRecord {
  const unique = [...new Set(faces)].toSorted((one, other) => {
    return one - other
  })

  return {
    version: HISTORY_RECORD_VERSION,
    kind: 'mergeTriangles',
    faces: unique,
    polygon: structuredClone(polygon),
  }
}
