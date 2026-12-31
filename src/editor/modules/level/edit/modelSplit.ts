import type { ArxPolygon } from 'arx-convert/types'
import type { ArxMap } from '../../../../generator/ArxMap.ts'
import { createSubdivideFacesRecord } from '../../history/records/subdivision.ts'
import type { HistoryRecord, SubdivideFacesRecord } from '../../history/records/types.ts'

/**
 * Reads the face indices a record names.
 *
 * @remarks
 * Most face records carry their faces in the `faces` field. A composite (a gesture, or the split and the edit in one
 * step) is read part by part. The other records name lights, entities or new polygons: they have no face of the baked
 * level to split.
 *
 * @param record The record to read.
 *
 * @returns The face indices, in the order they appear.
 */
export function faceIndicesOfRecordOf(record: HistoryRecord): readonly number[] {
  if (record.kind === 'composite') {
    return record.records.flatMap((part) => {
      return faceIndicesOfRecordOf(part)
    })
  }

  const { faces } = record as { readonly faces?: unknown }

  if (!Array.isArray(faces)) {
    return []
  }

  return faces.filter((face): face is number => {
    return typeof face === 'number'
  })
}

/**
 * Reads the face indices a record takes out of the level.
 *
 * @remarks
 * A tile that the edit deletes has to stay out of the model face that takes its place, otherwise the preview would draw
 * the wireframe of a face the level no longer has.
 *
 * @param record The record to read.
 *
 * @returns The face indices the record removes.
 */
function removedFaceIndicesOfRecordOf(record: HistoryRecord): readonly number[] {
  if (record.kind === 'composite') {
    return record.records.flatMap((part) => {
      return removedFaceIndicesOfRecordOf(part)
    })
  }

  if (['deleteFaces', 'csgFaces', 'mergeTriangles'].includes(record.kind)) {
    return (record as { readonly faces: readonly number[] }).faces
  }

  return []
}

/**
 * Reads the polygons a record adds to the level.
 *
 * @remarks
 * A merge or a CSG operation takes faces out and appends the result: the split of a touched model face has to keep
 * the result in the preview with the tiles, otherwise the model would lose the geometry the edit made.
 *
 * @param record The record to read.
 *
 * @returns The added polygons, in the order the step appends them.
 */
function addedPolygonsOfRecordOf(record: HistoryRecord): readonly ArxPolygon[] {
  if (record.kind === 'composite') {
    return record.records.flatMap((part) => {
      return addedPolygonsOfRecordOf(part)
    })
  }

  if (record.kind === 'mergeTriangles') {
    return [record.polygon]
  }

  if (record.kind === 'csgFaces') {
    return record.polygons
  }

  return []
}

/**
 * Builds the permanent split record an edit needs.
 *
 * @remarks
 * A split is only needed when an edited baked polygon still belongs to a model face. The first edit of a tile of such
 * a face replaces the large face with its baked tiles in the model list. Later edits find the tile as its own model
 * face and leave the step alone. Nothing is returned when the level has no source model or the edit touches no face.
 *
 * @param map The level the edit runs on.
 * @param record The record of the edit.
 *
 * @returns The split record, or `undefined` when the edit needs no permanent split.
 */
export function subdivideFacesRecordOfCommandOf(map: ArxMap, record: HistoryRecord): SubdivideFacesRecord | undefined {
  if (
    typeof map.modelFaceOf !== 'function' ||
    typeof map.bakedPolygonsOfModelFaceOf !== 'function' ||
    !Array.isArray(map.modelPolygons)
  ) {
    return undefined
  }

  const touched = new Set<ArxPolygon>()
  const removedTiles = new Set<ArxPolygon>()

  for (const index of removedFaceIndicesOfRecordOf(record)) {
    const tile = map.polygons[index]

    if (tile !== undefined) {
      removedTiles.add(tile)
    }
  }

  for (const index of faceIndicesOfRecordOf(record)) {
    const tile = map.polygons[index]

    if (tile === undefined) {
      continue
    }

    const model = map.modelFaceOf(tile)

    if (model !== undefined && model !== tile) {
      touched.add(model)
    }
  }

  if (touched.size === 0) {
    return undefined
  }

  const before = map.modelPolygons
  const after: ArxPolygon[] = []
  const faces: number[] = []

  for (const [index, model] of before.entries()) {
    if (!touched.has(model)) {
      after.push(model)
      continue
    }

    const tiles = map.bakedPolygonsOfModelFaceOf(model).filter((tile) => {
      return !removedTiles.has(tile)
    })

    if (tiles.length === 0) {
      after.push(model)
      continue
    }

    faces.push(index)
    after.push(...tiles)
  }

  if (faces.length === 0) {
    return undefined
  }

  after.push(...addedPolygonsOfRecordOf(record))

  return createSubdivideFacesRecord(faces, before, after)
}
