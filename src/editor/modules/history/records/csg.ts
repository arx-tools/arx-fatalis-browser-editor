import type { ArxColor, ArxPolygon } from 'arx-convert/types'
import type { CsgOperation } from '../../../../generator/csg/csg.ts'
import { HISTORY_RECORD_VERSION, type CsgFacesRecord } from './types.ts'

/**
 * Builds the record of a CSG step, the way a step writes it down.
 *
 * @remarks
 * The source faces are sorted and made unique, so the same two volumes give the same record whatever order the
 * selections held their faces in. The result polygons and their colors are copied: the record is the result of the
 * step, and a later edit of the level must not move it.
 *
 * @param operation The operation that made the result.
 * @param faces The faces of the two source volumes.
 * @param polygons The faces of the result.
 * @param colors The colors of the corners of the result, three or four per face.
 *
 * @returns The record of the step.
 */
export function createCsgFacesRecord(
  operation: CsgOperation,
  faces: Iterable<number>,
  polygons: readonly ArxPolygon[],
  colors: readonly ArxColor[],
): CsgFacesRecord {
  const unique = [...new Set(faces)].toSorted((one, other) => {
    return one - other
  })

  return {
    version: HISTORY_RECORD_VERSION,
    kind: 'csgFaces',
    operation,
    faces: unique,
    polygons: polygons.map((polygon) => {
      return structuredClone(polygon)
    }),
    colors: colors.map((color) => {
      return { ...color }
    }),
  }
}
