/**
 * The commands of the entity and spawn records.
 */

import type { ArxInteractiveObject } from 'arx-convert/types'
import { setPlayerSpawn } from '../../level/entities/playerSpawn.ts'
import type { HistoryCommand } from '../history.ts'
import { labelOf } from '../records/label.ts'
import type {
  DeleteEntitiesRecord,
  EntityInsertion,
  HistoryRecord,
  MutableLevel,
  SetEntityAndSpawnTransformRecord,
  SetEntityPositionRecord,
  SetEntityTransformRecord,
  SetSpawnRecord,
} from '../records/types.ts'

/**
 * Builds the command of a delete of entities.
 *
 * @remarks
 * The two halves are the two lists of the record: the step takes the entities out, and the undo puts them back at the
 * indices they had, so the entities after them are the ones of the level again. The lists are aligned (the index and the
 * entity at the same place), and a record whose lists do not line up, or an entity the level no longer has, gives no
 * command instead of taking out the wrong index.
 *
 * @param record The record of the step.
 * @param level The level the step changes.
 *
 * @returns The command, or undefined when an entity of the record is not in the level.
 */
export function deleteEntitiesCommandOf(record: DeleteEntitiesRecord, level: MutableLevel): HistoryCommand | undefined {
  if (record.entities.length !== record.indices.length) {
    return undefined
  }

  const captured: ArxInteractiveObject[] = []

  for (const index of record.indices) {
    const entity = level.entities[index]

    if (entity === undefined) {
      return undefined
    }

    captured.push(entity)
  }

  return {
    label: labelOf(record),
    record,
    apply: (): void => {
      level.removeEntities(record.indices)
    },
    revert: (): void => {
      const insertions: EntityInsertion[] = []

      for (const [at, index] of record.indices.entries()) {
        // the entity of the level goes back, not a copy: a group holds the object (TODO 379)
        const entity = captured[at]

        if (entity !== undefined) {
          insertions.push({ index, entity })
        }
      }

      level.insertEntities(insertions)
    },
  }
}

/**
 * Builds the command of a move of an entity.
 *
 * @remarks
 * The two halves are the two places of the record: the step writes the place after the drop, the undo the one of the
 * press. The lists are aligned (the index, the place before it and the place after it), and a record whose lists do not
 * line up, or an entity the level no longer has, gives no command instead of writing the wrong index.
 *
 * @param record The record of the step.
 * @param level The level the step changes.
 *
 * @returns The command, or undefined when an entity of the record is not in the level.
 */
export function entityPositionCommandOf(
  record: SetEntityPositionRecord,
  level: MutableLevel,
): HistoryCommand | undefined {
  if (record.before.length !== record.indices.length || record.after.length !== record.indices.length) {
    return undefined
  }

  for (const index of record.indices) {
    if (level.entities[index] === undefined) {
      return undefined
    }
  }

  return {
    label: labelOf(record),
    record,
    apply: (): void => {
      level.setEntityPositions(
        record.after.map((position, at) => {
          return { index: record.indices[at], position }
        }),
      )
    },
    revert: (): void => {
      level.setEntityPositions(
        record.before.map((position, at) => {
          return { index: record.indices[at], position }
        }),
      )
    },
  }
}

/**
 * Tells whether a record is a move and a turn of entities, with or without the spawn.
 *
 * @param record The record of the step.
 *
 * @returns True for the two kinds that move the entities, and the spawn beside them for the one of the group.
 */
export function isEntityTransformRecord(
  record: HistoryRecord,
): record is SetEntityTransformRecord | SetEntityAndSpawnTransformRecord {
  return record.kind === 'setEntityTransform' || record.kind === 'setEntityAndSpawnTransform'
}

/**
 * Builds the command of a move and a turn of an entity, or of entities and the spawn together.
 *
 * @remarks
 * The two halves are the two poses of the record: the step writes the place and the angles after the drag, the undo the
 * ones of the press. The lists are aligned (the index and the two poses), and a record whose lists do not line up, or an
 * entity the level no longer has, gives no command instead of writing the wrong index. The record of a group with the
 * spawn holds its two snapshots as well, and the command writes and puts them back with the entities.
 *
 * @param record The record of the step.
 * @param level The level the step changes.
 *
 * @returns The command, or undefined when an entity of the record is not in the level.
 */
export function entityTransformCommandOf(
  record: SetEntityTransformRecord | SetEntityAndSpawnTransformRecord,
  level: MutableLevel,
): HistoryCommand | undefined {
  if (record.before.length !== record.indices.length || record.after.length !== record.indices.length) {
    return undefined
  }

  for (const index of record.indices) {
    if (level.entities[index] === undefined) {
      return undefined
    }
  }

  let spawn: SetEntityAndSpawnTransformRecord | undefined

  if (record.kind === 'setEntityAndSpawnTransform') {
    spawn = record
  }

  return {
    label: labelOf(record),
    record,
    apply: (): void => {
      level.setEntityTransforms(
        record.after.map((transform, at) => {
          return { index: record.indices[at], position: transform.position, orientation: transform.orientation }
        }),
      )

      if (spawn !== undefined) {
        setPlayerSpawn(level, spawn.spawnAfter)
      }
    },
    revert: (): void => {
      level.setEntityTransforms(
        record.before.map((transform, at) => {
          return { index: record.indices[at], position: transform.position, orientation: transform.orientation }
        }),
      )

      if (spawn !== undefined) {
        setPlayerSpawn(level, spawn.spawnBefore)
      }
    },
  }
}

/**
 * Builds the command of a move of the spawn.
 *
 * @remarks
 * The spawn is the `player` of the DLF header, so the two halves of the step are the whole pose: the apply writes the
 * spawn of the record and the undo the one of the press. The gizmo writes the level while it drags, so the apply of a
 * step that just happened writes the same place again.
 *
 * @param record The record of the step.
 * @param level The level the step changes.
 *
 * @returns The command of the step.
 */
export function spawnCommandOf(record: SetSpawnRecord, level: MutableLevel): HistoryCommand {
  return {
    label: labelOf(record),
    record,
    apply: (): void => {
      setPlayerSpawn(level, record.after)
    },
    revert: (): void => {
      setPlayerSpawn(level, record.before)
    },
  }
}
