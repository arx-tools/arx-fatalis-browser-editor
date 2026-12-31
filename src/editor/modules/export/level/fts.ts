import type { ArxFTS, ArxPolygon } from 'arx-convert/types'
import { getCellCoords, MAP_DEPTH_IN_CELLS, MAP_WIDTH_IN_CELLS } from 'arx-convert/utils'
import { roomCentersOf, roomDistancesOf } from '../../../../generator/roomDistances.ts'
import { roomRenumberingOf } from '../../../../generator/rooms.ts'
import { t as tr } from '../../i18n/i18n.ts'

/**
 * How wide the square of a map is, in the units of the game.
 */
const MAP_SIZE = MAP_WIDTH_IN_CELLS * 100

/**
 * Puts the polygons in the order `FTS.save` writes them.
 *
 * @remarks
 * The FTS stores its polygons **by cell**, and `FTS.load` gives every polygon its `llfColorIdx` as it reads them: the
 * index is **not** in the file, it is the running count of the polygons the loader has seen. The palette of the LLF has
 * to be built in this same order, or the game reads the color of another face — the first cells usually match the map,
 * so a level can look right until the first cell where the two orders part.
 *
 * `FTS.save` walks the polygons in their order, pushes each into its cell, and then writes the cells in the order of
 * the grid; a sort by the cell, stable inside a cell, is the same order.
 *
 * @param polygons The polygons of the scene.
 *
 * @returns The same polygons, in the order the FTS file writes them.
 */
export function cellOrderedPolygonsOf(polygons: readonly ArxPolygon[]): ArxPolygon[] {
  return polygons
    .map((polygon, index) => {
      const [cellX, cellY] = getCellCoords(polygon.vertices)
      const row = cellY * MAP_WIDTH_IN_CELLS

      return { polygon, cell: row + cellX, index }
    })
    .toSorted((one, other) => {
      const byCell = one.cell - other.cell

      if (byCell !== 0) {
        return byCell
      }

      return one.index - other.index
    })
    .map((entry) => {
      return entry.polygon
    })
}

/**
 * Tells the author which face is outside the map, before the file is written.
 *
 * @remarks
 * An FTS sorts its polygons into a grid of 160 x 160 cells of a hundred units, so a face outside that square has no cell
 * and `FTS.save` throws a `TypeError` of a library instead of a sentence. A face leaves the square when a step moves it
 * or an imported mesh is scaled past it, and the game can not place it either, so the export says which face and where.
 *
 * @param polygons The polygons the file is written from.
 *
 * @throws `Error` with the index and the middle of the first face outside the map.
 */
function assertInMapOf(polygons: readonly ArxPolygon[]): void {
  for (const [index, polygon] of polygons.entries()) {
    const [cellX, cellY] = getCellCoords(polygon.vertices)

    if (cellX >= 0 && cellX < MAP_WIDTH_IN_CELLS && cellY >= 0 && cellY < MAP_DEPTH_IN_CELLS) {
      continue
    }

    const [a, b, c] = polygon.vertices
    const x = ((a?.x ?? 0) + (b?.x ?? 0) + (c?.x ?? 0)) / 3
    const z = ((a?.z ?? 0) + (b?.z ?? 0) + (c?.z ?? 0)) / 3

    throw new Error(
      tr('ui.modules.export.level.fts.theFaceP0IsOutsideTheMapItsMiddleIsAtXP1ZP2AndTheMapHolds0ToP3MoveItBa', {
        p0: index,
        p1: x.toFixed(0),
        p2: z.toFixed(0),
        p3: MAP_SIZE,
      }),
    )
  }
}

