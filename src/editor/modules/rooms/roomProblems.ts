import type { ArxMap } from '../../../generator/ArxMap.ts'
import { roomSummaryOf } from '../../../generator/rooms.ts'
import { logicalFacesOf } from '../level/edit/modelFaceView.ts'
import { formatCount } from '../format.ts'
import { t as tr } from '../i18n/i18n.ts'

/**
 * How serious a problem of the level is.
 *
 * @remarks
 * A **warning** is a thing the author has to fix (a face in no room, a room without portals); an **info** is a note
 * about the level that reads as a consequence of what it is (one room means the player can reach through the walls of
 * it). The panel shows the two under their own title (2026-11-27, the owner).
 */
export type ProblemKind = 'info' | 'warning'

/**
 * One line of the problems of the level.
 */
export type RoomProblem = {
  /**
   * Whether the line reports something the author should fix, or only explains the level.
   */
  readonly kind: ProblemKind
  /**
   * The line the panel shows.
   */
  readonly text: string
}

/**
 * Collects what is wrong with the rooms of a level.
 *
 * @remarks
 * The list is the same wherever the problems are shown (the panel now, the export dialog later): one line per thing the
 * author can not see in the view. The wording has to say **when** a thing is a problem, because a level can be right
 * with one room (an open one, without walls to reach through) and a level with many rooms can be wrong (a face in a room
 * its neighbors are not in).
 *
 * @param map The level to read.
 * @param showModelFaces Whether the large model faces are the counted faces.
 *
 * @returns The problems, the serious ones first.
 */
export function roomProblemsOf(map: ArxMap, showModelFaces = false): RoomProblem[] {
  const problems: RoomProblem[] = []
  const polygons = logicalFacesOf(map, map.polygons, showModelFaces)
  const rooms = roomSummaryOf(polygons)

  const lost = polygons.filter((polygon) => {
    return polygon.room < 0
  }).length

  if (lost > 0) {
    problems.push({
      kind: 'warning',
      get text(): string {
        return tr('ui.modules.rooms.roomProblems.p0FacesHaveNoRoomTheGameNeverDrawsThem', { p0: formatCount(lost) })
      },
    })
  }

  if (rooms.length === 1) {
    problems.push({
      kind: 'info',
      get text(): string {
        return tr(
          'ui.modules.rooms.roomProblems.oneRoomAnOpenLevelDoesNotNeedMoreKeepInMindThatPlayersCanReachThroughW',
        )
      },
    })
  }

  if (rooms.length > 1) {
    const linked = new Set<number>()

    for (const portal of map.fts.portals) {
      linked.add(portal.room1)
      linked.add(portal.room2)
    }

    const alone = rooms
      .filter((room) => {
        return !linked.has(room.room)
      })
      .map((room) => {
        return room.room
      })

    if (alone.length > 0) {
      problems.push({
        kind: 'warning',
        get text(): string {
          return tr('ui.modules.rooms.roomProblems.roomP0HasNoPortalsTheGameDrawsItOnlyWhileThePlayerIsInIt', {
            p0: alone.join(', '),
          })
        },
      })
    }
  }

  return problems
}
