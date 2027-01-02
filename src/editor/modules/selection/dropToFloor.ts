import type { ArxMap } from '../../../generator/ArxMap.ts'
import { floorBelow, floorBelowFacesOf } from '../../../generator/meshes.ts'
import { createCompositeRecord } from '../history/records/composite.ts'
import { createSetEntityPositionRecord } from '../history/records/entities.ts'
import { createTranslateFacesRecord } from '../history/records/faces.ts'
import { createSetLightRecord } from '../history/records/lights.ts'
import { createSetSpawnRecord } from '../history/records/spawn.ts'
import type { EntityPositionEdit, HistoryRecord, SetLightEdit } from '../history/records/types.ts'
import { cloneLightOf } from '../level/edit/lightEditing.ts'
import { playerSpawnOf } from '../level/entities/playerSpawn.ts'

/**
 * A piece of the selection that had no floor under it.
 */
export type FloorDropMissing =
  | { readonly kind: 'faces' }
  | { readonly kind: 'light'; readonly index: number }
  | { readonly kind: 'entity'; readonly index: number }
  | { readonly kind: 'spawn' }

/**
 * What the selection holds, for the drop to the floor.
 *
 * @remarks
 * Every kind is optional: the Entity Inspector asks for the entities and the spawn only, while the Selection Inspector
 * hands all the picks of the store.
 */
export type FloorDropTarget = {
  readonly faces?: ReadonlySet<number>
  readonly lights?: ReadonlySet<number>
  readonly entities?: ReadonlySet<number>
  readonly spawn?: boolean
}

/**
 * The result of a drop: the history step and the pieces that had no floor under them.
 */
export type FloorDropResult = {
  /**
   * The one step of the history, or `undefined` when nothing moved.
   */
  readonly record: HistoryRecord | undefined
  /**
   * The pieces that had no floor, in the order the kinds are read.
   */
  readonly missing: readonly FloorDropMissing[]
}

/**
 * Packs the records of the kinds into the one step of the drop.
 *
 * @param records The records of the pieces that moved.
 *
 * @returns The single record, the composite of them, or `undefined` when nothing moved.
 */
function recordOf(records: readonly HistoryRecord[]): HistoryRecord | undefined {
  const [first] = records

  if (first === undefined) {
    return undefined
  }

  if (records.length === 1) {
    return first
  }

  return createCompositeRecord(records)
}

/**
 * Puts the picked faces, lights, entities and spawn on the highest floor under each of them.
 *
 * @remarks
 * An entity, a light and the spawn are a place: each gets its own ray down. The faces are one rigid selection (the mesh
 * of an imported OBJ or a piece of the level): the lowest point of the selection goes to the highest surface under its
 * box, with the selected faces themselves skipped. The records stay in the order of the kinds and the caller turns a
 * list of them into one composite step, so an undo puts everything back together.
 *
 * @param map The level to read.
 * @param target The pieces of the selection to drop.
 *
 * @returns The step and the pieces without a floor.
 */
export function floorDropOf(map: ArxMap, target: FloorDropTarget): FloorDropResult {
  const mesh = map.solidMeshes[0]
  const missing: FloorDropMissing[] = []
  const records: HistoryRecord[] = []

  if (mesh === undefined) {
    return { missing, record: undefined }
  }

  const faceIndices = [...(target.faces ?? [])]
    .filter((index) => {
      return map.polygons[index] !== undefined
    })
    .toSorted((one, other) => {
      return one - other
    })

  if (faceIndices.length > 0) {
    const floor = floorBelowFacesOf(mesh, map.polygons, faceIndices, map.triangleToPolygon, map.scenePosition)

    if (floor === undefined) {
      missing.push({ kind: 'faces' })
    } else {
      const delta = floor.floor - floor.bottom

      if (delta !== 0) {
        records.push(createTranslateFacesRecord(faceIndices, { x: 0, y: delta, z: 0 }))
      }
    }
  }

  const lightEdits: SetLightEdit[] = []

  for (const index of [...(target.lights ?? [])].toSorted((one, other) => {
    return one - other
  })) {
    const light = map.lights[index]

    if (light === undefined) {
      continue
    }

    const floor = floorBelow(mesh, light.position)

    if (floor === undefined) {
      missing.push({ kind: 'light', index })
      continue
    }

    if (floor === light.position.y) {
      continue
    }

    const after = cloneLightOf(light)
    after.position.y = floor

    lightEdits.push({ index, before: cloneLightOf(light), after })
  }

  if (lightEdits.length > 0) {
    records.push(createSetLightRecord(lightEdits))
  }

  const entityEdits: EntityPositionEdit[] = []

  for (const index of [...(target.entities ?? [])].toSorted((one, other) => {
    return one - other
  })) {
    const entity = map.entities[index]

    if (entity === undefined) {
      continue
    }

    const floor = floorBelow(mesh, entity.position)

    if (floor === undefined) {
      missing.push({ kind: 'entity', index })
      continue
    }

    if (floor === entity.position.y) {
      continue
    }

    entityEdits.push({ index, before: { ...entity.position }, after: { ...entity.position, y: floor } })
  }

  if (entityEdits.length > 0) {
    records.push(createSetEntityPositionRecord(entityEdits))
  }

  if (target.spawn === true) {
    const spawn = playerSpawnOf(map)
    const floor = floorBelow(mesh, spawn.position)

    if (floor === undefined) {
      missing.push({ kind: 'spawn' })
    } else if (floor !== spawn.position.y) {
      records.push(createSetSpawnRecord(spawn, { position: { ...spawn.position, y: floor }, yaw: spawn.yaw }))
    }
  }

  return { missing, record: recordOf(records) }
}
