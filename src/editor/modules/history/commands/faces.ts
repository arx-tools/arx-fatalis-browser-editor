/**
 * The commands of the face records: texture, flags, blend, merge, uv and transform.
 */

import type { ArxPolygon } from 'arx-convert/types'
import { isQuad } from 'arx-convert/utils'
import type { FaceTexture } from '../../../../generator/ArxMap.ts'
import type { PolygonInsertion } from '../../../../generator/arxMap/removal.ts'
import type { HistoryCommand } from '../history.ts'
import { labelOf } from '../records/label.ts'
import type {
  DeleteFacesRecord,
  MergeTrianglesRecord,
  MutableLevel,
  RotateFacesRecord,
  ScaleFacesRecord,
  SetBlendRecord,
  SetFlagsRecord,
  SetTextureRecord,
  SetUvRecord,
  TranslateFacesRecord,
} from '../records/types.ts'

/**
 * Builds the command of a paint.
 *
 * @remarks
 * The two halves are the two states of the faces: the step puts the container of `to` on every face (adding the
 * container first, when the step added it), and the undo puts the container each face had before it back, and takes
 * the added container out of the level. The face indices are the ones of the level the record was made on, so a replay
 * in order finds the same faces.
 *
 * @param record The record of the step.
 * @param level The level the step changes.
 *
 * @returns The command, or undefined when a face of the record is not in the level.
 */
export function textureCommandOf(record: SetTextureRecord, level: MutableLevel): HistoryCommand | undefined {
  const painted: FaceTexture[] = []
  const before: FaceTexture[] = []

  for (const [position, index] of record.faces.entries()) {
    if (level.polygons[index] === undefined) {
      return undefined
    }

    painted.push({ index, textureContainerId: record.to.id })
    before.push({ index, textureContainerId: record.from[position] ?? 0 })
  }

  return {
    label: labelOf(record),
    record,
    apply: (): void => {
      if (record.added) {
        level.addTextureContainer(record.to.id, record.to.name)
      }

      level.setFaceTextures(painted)
    },
    revert: (): void => {
      level.setFaceTextures(before)

      if (record.added) {
        level.removeTextureContainer(record.to.id)
      }
    },
  }
}

/**
 * Builds the command of a flag change.
 *
 * @param record The record of the step.
 * @param level The level the step changes.
 *
 * @returns The command, or undefined when a face of the record is not in the level.
 */
export function faceFlagsCommandOf(record: SetFlagsRecord, level: MutableLevel): HistoryCommand | undefined {
  if (record.before.length !== record.faces.length || record.after.length !== record.faces.length) {
    return undefined
  }

  for (const index of record.faces) {
    if (level.polygons[index] === undefined) {
      return undefined
    }
  }

  return {
    label: labelOf(record),
    record,
    apply: (): void => {
      for (const [position, index] of record.faces.entries()) {
        const polygon = level.polygons[index]

        if (polygon !== undefined) {
          polygon.flags = record.after[position] ?? polygon.flags
        }
      }
    },
    revert: (): void => {
      for (const [position, index] of record.faces.entries()) {
        const polygon = level.polygons[index]

        if (polygon !== undefined) {
          polygon.flags = record.before[position] ?? polygon.flags
        }
      }
    },
  }
}

/**
 * Builds the command of a blend change.
 *
 * @param record The record of the step.
 * @param level The level the step changes.
 *
 * @returns The command, or undefined when a face of the record is not in the level.
 */
export function faceBlendCommandOf(record: SetBlendRecord, level: MutableLevel): HistoryCommand | undefined {
  if (
    record.beforeFlags.length !== record.faces.length ||
    record.beforeTransval.length !== record.faces.length ||
    record.afterFlags.length !== record.faces.length ||
    record.afterTransval.length !== record.faces.length
  ) {
    return undefined
  }

  for (const index of record.faces) {
    if (level.polygons[index] === undefined) {
      return undefined
    }
  }

  return {
    label: labelOf(record),
    record,
    apply: (): void => {
      for (const [position, index] of record.faces.entries()) {
        const polygon = level.polygons[index]

        if (polygon !== undefined) {
          polygon.flags = record.afterFlags[position] ?? polygon.flags
          polygon.transval = record.afterTransval[position] ?? polygon.transval
        }
      }
    },
    revert: (): void => {
      for (const [position, index] of record.faces.entries()) {
        const polygon = level.polygons[index]

        if (polygon !== undefined) {
          polygon.flags = record.beforeFlags[position] ?? polygon.flags
          polygon.transval = record.beforeTransval[position] ?? polygon.transval
        }
      }
    },
  }
}

/**
 * Builds the command of a merge of two triangles.
 *
 * @param record The record of the step.
 * @param level The level the step changes.
 *
 * @returns The command, or undefined when a face of the record is not a triangle of the level.
 */
export function mergeTrianglesCommandOf(record: MergeTrianglesRecord, level: MutableLevel): HistoryCommand | undefined {
  if (record.faces.length !== 2) {
    return undefined
  }

  const [firstIndex, secondIndex] = record.faces

  if (firstIndex === undefined || secondIndex === undefined) {
    return undefined
  }

  const first = level.polygons[firstIndex]
  const second = level.polygons[secondIndex]

  if (first === undefined || second === undefined || isQuad(first) || isQuad(second)) {
    return undefined
  }

  let inserted: ArxPolygon | undefined

  return {
    label: labelOf(record),
    record,
    apply: (): void => {
      level.polygons.remove([first, second])

      const quad = structuredClone(record.polygon)

      level.polygons.insert([{ index: firstIndex, polygon: quad }])
      inserted = quad
    },
    revert: (): void => {
      if (inserted === undefined) {
        return
      }

      level.polygons.remove([inserted])
      level.polygons.insert([
        { index: firstIndex, polygon: first },
        { index: secondIndex, polygon: second },
      ])
      inserted = undefined
    },
  }
}

