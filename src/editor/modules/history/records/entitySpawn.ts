import type { PlayerSpawn } from '../../level/entities/playerSpawn.ts'
import { createSetEntityTransformRecord } from './entities.ts'
import { spawnSnapshotOf } from './spawn.ts'
import { HISTORY_RECORD_VERSION, type EntityTransformSnapshot, type SetEntityAndSpawnTransformRecord } from './types.ts'

/**
 * One entity of a move and a turn of the group, with its two poses.
 */
type EntityTransformEdit = {
  /**
   * The entity, by its index in the DLF.
   */
  readonly index: number
  /**
   * The pose before the step.
   */
  readonly before: EntityTransformSnapshot
  /**
   * The pose after the step.
   */
  readonly after: EntityTransformSnapshot
}

/**
 * Builds the record of a move and a turn of entities and the spawn, the way a step writes it down.
 *
 * @remarks
 * The entities are sorted and read once by {@link createSetEntityTransformRecord}; the two spawns are copied beside
 * them. The step is one of the history because the spawn is a pick of the same gizmo as the entities: the undo and the
 * redo move the whole group back and forth together (2026-12-16, the owner).
 *
 * @param edits The entities the step writes, with their two poses.
 * @param before The spawn before the step.
 * @param after The spawn after it.
 *
 * @returns The record of the step.
 */
export function createSetEntityAndSpawnTransformRecord(
  edits: Iterable<EntityTransformEdit>,
  before: PlayerSpawn,
  after: PlayerSpawn,
): SetEntityAndSpawnTransformRecord {
  const entities = createSetEntityTransformRecord(edits)

  return {
    version: HISTORY_RECORD_VERSION,
    kind: 'setEntityAndSpawnTransform',
    indices: entities.indices,
    before: entities.before,
    after: entities.after,
    spawnBefore: spawnSnapshotOf(before),
    spawnAfter: spawnSnapshotOf(after),
  }
}