/**
 * Rebuilds the scene of a level from the polygons the editor holds.
 *
 * @remarks
 * The polygons are the ones of the screen, in their order, and the rest of the scene is the one that was loaded: the
 * texture containers, the anchors, the unique headers and the header itself. The parts that **reference the polygons
 * by index** have to be rebuilt, because an edit moves them:
 *
 * - the **cells** are written by `arx-convert` from the polygons, so they are not touched here;
 * - the **rooms** list the polygons of a room by cell (`cellX`, `cellY` and the index of the polygon inside the cell);
 * - a **portal** joins two rooms, so a portal of a room that lost its every polygon goes, and the portal list of the
 * rooms is **rebuilt** from the portals that stay: a room may have lost its own list (a generated portal), and the
 * game walks the portals from both of its rooms;
 * - the **room distances** are the sound and **interaction** cache: the game measures an entity through them, and `-1` means "the straight line" (so the player could reach through a wall), so they are computed from the portal graph (see `generator/roomDistances.ts`).
 *
 * @param fts The scene as it was loaded.
 * @param polygons The polygons of the screen, solid first and the invisible walls after them.
 *
 * @returns The scene of the file to write.
 *
 * @throws When the level has no polygon left: an FTS needs at least one room, and a level without a face is not one.
 */
export function buildExportFts(fts: ArxFTS, polygons: readonly ArxPolygon[]): ArxFTS {
  if (polygons.length === 0) {
    throw new Error(tr('ui.modules.export.level.fts.theLevelHasNoPolygonLeftThereIsNothingToExport'))
  }

  assertInMapOf(polygons)

  // the ids the level uses are written without the holes (166/5): a room with nothing in it is a room the game walks
  // for nothing, and every place that names a room follows the same map
  const renumbering = roomRenumberingOf(
    polygons.map((polygon) => {
      return polygon.room
    }),
  )
  const highestRoomId = Math.max(0, ...renumbering.values())
  const oldRoomOf = new Map<number, number>()

  for (const [old, id] of renumbering) {
    oldRoomOf.set(id, old)
  }

  const rooms = Array.from({ length: highestRoomId + 1 }, (_unused, id) => {
    const old = oldRoomOf.get(id) ?? id

    return { portals: [...(fts.rooms[old]?.portals ?? [])], polygons: [] as ArxFTS['rooms'][number]['polygons'] }
  })
  const cellPolygonCounts = new Map<number, number>()
  const renumbered = polygons.map((polygon) => {
    return { ...polygon, room: renumbering.get(polygon.room) ?? polygon.room }
  })

  for (const polygon of renumbered) {
    const [cellX, cellY] = getCellCoords(polygon.vertices)
    const cellRowOffset = cellY * MAP_WIDTH_IN_CELLS
    const cellKey = cellRowOffset + cellX
    const polygonIdx = cellPolygonCounts.get(cellKey) ?? 0

    cellPolygonCounts.set(cellKey, polygonIdx + 1)

    const room = rooms[polygon.room]

    if (room !== undefined) {
      room.polygons.push({ cellX, cellY, polygonIdx })
    }
  }

  const portals = fts.portals
    .map((portal) => {
      return {
        ...portal,
        room1: renumbering.get(portal.room1) ?? portal.room1,
        room2: renumbering.get(portal.room2) ?? portal.room2,
      }
    })
    .filter((portal) => {
      return portal.room1 <= highestRoomId && portal.room2 <= highestRoomId
    })

  // the portals are the truth of the room lists: the game walks them from both of their rooms, and a generated portal
  // never went through the lists of the file the level was loaded from
  for (const room of rooms) {
    room.portals = []
  }

  for (const [index, portal] of portals.entries()) {
    for (const roomId of new Set([portal.room1, portal.room2])) {
      rooms[roomId]?.portals.push(index)
    }
  }

  // the distances are what the game measures an entity with, and a `-1` would measure the straight line through
  // the wall: the path through the portals is the one the game's own bake wrote
  const roomDistances = roomDistancesOf(roomCentersOf(polygons), portals, rooms.length)

  return {
    ...fts,
    polygons: renumbered,
    portals,
    rooms,
    roomDistances,
  }
}
