/**
 * What a step of the history does: the command of a record.
 *
 * @remarks
 * A record is the **shape** of a step, written so it can be stored and read back (see [`records.ts`](records.ts)); a
 * command is the same step against a live level — the functions here read the polygons of the level, and give `undefined`
 * when they are no longer there (a step of another level, or of a level that was edited under it). A record of another
 * version, or of a kind this build does not know, gives no command either: the step is skipped rather than guessed at.
 */

import type { ArxColor, ArxInteractiveObject, ArxLight, ArxPolygon } from 'arx-convert/types'
import { isQuad } from 'arx-convert/utils'
import type { FaceRoom, FaceTexture } from '../../../generator/ArxMap.ts'
import type { PolygonInsertion } from '../../../generator/arxMap/removal.ts'
import { bytesOfBase64 } from '../level/assets/assetFiles.ts'
import { forgetRoomNames, renameRoom } from '../rooms/roomNames.ts'
import { NO_ROOM } from '../rooms/roomList.ts'
import { bumpRoomRevision } from '../rooms/roomRevision.ts'
import { bumpLightingCacheVersion } from '../level/edit/lightingCache.ts'
import { setPlayerSpawn } from '../level/entities/playerSpawn.ts'
import {
  HISTORY_RECORD_VERSION,
  type CompositeRecord,
  type CsgFacesRecord,
  type DeleteEntitiesRecord,
  type DeleteLightsRecord,
  type DeleteRoomsRecord,
  type EntityInsertion,
  type HistoryRecord,
  type ImportMeshRecord,
  type LightInsertion,
  type MergeTrianglesRecord,
  type MutableLevel,
  type PasteFacesRecord,
  type RotateFacesRecord,
  type ScaleFacesRecord,
  type SetEntityAndSpawnTransformRecord,
  type SetEntityPositionRecord,
  type SetEntityTransformRecord,
  type SetBlendRecord,
  type SetFlagsRecord,
  type SetLightRecord,
  type SetRoomRecord,
  type SetSpawnRecord,
  type SetTextureRecord,
  type SetUvRecord,
  type TextureReference,
  type TranslateFacesRecord,
} from './records/types.ts'
import { labelOf } from './records/label.ts'
import type { HistoryCommand } from './history.ts'

/**
 * Puts polygons at the end of the level.
 *
 * @param level The level to add to.
 * @param polygons The polygons to add, in order.
 */
function addPolygonsAtTheEndOf(level: MutableLevel, polygons: readonly ArxPolygon[]): void {
  const insertions = Array.from(polygons, (polygon, position): PolygonInsertion => {
    return { index: level.polygons.length + position, polygon }
  })

  level.polygons.insert(insertions)
}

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
function roomCommandOf(record: SetRoomRecord, level: MutableLevel): HistoryCommand | undefined {
  const moved: FaceRoom[] = []
  const before: FaceRoom[] = []

  for (const [position, index] of record.faces.entries()) {
    if (level.polygons[index] === undefined) {
      return undefined
    }

    moved.push({ index, room: record.to })
    before.push({ index, room: record.from[position] ?? -1 })
  }

  return {
    label: labelOf(record),
    record,
    apply: (): void => {
      level.setFaceRooms(moved)
      bumpRoomRevision()
    },
    revert: (): void => {
      level.setFaceRooms(before)
      bumpRoomRevision()
    },
  }
}

/**
 * Builds the command of a room delete.
 *
 * @remarks
 * The two halves are the two states of the level: the step writes `-1` into the faces of the rooms and takes the portals
 * of the rooms out; the undo writes the rooms back and puts the portals back at the indices they were taken from. The
 * portals are read from the live level, and the record only carries their indices: a record of another level (or of a
 * level that lost them) gives no command.
 *
 * @param record The record of the step.
 * @param level The level the step changes.
 *
 * @returns The command, or undefined when a face or a portal of the record is not in the level.
 */
function deleteRoomsCommandOf(record: DeleteRoomsRecord, level: MutableLevel): HistoryCommand | undefined {
  const portalsBefore = [...level.portals]
  const removedPortals = new Set(record.portals)

  for (const index of record.portals) {
    if (portalsBefore[index] === undefined) {
      return undefined
    }
  }

  const moved: FaceRoom[] = []
  const before: FaceRoom[] = []

  for (const [position, index] of record.faces.entries()) {
    if (level.polygons[index] === undefined) {
      return undefined
    }

    moved.push({ index, room: -1 })
    before.push({ index, room: record.from[position] ?? -1 })
  }

  const portalsAfter = portalsBefore.filter((_portal, index) => {
    return !removedPortals.has(index)
  })

  return {
    label: labelOf(record),
    record,
    apply: (): void => {
      level.setFaceRooms(moved)
      level.setPortals(portalsAfter)
      forgetRoomNames(
        record.names.map((named) => {
          return named.room
        }),
      )
      bumpRoomRevision()
    },
    revert: (): void => {
      level.setFaceRooms(before)
      level.setPortals(portalsBefore)

      for (const named of record.names) {
        renameRoom(named.room, named.name)
      }

      bumpRoomRevision()
    },
  }
}

