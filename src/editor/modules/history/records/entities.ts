import type { ArxInteractiveObject, ArxRotation, ArxVector3 } from 'arx-convert/types'
import {
  HISTORY_RECORD_VERSION,
  type DeleteEntitiesRecord,
  type EntityPositionEdit,
  type EntityTransformSnapshot,
  type SetEntityPositionRecord,
  type SetEntityTransformRecord,
} from './types.ts'

/**
 * Copies a place of a step, so the record does not share the vector of the level.
 *
 * @param position The place to copy.
 *
 * @returns The place, with numbers of its own.
 */
function copyPositionOf(position: ArxVector3): ArxVector3 {
  return { x: position.x, y: position.y, z: position.z }
}

/**
 * Builds the record of an entity move, the way a step writes it down.
 *
 * @remarks
 * The entities are sorted by their index and an entity that comes twice is one, so the same selection gives the same
 * record whatever order the store held it in (the rule of the light records). The two places are copied: the map keeps
 * the live vector of the entity, and a later edit of it must not reach back into the step.
 *
 * @param edits The entities the step moves, with their two places.
 *
 * @returns The record of the step.
 */
export function createSetEntityPositionRecord(edits: Iterable<EntityPositionEdit>): SetEntityPositionRecord {
  const byIndex = new Map<number, EntityPositionEdit>()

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
    kind: 'setEntityPosition',
    indices: sorted.map((edit) => {
      return edit.index
    }),
    before: sorted.map((edit) => {
      return copyPositionOf(edit.before)
    }),
    after: sorted.map((edit) => {
      return copyPositionOf(edit.after)
    }),
  }
}

/**
 * Copies the angles of a step, so the record does not share the object of the level.
 *
 * @param orientation The angles to copy.
 *
 * @returns The angles, with numbers of their own.
 */
function copyOrientationOf(orientation: ArxRotation): ArxRotation {
  return { a: orientation.a, b: orientation.b, g: orientation.g }
}

/**
 * Copies a pose of a step.
 *
 * @param transform The pose to copy.
 *
 * @returns The pose, with vectors and angles of its own.
 */
function copyTransformOf(transform: EntityTransformSnapshot): EntityTransformSnapshot {
  return { position: copyPositionOf(transform.position), orientation: copyOrientationOf(transform.orientation) }
}

/**
 * Builds the record of a move and a turn of entities, the way a step writes it down.
 *
 * @remarks
 * The entities are sorted by their index and an entity that comes twice is one, so the same selection gives the same
 * record whatever order the store held it in. The two poses are copied: the map keeps the live vectors, and a later
 * edit of them must not reach back into the step (2026-11-30, the owner).
 *
 * @param edits The entities the step writes, with their two poses.
 *
 * @returns The record of the step.
 */
export function createSetEntityTransformRecord(
  edits: Iterable<{
    readonly index: number
    readonly before: EntityTransformSnapshot
    readonly after: EntityTransformSnapshot
  }>,
): SetEntityTransformRecord {
  const byIndex = new Map<
    number,
    { readonly index: number; readonly before: EntityTransformSnapshot; readonly after: EntityTransformSnapshot }
  >()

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
    kind: 'setEntityTransform',
    indices: sorted.map((edit) => {
      return edit.index
    }),
    before: sorted.map((edit) => {
      return copyTransformOf(edit.before)
    }),
    after: sorted.map((edit) => {
      return copyTransformOf(edit.after)
    }),
  }
}

/**
 * Builds the record of a delete of entities, the way a step writes it down.
 *
 * @remarks
 * The entities are sorted by their index and an entity that comes twice is one, so the same selection gives the same
 * record whatever order the store held it in. The entities are copied with their vectors: the map keeps the live ones
 * until the step takes them out, and a later edit of an entity must not reach back into the step that restores it.
 *
 * @param removals The entities the step takes out, with their index.
 *
 * @returns The record of the step.
 */
export function createDeleteEntitiesRecord(
  removals: Iterable<{ readonly index: number; readonly entity: ArxInteractiveObject }>,
): DeleteEntitiesRecord {
  const byIndex = new Map<number, { readonly index: number; readonly entity: ArxInteractiveObject }>()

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
    kind: 'deleteEntities',
    indices: sorted.map((removal) => {
      return removal.index
    }),
    entities: sorted.map((removal) => {
      return {
        ...removal.entity,
        position: copyPositionOf(removal.entity.position),
        orientation: copyOrientationOf(removal.entity.orientation),
      }
    }),
  }
}
