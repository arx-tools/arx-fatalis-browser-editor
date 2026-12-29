import type { ArxInteractiveObject, ArxVector3 } from 'arx-convert/types'
import { categoryOf } from '../../../../generator/arxMap/entityNames.ts'
import { commandOf } from '../../history/commands.ts'
import { createPasteFacesRecord } from '../../history/records/faces.ts'
import { selectionStore } from '../../selection/selectionStore.ts'
import { pasteEntitiesOf } from '../../selection/clipboardEntities.ts'
import { runStep } from '../edit/editing.ts'
import { levelStore } from '../edit/levelStore.ts'
import { levelZipData } from '../source/levelZip.ts'
import { playerSpawnOf } from './playerSpawn.ts'
import type { EntityScriptMainNode } from './entityScriptTree.ts'

/**
 * The place and the facing of a new entity, relative to the scene position of the level.
 */
export type EntityPlacement = {
  readonly position: ArxVector3
  readonly yaw: number
}

/**
 * Adds a new entity of a main script at a place.
 *
 * @remarks
 * The new entity is appended to the DLF, the way a paste appends one, and gets a new identifier from the paste rule: the
 * identifier avoids the entities of the same model and the instance scripts of the data directory, so it is a fresh
 * instance of the main. The step is one history record, so the undo takes the entity back.
 *
 * @param main The main script of the folder.
 * @param placement The place and the facing of the new entity, relative to the scene position of the level.
 * @param fetchImpl The fetch to read the data directory with; the tests pass a fake one.
 *
 * @returns True when the entity was added.
 */
export async function addEntityAtOf(
  main: EntityScriptMainNode,
  placement: EntityPlacement,
  fetchImpl?: typeof fetch,
): Promise<boolean> {
  const map = levelStore.map.value

  if (map === undefined || main.isPlayer || categoryOf(main.dataName) === undefined) {
    return false
  }

  const blueprint: ArxInteractiveObject = {
    name: main.dataName,
    identifier: 0,
    position: { ...placement.position },
    orientation: { a: 0, b: placement.yaw, g: 0 },
  }
  const pasted = await pasteEntitiesOf([blueprint], undefined, {
    baseZipData: levelZipData.value,
    map,
    fetchImpl,
  })

  if (levelStore.map.value !== map || pasted.entities.length === 0) {
    return false
  }

  const first = map.entities.length
  const command = commandOf(createPasteFacesRecord([], { entities: pasted.entities }), map)

  if (command === undefined) {
    return false
  }

  runStep(command)
  selectionStore.selectMany([{ kind: 'entity', index: first }], 'replace')

  return true
}

/**
 * Adds a new entity of a main script at the spawn of the level.
 *
 * @param main The main script of the folder.
 * @param fetchImpl The fetch to read the data directory with; the tests pass a fake one.
 *
 * @returns True when the entity was added.
 */
export async function addEntityAtSpawnOf(main: EntityScriptMainNode, fetchImpl?: typeof fetch): Promise<boolean> {
  const map = levelStore.map.value

  if (map === undefined) {
    return false
  }

  const spawn = playerSpawnOf(map)

  return await addEntityAtOf(main, { position: spawn.position, yaw: spawn.yaw }, fetchImpl)
}