function textureCommandOf(record: SetTextureRecord, level: MutableLevel): HistoryCommand | undefined {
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
function faceFlagsCommandOf(record: SetFlagsRecord, level: MutableLevel): HistoryCommand | undefined {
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
function faceBlendCommandOf(record: SetBlendRecord, level: MutableLevel): HistoryCommand | undefined {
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
function mergeTrianglesCommandOf(record: MergeTrianglesRecord, level: MutableLevel): HistoryCommand | undefined {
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
 * Builds the command of a light edit.
 *
 * @remarks
 * The two halves are the two snapshots of the record: the step writes the light after the edit, the undo the one before
 * it. The lists are aligned (the index, the light before it and the light after it), and a record whose lists do not line
 * up, or a light the level no longer has, gives no command instead of writing the wrong index.
 *
 * @param record The record of the step.
 * @param level The level the step changes.
 *
 * @returns The command, or undefined when a light of the record is not in the level.
 */
function lightCommandOf(record: SetLightRecord, level: MutableLevel): HistoryCommand | undefined {
  if (record.before.length !== record.indices.length || record.after.length !== record.indices.length) {
    return undefined
  }

  for (const index of record.indices) {
    if (level.lights[index] === undefined) {
      return undefined
    }
  }

  return {
    label: labelOf(record),
    record,
    apply: (): void => {
      level.setLights(
        record.after.map((light, at) => {
          return { index: record.indices[at], light }
        }),
      )
    },
    revert: (): void => {
      level.setLights(
        record.before.map((light, at) => {
          return { index: record.indices[at], light }
        }),
      )
    },
  }
}

/**
 * Builds the command of a delete of lights.
 *
 * @remarks
 * The two halves are the two lists of the record: the step takes the lights out, and the undo puts them back at the
 * indices they had, so the lights after them are the ones of the level again. The lists are aligned (the index and the
 * light at the same place), and a record whose lists do not line up, or a light the level no longer has, gives no
 * command instead of taking out the wrong index.
 *
 * @param record The record of the step.
 * @param level The level the step changes.
 *
 * @returns The command, or undefined when a light of the record is not in the level.
 */
function deleteLightsCommandOf(record: DeleteLightsRecord, level: MutableLevel): HistoryCommand | undefined {
  if (record.lights.length !== record.indices.length) {
    return undefined
  }

  const captured: ArxLight[] = []

  for (const index of record.indices) {
    const light = level.lights[index]

    if (light === undefined) {
      return undefined
    }

    captured.push(light)
  }

  return {
    label: labelOf(record),
    record,
    apply: (): void => {
      level.removeLights(record.indices)
    },
    revert: (): void => {
      const insertions: LightInsertion[] = []

      for (const [at, index] of record.indices.entries()) {
        // the light of the level goes back, not a copy: a group holds the object (TODO 379)
        const light = captured[at]

        if (light !== undefined) {
          insertions.push({ index, light })
        }
      }

      level.insertLights(insertions)
    },
  }
}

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
function deleteEntitiesCommandOf(record: DeleteEntitiesRecord, level: MutableLevel): HistoryCommand | undefined {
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
function entityPositionCommandOf(record: SetEntityPositionRecord, level: MutableLevel): HistoryCommand | undefined {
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
function isEntityTransformRecord(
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
function entityTransformCommandOf(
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
function spawnCommandOf(record: SetSpawnRecord, level: MutableLevel): HistoryCommand {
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
function uvCommandOf(record: SetUvRecord, level: MutableLevel): HistoryCommand | undefined {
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
function translateFacesCommandOf(record: TranslateFacesRecord, level: MutableLevel): HistoryCommand | undefined {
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
function rotateFacesCommandOf(record: RotateFacesRecord, level: MutableLevel): HistoryCommand | undefined {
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
function scaleFacesCommandOf(record: ScaleFacesRecord, level: MutableLevel): HistoryCommand | undefined {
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
 * The colors a pasted face takes from the palette of the level.
 *
 * @remarks
 * A record written before the colors travelled in it has no block of its own: the faces name the palette entries of
 * the level, and the paste takes those (the colors of the place they came from).
 *
 * @param polygons The faces of the record.
 * @param palette The palette of the level.
 *
 * @returns The colors of the corners, in the order of the polygons.
 */
function colorsOf(polygons: readonly ArxPolygon[], palette: readonly ArxColor[]): ArxColor[] {
  const colors: ArxColor[] = []

  for (const polygon of polygons) {
    const base = polygon.vertices[0]?.llfColorIdx ?? 0
    let count = 3

    if (isQuad(polygon)) {
      count = 4
    }

    for (let vertex = 0; vertex < count; vertex = vertex + 1) {
      colors.push({ ...(palette[base + vertex] ?? { r: 255, g: 255, b: 255, a: 255 }) })
    }
  }

  return colors
}

/**
 * The faces a step put at the end of the level, with the block of colors they took.
 */
type AppendedFaces = {
  /**
   * The polygons of the step, as they went into the level.
   */
  readonly inserted: readonly ArxPolygon[]
  /**
   * How many colors the step appended to the palette.
   */
  readonly appended: number
}

/**
 * Puts polygons at the end of the level, with a block of colors of their own.
 *
 * @remarks
 * The two steps that bring faces of their own (a paste and an import) land here: the colors are appended to the palette
 * of the level, and every corner of a face names its color, so a bake that moves the light of the place can move the
 * colors of the new faces with it. The room of a face is the one the record gives (the import), or no room at all (the
 * paste, which a face of another room would take the flat color of).
 *
 * @param level The level to add to.
 * @param polygons The polygons to put in, as the record holds them.
 * @param colors The colors of the corners, or `undefined` to read them from the palette of the level.
 * @param room The room every face takes, or `undefined` to keep the one it carries.
 *
 * @returns The faces that went in and how many colors came with them.
 */
function appendFacesOf(
  level: MutableLevel,
  polygons: readonly ArxPolygon[],
  colors: readonly ArxColor[] | undefined,
  room?: number,
): AppendedFaces {
  const start = level.llf.colors.length
  const block = colors ?? colorsOf(polygons, level.llf.colors)

  level.addLightingColors(block)

  // the palette grew: a palette baked before this step (the cache of a profile switch) is shorter than the level needs,
  // and writing it back would leave the new faces without a color (their index falls outside of it, and they draw black
  // whatever the profile is). The step that appends the colors is the one that says so (2026-11-27, the owner)
  bumpLightingCacheVersion()

  let offset = 0

  const inserted = polygons.map((polygon) => {
    const copy = structuredClone(polygon)

    if (room !== undefined) {
      copy.room = room
    }

    let count = 3

    if (isQuad(copy)) {
      count = 4
    }

    for (let vertex = 0; vertex < copy.vertices.length; vertex = vertex + 1) {
      let colorIndex = start + offset

      // the fourth vertex of a triangle has no color of its own: it takes the first one, which the game does not read
      if (vertex < count) {
        colorIndex = colorIndex + vertex
      }

      copy.vertices[vertex].llfColorIdx = colorIndex
    }

    offset = offset + count

    return copy
  })

  addPolygonsAtTheEndOf(level, inserted)

  return { inserted, appended: block.length }
}

/**
 * Builds the command of an imported mesh.
 *
 * @remarks
 * The faces go to the end of the level, the way a paste puts them, with the block of colors they take; the container of
 * the texture is added when the level did not have one with that name (the import of a level that never used the missing
 * texture of the generator). The undo takes the faces, the colors and the container back together, so a level edited and
 * undone is the level that was loaded.
 *
 * @param record The record of the step.
 * @param level The level the step changes.
 *
 * @returns The command of the step.
 */
function importMeshCommandOf(record: ImportMeshRecord, level: MutableLevel): HistoryCommand {
  let inserted: readonly ArxPolygon[] = []
  let appended = 0
  const addedContainers: TextureReference[] = []

  if (record.textures === undefined) {
    if (record.addedTexture) {
      addedContainers.push(record.texture)
    }
  } else {
    for (const entry of record.textures) {
      if (entry.addedTexture) {
        addedContainers.push(entry.texture)
      }
    }
  }

  return {
    label: labelOf(record),
    record,
    apply: (): void => {
      for (const texture of addedContainers) {
        level.addTextureContainer(texture.id, texture.name)
      }

      const faces = appendFacesOf(level, record.polygons, record.colors)

      inserted = faces.inserted
      appended = faces.appended
    },
    revert: (): void => {
      level.polygons.remove(inserted)
      level.removeLightingColors(appended)

      for (const texture of addedContainers) {
        level.removeTextureContainer(texture.id)
      }
    },
  }
}

/**
 * Builds the command of a paste.
 *
 * @remarks
 * The step puts the polygons of the record at the end of the level, and the undo takes them out again. The polygons
 * are copied on every apply, so the record (and the clipboard it came from) keeps the state of the paste: a later edit
 * of the pasted faces moves the level, not the record, and the redo puts the faces back as they were copied.
 *
 * @param record The record of the step.
 * @param level The level the step changes.
 *
 * @returns The command of the step.
 */
function pasteFacesCommandOf(record: PasteFacesRecord, level: MutableLevel): HistoryCommand {
  let inserted: readonly ArxPolygon[] = []
  let appended = 0
  let lightStart = 0
  let lightCount = 0
  let entityStart = 0
  let entityCount = 0

  /**
   * How many light indices the paste put at the end of the LLF.
   *
   * @returns The indices, in the order of the record.
   */
  function pastedLightIndices(): number[] {
    return Array.from({ length: lightCount }, (_, position) => {
      return lightStart + position
    })
  }

  /**
   * How many entity indices the paste put at the end of the DLF list.
   *
   * @returns The indices, in the order of the record.
   */
  function pastedEntityIndices(): number[] {
    return Array.from({ length: entityCount }, (_, position) => {
      return entityStart + position
    })
  }

  return {
    label: labelOf(record),
    record,
    apply: (): void => {
      // a copied entity brings its model and its scripts in the assets of the level, and the files win over the zip and
      // the data directory (TODO 463)
      for (const asset of record.assets ?? []) {
        level.addAsset(asset.path, bytesOfBase64(asset.base64))
      }

      // a cross-level paste adds the containers of the textures the level did not have, so the faces it puts in can name
      // them (the undo takes both out together)
      for (const texture of record.textures ?? []) {
        level.addTextureContainer(texture.id, texture.name)
      }

      // the paste makes a new face of the level, and it is in no room yet: the room of the source is a fact of the faces
      // it was cut from, and a pasted face that kept it takes the flat color of that room in the room map, so it
      // disappears over a floor of the same room (the carpet of the throne room lifted over its own floor, 2026-11-24)
      const faces = appendFacesOf(level, record.polygons, record.colors, NO_ROOM)

      inserted = faces.inserted
      appended = faces.appended

      // the lights and the entities go to the end of their own lists, the way the faces do: the indices of the level stay
      // where they are, and the pasted copies are the last ones of each list (TODO 372). The copies are made again from
      // the record, so a later edit of a pasted light or entity moves the level, not the clipboard.
      const lights = record.lights ?? []
      const entities = record.entities ?? []

      lightStart = level.lights.length
      lightCount = lights.length
      entityStart = level.entities.length
      entityCount = entities.length

      level.insertLights(
        lights.map((light, position) => {
          return { index: lightStart + position, light: structuredClone(light) }
        }),
      )
      level.insertEntities(
        entities.map((entity, position) => {
          return { index: entityStart + position, entity: structuredClone(entity) }
        }),
      )
    },
    revert: (): void => {
      level.removeEntities(pastedEntityIndices())
      level.removeLights(pastedLightIndices())
      level.polygons.remove(inserted)
      level.removeLightingColors(appended)

      for (const texture of record.textures ?? []) {
        level.removeTextureContainer(texture.id)
      }

      for (const asset of record.assets ?? []) {
        level.removeAsset(asset.path)
      }
    },
  }
}

/**
 * Builds the command of a CSG step.
 *
 * @remarks
 * The step takes the source faces out and puts the result at the end of the level, the way the paste does. The result
 * is built before the step, so its polygons and colors travel in the record; the command copies them in again on every
 * apply. The undo puts the source faces back at their indices and takes the new faces and their colors away.
 *
 * @param record The record of the step.
 * @param level The level the step changes.
 *
 * @returns The command, or undefined when a source face of the record is not in the level.
 */
function csgFacesCommandOf(record: CsgFacesRecord, level: MutableLevel): HistoryCommand | undefined {
  const insertions: PolygonInsertion[] = []

  for (const index of record.faces) {
    const polygon = level.polygons[index]

    if (polygon === undefined) {
      return undefined
    }

    insertions.push({ index, polygon })
  }

  let inserted: readonly ArxPolygon[] = []
  let appended = 0

  return {
    label: labelOf(record),
    record,
    apply: (): void => {
      level.polygons.remove(
        insertions.map((insertion) => {
          return insertion.polygon
        }),
      )

      const faces = appendFacesOf(level, record.polygons, record.colors)

      inserted = faces.inserted
      appended = faces.appended
    },
    revert: (): void => {
      level.polygons.remove(inserted)
      level.removeLightingColors(appended)
      level.polygons.insert(insertions)
    },
  }
}

/**
 * Builds the command of a record: the step a replay runs.
 *
 * @remarks
 * It takes the polygons **from the level it is given**, so the same record runs on the level of the session (where a
 * user pressed the key) and on the level loaded from the files (where a reload replays the steps) — provided the
 * level is in the state the record was made on, which a replay in order gives.
 *
 * A record of another version, or of a kind this build does not know, gives **no command**: the step is skipped
 * rather than guessed at.
 *
 * @param record The record to build the step of.
 * @param level The level the step changes.
 *
 * @returns The command, or undefined when the record can not be read by this build.
 */
// eslint-disable-next-line complexity -- the command factory dispatches every record kind, so each new kind raises the count
export function commandOf(record: HistoryRecord, level: MutableLevel): HistoryCommand | undefined {
  if (record.version !== HISTORY_RECORD_VERSION) {
    return undefined
  }

  if (record.kind === 'composite') {
    // eslint-disable-next-line no-use-before-define -- the composite command builds its parts through commandOf
    return compositeCommandOf(record, level)
  }

  // a record written by a build that knows more kinds carries one this build does not: the check is on the value of the
  // kind, and that step is skipped rather than guessed at
  if (record.kind === 'setTexture') {
    return textureCommandOf(record, level)
  }

  if (record.kind === 'setFlags') {
    return faceFlagsCommandOf(record, level)
  }

  if (record.kind === 'setBlend') {
    return faceBlendCommandOf(record, level)
  }

  if (record.kind === 'mergeTriangles') {
    return mergeTrianglesCommandOf(record, level)
  }

  if (record.kind === 'setRoom') {
    return roomCommandOf(record, level)
  }

  if (record.kind === 'deleteRooms') {
    return deleteRoomsCommandOf(record, level)
  }

  if (record.kind === 'setLight') {
    return lightCommandOf(record, level)
  }

  if (record.kind === 'deleteLights') {
    return deleteLightsCommandOf(record, level)
  }

  if (record.kind === 'deleteEntities') {
    return deleteEntitiesCommandOf(record, level)
  }

  if (record.kind === 'setEntityPosition') {
    return entityPositionCommandOf(record, level)
  }

  if (isEntityTransformRecord(record)) {
    return entityTransformCommandOf(record, level)
  }

  if (record.kind === 'importMesh') {
    return importMeshCommandOf(record, level)
  }

  if (record.kind === 'csgFaces') {
    return csgFacesCommandOf(record, level)
  }

  if (record.kind === 'setSpawn') {
    return spawnCommandOf(record, level)
  }

  if (record.kind === 'setUv') {
    return uvCommandOf(record, level)
  }

  if (record.kind === 'translateFaces') {
    return translateFacesCommandOf(record, level)
  }

  if (record.kind === 'rotateFaces') {
    return rotateFacesCommandOf(record, level)
  }

  if (record.kind === 'scaleFaces') {
    return scaleFacesCommandOf(record, level)
  }

  if (record.kind === 'pasteFaces') {
    return pasteFacesCommandOf(record, level)
  }

  if (record.kind !== 'deleteFaces') {
    return undefined
  }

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

/**
 * Builds the command of one gesture that touched more than one kind of the selection.
 *
 * @remarks
 * The parts are the commands of the records of the gesture: the apply runs them in the order of the record, and the
 * revert runs them the other way around. A part that no longer finds what it needs makes the whole step unreadable:
 * the gesture is skipped rather than replayed half way.
 *
 * @param record The composite record of the gesture.
 * @param level The level the step changes.
 *
 * @returns The command, or undefined when one of the parts can not be read.
 */
function compositeCommandOf(record: CompositeRecord, level: MutableLevel): HistoryCommand | undefined {
  const commands: HistoryCommand[] = []

  for (const part of record.records) {
    const command = commandOf(part, level)

    if (command === undefined) {
      return undefined
    }

    commands.push(command)
  }

  return {
    label: labelOf(record),
    record,
    apply: (): void => {
      for (const command of commands) {
        command.apply()
      }
    },
    revert: (): void => {
      for (const command of commands.toReversed()) {
        command.revert()
      }
    },
  }
}
