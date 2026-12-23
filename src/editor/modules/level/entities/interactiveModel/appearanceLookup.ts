import type { ArxInteractiveObject, ArxVector3 } from 'arx-convert/types'
import { entityNameOf } from '../../../../../generator/arxMap/entityNames.ts'
import {
  asciiLowerCaseOf,
  typeFlagsOfFacts,
  type AppearanceEntityFacts,
  type AppearanceWorld,
} from './appearanceWorld.ts'

/**
 * The fields of an interactive object the appearance needs.
 */
export type AppearanceEntity = Pick<ArxInteractiveObject, 'identifier' | 'name'> &
  Partial<Pick<ArxInteractiveObject, 'position' | 'orientation'>>

/**
 * What a script can read about one entity of the level.
 */
export type ResolvedEntity = {
  /**
   * The lower case names of the groups the entity belongs to.
   */
  readonly groups: ReadonlySet<string>
  /**
   * The object type flags of the entity.
   */
  readonly typeFlags: number
  /**
   * The position of the entity.
   */
  readonly position: ArxVector3 | undefined
  /**
   * The yaw of the entity, in degrees.
   */
  readonly yaw: number | undefined
}

/**
 * What the lookup helpers need from the script state.
 */
export type AppearanceLookupState = {
  /**
   * The entity whose scripts run.
   */
  readonly entity: AppearanceEntity
  /**
   * The world of the level, when the caller gave one.
   */
  readonly world: AppearanceWorld | undefined
  /**
   * The groups the entity has.
   */
  readonly groups: ReadonlySet<string>
  /**
   * The object type flags of the entity.
   */
  readonly typeFlags: number
}

/**
 * Reads the id of an entity in the game, in lower case.
 *
 * @param entity The entity of the script.
 *
 * @returns The id, like `light_door_0113`.
 */
export function entityIdOf(entity: AppearanceEntity): string {
  return asciiLowerCaseOf(entityNameOf(entity))
}

/**
 * Reads the sender of the events as `^SENDER` sees it.
 *
 * @param sender The sender the caller gave, or `null`/`undefined` for no sender.
 *
 * @returns `none`, `player` or the lower case id of the sender.
 */
export function senderTextOf(sender: string | null | undefined): string {
  if (typeof sender !== 'string' || sender === '') {
    return 'none'
  }

  return asciiLowerCaseOf(sender)
}

/**
 * Reads the target of an entity as `^TARGET` sees it.
 *
 * @param target The target word of a script or the target the caller gave.
 * @param currentId The id of the current entity.
 *
 * @returns `none`, `player` or the lower case id of the target.
 */
export function normalizedTargetOf(target: string | undefined, currentId: string): string {
  if (target === undefined || target === '') {
    return 'none'
  }

  const lower = asciiLowerCaseOf(target)

  if (['none', 'path'].includes(lower)) {
    return 'none'
  }

  if (['self', 'me', currentId].includes(lower)) {
    return currentId
  }

  return lower
}

/**
 * Reads the facts of the current entity the caller gave.
 *
 * @param state The state of the script.
 *
 * @returns The facts of the current entity, or `undefined` when the caller gave none.
 */
function ownFactsOf(state: AppearanceLookupState): AppearanceEntityFacts | undefined {
  return state.world?.self ?? state.world?.entityOf?.(entityIdOf(state.entity))
}

/**
 * Reads the position of the current entity.
 *
 * @param state The state of the script.
 *
 * @returns The position, from the world when it has one, otherwise from the DLF object.
 */
function currentPositionOf(state: AppearanceLookupState): ArxVector3 | undefined {
  return ownFactsOf(state)?.position ?? state.entity.position
}

/**
 * Reads the yaw of the current entity.
 *
 * @param state The state of the script.
 *
 * @returns The yaw in degrees, from the world when it has one, otherwise from the DLF object.
 */
function currentYawOf(state: AppearanceLookupState): number | undefined {
  return ownFactsOf(state)?.yaw ?? state.entity.orientation?.b
}

/**
 * Builds the record of an entity from its facts.
 *
 * @param facts The position, yaw, groups, types and target of the entity.
 *
 * @returns The entity record the operators read.
 */
function entityRecordOfFacts(facts: AppearanceEntityFacts): ResolvedEntity {
  const groups = new Set<string>()

  for (const group of facts.groups ?? []) {
    groups.add(asciiLowerCaseOf(group))
  }

  return {
    groups,
    typeFlags: typeFlagsOfFacts(facts),
    position: facts.position,
    yaw: facts.yaw,
  }
}