/**
 * Builds the command of a uv edit.
 *
 * @remarks
 * The two halves are the two states of the corners: the step writes `to` and the undo writes `from`. The drag writes the
 * model before the step goes on the stack, so the apply of a step that just happened writes the same values again (a
 * redo after an undo writes the ones of the record).
 *
 * @param record The record of the step.
 * @param level The level the step changes.
 *
 * @returns The command, or undefined when the face is not in the level.
 */
export function uvCommandOf(record: SetUvRecord, level: MutableLevel): HistoryCommand | undefined {
  for (const face of record.faces) {
    if (level.polygons[face] === undefined) {
      return undefined
    }
  }

  return {
    label: labelOf(record),
    record,
    apply: (): void => {
      for (const face of record.faces) {
        level.setFaceUvs(face, record.to)
      }
    },
    revert: (): void => {
      for (const face of record.faces) {
        level.setFaceUvs(face, record.from)
      }
    },
  }
}

/**
 * Builds the command of a move.
 *
 * @remarks
 * The two halves are the two states of the corners: the step adds the delta, the undo takes it back. The faces are
 * checked on the level, so a step of another level (or of a level that lost a face) gives no command instead of moving
 * the wrong indices.
 *
 * @param record The record of the step.
 * @param level The level the step changes.
 *
 * @returns The command, or undefined when a face of the record is not in the level.
 */
export function translateFacesCommandOf(record: TranslateFacesRecord, level: MutableLevel): HistoryCommand | undefined {
  for (const index of record.faces) {
    if (level.polygons[index] === undefined) {
      return undefined
    }
  }

  const delta = { x: record.delta.x, y: record.delta.y, z: record.delta.z }
  const opposite = { x: -delta.x, y: -delta.y, z: -delta.z }

  return {
    label: labelOf(record),
    record,
    apply: (): void => {
      level.polygons.translate(record.faces, delta)
    },
    revert: (): void => {
      level.polygons.translate(record.faces, opposite)
    },
  }
}

/**
 * Builds the command of a turn.
 *
 * @remarks
 * A turn is its own undo: the same axis with the opposite angle takes the faces back, so the record needs no second
 * state. The pivot and the axis are copied, because the level may turn the very vectors the record carries.
 *
 * @param record The record of the step.
 * @param level The level the step changes.
 *
 * @returns The command, or undefined when a face of the record is not in the level.
 */
export function rotateFacesCommandOf(record: RotateFacesRecord, level: MutableLevel): HistoryCommand | undefined {
  for (const index of record.faces) {
    if (level.polygons[index] === undefined) {
      return undefined
    }
  }

  const pivot = { x: record.pivot.x, y: record.pivot.y, z: record.pivot.z }
  const axis = { x: record.axis.x, y: record.axis.y, z: record.axis.z }

  return {
    label: labelOf(record),
    record,
    apply: (): void => {
      level.polygons.rotate(record.faces, { angle: record.angle, axis, pivot })
    },
    revert: (): void => {
      level.polygons.rotate(record.faces, { angle: -record.angle, axis, pivot })
    },
  }
}

/**
 * Builds the command of a scale.
 *
 * @remarks
 * A scale is its own undo: the inverse of the factors takes the faces back, so the record needs no second state. The
 * factors are never zero (`MIN_SCALE_FACTOR` of `ArxMap`), which is what makes the inverse a number. The pivot and the
 * factors are copied, because the level may write the very vectors the record carries.
 *
 * @param record The record of the step.
 * @param level The level the step changes.
 *
 * @returns The command, or undefined when a face of the record is not in the level.
 */
export function scaleFacesCommandOf(record: ScaleFacesRecord, level: MutableLevel): HistoryCommand | undefined {
  for (const index of record.faces) {
    if (level.polygons[index] === undefined) {
      return undefined
    }
  }

  const pivot = { x: record.pivot.x, y: record.pivot.y, z: record.pivot.z }
  const scale = { x: record.scale.x, y: record.scale.y, z: record.scale.z }
  const inverse = { x: 1 / scale.x, y: 1 / scale.y, z: 1 / scale.z }

  return {
    label: labelOf(record),
    record,
    apply: (): void => {
      level.polygons.scale(record.faces, pivot, scale)
    },
    revert: (): void => {
      level.polygons.scale(record.faces, pivot, inverse)
    },
  }
}

/**
 * Builds the command of a face delete.
 *
 * @param record The record of the step.
 * @param level The level the step changes.
 *
 * @returns The command, or undefined when a face of the record is not in the level.
 */
export function deleteFacesCommandOf(record: DeleteFacesRecord, level: MutableLevel): HistoryCommand | undefined {
  const insertions: PolygonInsertion[] = []

  for (const index of record.faces) {
    const polygon = level.polygons[index]

    if (polygon === undefined) {
      return undefined
    }

    insertions.push({ index, polygon })
  }

  return {
    label: labelOf(record),
    record,
    apply: (): void => {
      level.polygons.remove(
        insertions.map((insertion) => {
          return insertion.polygon
        }),
      )
    },
    revert: (): void => {
      level.polygons.insert(insertions)
    },
  }
}
