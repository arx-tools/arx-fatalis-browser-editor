/**
 * The commands of the room records.
 */

import type { FaceRoom } from '../../../../generator/ArxMap.ts'
import { forgetRoomNames, renameRoom } from '../../rooms/roomNames.ts'
import { bumpRoomRevision } from '../../rooms/roomRevision.ts'
import type { HistoryCommand } from '../history.ts'
import { labelOf } from '../records/label.ts'
import type { DeleteRoomsRecord, MutableLevel, SetRoomRecord } from '../records/types.ts'

/**
 * Builds the command of a room move.
 *
 * @remarks
 * The step writes the room of every face and the undo writes back the room each face had; the room map follows both,
 * so both halves bump its revision.
 *
 * @param record The record of the step.
 * @param level The level the step changes.
 *
 * @returns The command, or undefined when a face of the record is not in the level.
 */
export function roomCommandOf(record: SetRoomRecord, level: MutableLevel): HistoryCommand | undefined {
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
export function deleteRoomsCommandOf(record: DeleteRoomsRecord, level: MutableLevel): HistoryCommand | undefined {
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