/**
 * Builds the record of the current entity from its state.
 *
 * @param state The state of the script.
 *
 * @returns The current entity record.
 */
function currentRecordOf(state: AppearanceLookupState): ResolvedEntity {
  return {
    groups: state.groups,
    typeFlags: state.typeFlags,
    position: currentPositionOf(state),
    yaw: currentYawOf(state),
  }
}

/**
 * Resolves an entity id the way `EntityManager::getById` does for the operators.
 *
 * @param state The state of the script.
 * @param id The id, the `self`/`me` word or `player`.
 *
 * @returns The entity record, or `undefined` when it does not exist.
 */
export function resolveEntityOf(state: AppearanceLookupState, id: string): ResolvedEntity | undefined {
  const key = asciiLowerCaseOf(id)

  if (['', 'none'].includes(key)) {
    return undefined
  }

  if (['self', 'me', entityIdOf(state.entity)].includes(key)) {
    return currentRecordOf(state)
  }

  if (key === 'player') {
    const player = state.world?.entityOf?.('player')

    if (player === undefined) {
      return undefined
    }

    return entityRecordOfFacts(player)
  }

  const facts = state.world?.entityOf?.(key)

  if (facts === undefined) {
    return undefined
  }

  return entityRecordOfFacts(facts)
}

/**
 * Normalizes an angle to the 0 to 360 range, the way `MAKEANGLE` does.
 *
 * @param degrees The raw angle to normalize.
 *
 * @returns The angle in [0, 360).
 */
function makeAngleOf(degrees: number): number {
  const angle = degrees % 360

  if (angle >= 0) {
    return angle
  }

  return angle + 360
}

/**
 * Tells whether the current entity sees a target, the way `IFVISIBLE` does.
 *
 * @remarks
 * This mirrors `IfVisibleCommand::hasVisibility`: the target has to be within 20000 units in 3D, and its angle on the
 * XZ plane has to be inside the ±90 degrees cone of the yaw of the current entity. The target is looked up without the
 * `self` context, so `SELF` and `ME` are not valid targets. The engine does not wrap the two limits of the cone; the
 * comparison is kept as it is.
 *
 * @param state The state of the script.
 * @param targetId The target word of the command.
 *
 * @returns True when the target is a visible entity.
 */
export function isVisibleEntityOf(state: AppearanceLookupState, targetId: string): boolean {
  const key = asciiLowerCaseOf(targetId)

  if (['', 'none', 'self', 'me'].includes(key)) {
    return false
  }

  const current = currentRecordOf(state)
  const target = resolveEntityOf(state, targetId)

  if (current.position === undefined || current.yaw === undefined || target?.position === undefined) {
    return false
  }

  const dx = target.position.x - current.position.x
  const dy = target.position.y - current.position.y
  const dz = target.position.z - current.position.z

  const dxSquared = dx * dx
  const dySquared = dy * dy
  const dzSquared = dz * dz
  const distanceSquared = dxSquared + dySquared + dzSquared

  if (distanceSquared > 20_000 * 20_000) {
    return false
  }

  const ownAngle = makeAngleOf(current.yaw)
  const angleOffset = Math.PI * 1.5
  const fullTurn = Math.PI * 2
  let targetRadians = angleOffset + Math.atan2(dz, dx)

  if (targetRadians < 0) {
    targetRadians = targetRadians + fullTurn
  }

  const targetAngle = makeAngleOf((targetRadians * 180) / Math.PI)

  return targetAngle < ownAngle + 90 && targetAngle > ownAngle - 90
}

/**
 * Tells whether an entity exists for `IFEXISTINTERNAL`.
 *
 * @remarks
 * `self`, `me` and `player` are handles of their own in the engine, so they count as existing even without a world.
 * `none` and an empty word do not. Another id is present when the world can look it up, or when it is the current
 * entity itself.
 *
 * @param state The state of the script.
 * @param targetId The target word of the command.
 *
 * @returns True when the target exists.
 */
export function existsEntityInternalOf(state: AppearanceLookupState, targetId: string): boolean {
  const key = asciiLowerCaseOf(targetId)

  if (key === '') {
    return false
  }

  if (['self', 'me', 'player'].includes(key)) {
    return true
  }

  if (key === 'none') {
    return false
  }

  if (key === entityIdOf(state.entity)) {
    return true
  }

  return state.world?.entityOf?.(key) !== undefined
}
