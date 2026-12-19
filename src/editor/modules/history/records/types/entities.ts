/**
 * The record types of the entity and spawn steps.
 */

import type { ArxInteractiveObject, ArxRotation, ArxVector3 } from 'arx-convert/types'

/**
 * An entity the level puts back into the DLF, at the place it was taken from.
 */
export type EntityInsertion = {
  /**
   * The index the entity takes in the DLF list.
   */
  readonly index: number
  /**
   * The entity itself, as it was before it was taken out.
   */
  readonly entity: ArxInteractiveObject
}

/**
 * The step that takes interactive objects out of the level.
 *
 * @remarks
 * An entity has an identifier, but two of them can share it, so its place in the DLF list is what tells them apart: the
 * record keeps the indices together with the **entities themselves**, because the undo has to put the same entity back at
 * the same place, and the list after the removal no longer has it. The two lists are aligned, and the indices are sorted.
 */
export type DeleteEntitiesRecord = {
  readonly version: number
  readonly kind: 'deleteEntities'
  /**
   * The indices of the entities in the DLF list, sorted.
   */
  readonly indices: readonly number[]
  /**
   * The entities the step takes out, in the order of {@link indices}.
   */
  readonly entities: readonly ArxInteractiveObject[]
}

/**
 * One entity of a step: the place before the edit and the place after it.
 *
 * @remarks
 * The entity editor writes the place of the entity on the draft as the author drops it, so the step that goes on the
 * stack holds the two **places**, not the movement: the same shape replays on the load, and the undo puts the place of
 * the file back.
 */
export type EntityPositionEdit = {
  /**
   * The entity, by its index in the DLF.
   */
  readonly index: number
  /**
   * The place before the step.
   */
  readonly before: ArxVector3
  /**
   * The place after it.
   */
  readonly after: ArxVector3
}

/**
 * The step that moves entities of the level.
 *
 * @remarks
 * The entity editor writes the place of an entity (today the drop to the floor, later a transform), and the step keeps
 * the two places: the undo puts the one of the press back. The place is the local space of the level, the one the DLF
 * keeps (see `playerSpawn`), and the three lists are aligned the way the ones of {@link SetLightRecord} are: a step of
 * several entities writes them together, the indices sorted.
 */
export type SetEntityPositionRecord = {
  readonly version: number
  readonly kind: 'setEntityPosition'
  /**
   * The entities, by their index in the DLF, sorted.
   */
  readonly indices: readonly number[]
  /**
   * The places before the step, in the order of {@link indices}.
   */
  readonly before: readonly ArxVector3[]
  /**
   * The places after it, in the same order.
   */
  readonly after: readonly ArxVector3[]
}

/**
 * A change of the place of an entity, as the command and the level speak it.
 */
export type EntityPositionChange = {
  /**
   * The entity, by its index in the DLF.
   */
  readonly index: number
  /**
   * The place it takes.
   */
  readonly position: ArxVector3
}

/**
 * The pose of an entity: where it stands, and the angles the game turns its model by.
 */
export type EntityTransformSnapshot = {
  /**
   * The place of the entity, in the game's coordinates.
   */
  readonly position: ArxVector3
  /**
   * The angles of the entity, in degrees.
   */
  readonly orientation: ArxRotation
}

/**
 * The step that moves and turns an entity.
 *
 * @remarks
 * The two halves are two poses: the gizmo writes the level on every frame of a drag, and the step holds the pose of the
 * press and the one of the release, so the undo puts the place and the angles back together (2026-11-30, the owner).
 */
export type SetEntityTransformRecord = {
  readonly version: number
  readonly kind: 'setEntityTransform'
  /**
   * The entities, by their index in the DLF, sorted.
   */
  readonly indices: readonly number[]
  /**
   * The poses before the step, in the order of {@link indices}.
   */
  readonly before: readonly EntityTransformSnapshot[]
  /**
   * The poses after it, in the same order.
   */
  readonly after: readonly EntityTransformSnapshot[]
}

/**
 * A change of the pose of an entity, as the command and the level speak it.
 */
export type EntityTransformChange = {
  /**
   * The entity, by its index in the DLF.
   */
  readonly index: number
  /**
   * The place it takes.
   */
  readonly position: ArxVector3
  /**
   * The angles it takes, in degrees.
   */
  readonly orientation: ArxRotation
}

/**
 * The spawn of a player, the way a step copies it.
 *
 * @remarks
 * It is the shape of the `PlayerSpawn` of the level module: the feet of the player and the yaw it faces, so a step read
 * back from the storage does not have to know the module.
 */
export type SpawnSnapshot = {
  /**
   * Where the feet of the player stand, in the game's coordinates.
   */
  readonly position: ArxVector3
  /**
   * The way the player faces, in degrees, around the Y axis of the game.
   */
  readonly yaw: number
}

/**
 * The step that moves the spawn of the player.
 *
 * @remarks
 * The spawn is the `player` of the DLF header, so the step keeps the whole pose: the undo puts the place and the yaw
 * back together, the way the keep of a light does.
 */
export type SetSpawnRecord = {
  readonly version: number
  readonly kind: 'setSpawn'
  /**
   * The spawn before the step.
   */
  readonly before: SpawnSnapshot
  /**
   * The spawn after it.
   */
  readonly after: SpawnSnapshot
}

/**
 * The step that moves and turns entities and the spawn of the player together.
 *
 * @remarks
 * The spawn is a pick of the same gizmo as the entities when the author added it with Shift, so the step holds both
 * halves: the entities with their two poses, and the spawn with its two snapshots. One undo or redo moves the whole
 * group, the way one drag did (2026-12-16, the owner).
 */
export type SetEntityAndSpawnTransformRecord = {
  readonly version: number
  readonly kind: 'setEntityAndSpawnTransform'
  /**
   * The entities, by their index in the DLF, sorted.
   */
  readonly indices: readonly number[]
  /**
   * The poses of the entities before the step, in the order of {@link indices}.
   */
  readonly before: readonly EntityTransformSnapshot[]
  /**
   * The poses of the entities after it, in the same order.
   */
  readonly after: readonly EntityTransformSnapshot[]
  /**
   * The spawn before the step.
   */
  readonly spawnBefore: SpawnSnapshot
  /**
   * The spawn after it.
   */
  readonly spawnAfter: SpawnSnapshot
}
