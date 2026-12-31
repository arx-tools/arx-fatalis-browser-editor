/**
 * What a step of the history does: the command of a record.
 *
 * @remarks
 * A record is the **shape** of a step, written so it can be stored and read back (see [`records/types.ts`](records/types.ts));
 * a command is the same step against a live level. The builders live in the `commands/` folder by record family, and
 * this file dispatches the kinds. A command gives `undefined` when the record is of another version, of a kind this
 * build does not know, or when the level no longer has its faces, lights or entities.
 */

import type { HistoryCommand } from './history.ts'
import { labelOf } from './records/label.ts'
import { HISTORY_RECORD_VERSION, type CompositeRecord, type HistoryRecord, type MutableLevel } from './records/types.ts'
import {
  deleteEntitiesCommandOf,
  entityPositionCommandOf,
  entityTransformCommandOf,
  isEntityTransformRecord,
  spawnCommandOf,
} from './commands/entities.ts'
import {
  deleteFacesCommandOf,
  faceBlendCommandOf,
  faceFlagsCommandOf,
  mergeTrianglesCommandOf,
  rotateFacesCommandOf,
  scaleFacesCommandOf,
  textureCommandOf,
  translateFacesCommandOf,
  uvCommandOf,
} from './commands/faces.ts'
import { deleteLightsCommandOf, insertLightsCommandOf, lightCommandOf } from './commands/lights.ts'
import { csgFacesCommandOf, importMeshCommandOf, pasteFacesCommandOf } from './commands/meshes.ts'
import { deleteRoomsCommandOf, roomCommandOf } from './commands/rooms.ts'
import { subdivideFacesCommandOf } from './commands/subdivision.ts'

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

  if (record.kind === 'subdivideFaces') {
    return subdivideFacesCommandOf(record, level)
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

  if (record.kind === 'insertLights') {
    return insertLightsCommandOf(record, level)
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

  if (record.kind === 'deleteFaces') {
    return deleteFacesCommandOf(record, level)
  }

  return undefined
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
