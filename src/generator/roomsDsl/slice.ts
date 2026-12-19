import type { ArxVector3 } from 'arx-convert/types'

/**
 * A place on the three axes of the level.
 *
 * @remarks
 * The rooms and the cuts of a `.rooms` source are boxes, and the surface of the level is the boundary of the air they
 * leave: the boxes of the rooms are the air, and the boxes of the cuts take the air away (they turn it into material,
 * the plug of a door frame). The boundary of such a shape lies only on the faces of the boxes, so it is a set of
 * **rectangles on the planes of the faces**, which is what this module computes (TODO 436).
 */
export type SliceBounds = {
  readonly x0: number
  readonly x1: number
  readonly yFloor: number
  readonly yCeil: number
  readonly z0: number
  readonly z1: number
}

/**
 * One axis of the level.
 */
export type SliceAxis = 'x' | 'y' | 'z'

/**
 * The two axes a plane of an axis runs along.
 *
 * @remarks
 * The planes of `x` are the `(z, y)` ones, the planes of `y` the `(x, z)` ones, and the planes of `z` the `(x, y)` ones:
 * the order follows the `u` and `v` axes of the faces of the builder.
 */
const PLANE_AXES: Record<SliceAxis, { readonly p: 'x' | 'y' | 'z'; readonly q: 'x' | 'y' | 'z' }> = {
  x: { p: 'z', q: 'y' },
  y: { p: 'x', q: 'z' },
  z: { p: 'x', q: 'y' },
}

/**
 * The places of a plane the geometry is read at, rounded to a thousandth of the unit.
 *
 * @remarks
 * The coordinates of a level come from sums of halves and sizes, and two boxes that a source puts next to each other
 * may differ in the last bits of their floats: the rounding keeps the grid of a plane from a strip a millionth of a
 * unit wide, and the pieces from a crack the game can not see. A thousandth of a unit is far below what the game shows
 * and the FTS keeps.
 */
const PLACE_PRECISION = 1000

/**
 * One face of a box, as the surface of a level is built from it.
 *
 * @remarks
 * The face is a rectangle on the plane of its axis, and it carries everything a polygon of the level needs: the place
 * and the two axes of its corners, the size of the face along them, and the factors of its texture coordinates. The
 * `side` is the side of the box the face stands on: the air of the room is on the inner side of it.
 */
export type SliceFace = {
  readonly axis: SliceAxis
  readonly side: 'min' | 'max'
  /**
   * The number of the room the face of the polygon takes.
   */
  readonly room: number
  /**
   * Whether the level shows the face. A face a definition leaves out (`off`) closes the brush for the union but is not a
   * surface of the level.
   */
  readonly drawn: boolean
  /**
   * The name of the texture of the face, the way the level calls it.
   */
  readonly filename: string
  readonly corner: ArxVector3
  readonly uAxis: ArxVector3
  readonly vAxis: ArxVector3
  readonly uSize: number
  readonly vSize: number
  readonly uFactor: number
  readonly vFactor: number
  readonly stretched: boolean
  readonly windUFirst: boolean
}

/**
 * A room of a source: the air of a box, with the faces its definition names.
 */
export type SliceRoom = {
  readonly bounds: SliceBounds
  readonly room: number
  readonly faces: readonly SliceFace[]
  /**
   * The parts of the box the faces and the cache are built from: the sides, the number, the tile size and the definition.
   */
  readonly signature: string
  /**
   * The place of the box in the source: the tie-break of the faces of a piece.
   */
  readonly order: number
}

/**
 * A cut of a source: the material of a box, and the rooms whose air it takes.
 *
 * @remarks
 * The cut is a negative box: the air is the rooms minus the cuts, and the cut is subtracted from the rooms it goes
 * through (the ones the source had before the cut). The faces of the cut are the walls of the plug, and they are all
 * drawn: a face the cut definition leaves out takes the missing texture, because the plug has to be closed.
 */
export type SliceCut = {
  readonly bounds: SliceBounds
  readonly room: number
  readonly faces: readonly SliceFace[]
  readonly signature: string
  /**
   * The indices of the rooms of the source the cut goes through.
   */
  readonly through: readonly number[]
  readonly order: number
}

/**
 * One rectangle of the surface of a level: a part of a face of a box.
 */
export type SlicePiece = {
  readonly face: SliceFace
  /**
   * The normal of the surface, which points into the air of the level.
   */
  readonly normal: ArxVector3
  readonly room: number
  /**
   * The part of the face, along its two axes, in the coordinates of the face.
   */
  readonly u0: number
  readonly u1: number
  readonly v0: number
  readonly v1: number
}

/**
 * The pieces of one plane of a level, and the signature of the boxes the plane was built from.
 *
 * @remarks
 * A plane with the same signature has the same pieces, so a build after an edit keeps the polygons of the plane instead
 * of computing it again (TODO 436). The signature is the faces of the boxes that reach the plane, with their bounds and
 * their definitions: an edit that moves one room changes the planes of that room only.
 */
export type SlicePlane = {
  readonly signature: string
  readonly pieces: readonly SlicePiece[]
}

/**
 * The surface of a level, and the pieces of every plane of it.
 */
export type SliceResult = {
  readonly pieces: readonly SlicePiece[]
  readonly planes: ReadonlyMap<string, SlicePlane>
}

/**
 * A rectangle of a plane, in the two axes of the plane.
 */
type Rectangle = {
  readonly p0: number
  readonly p1: number
  readonly q0: number
  readonly q1: number
}

/**
 * The place of a plane, by its key.
 */
type SlicePlanePlace = {
  readonly axis: SliceAxis
  readonly place: number
}

/**
 * A room or a cut of the source, for the tie-break and the signature of a plane.
 */
type SliceElement = {
  readonly room?: SliceRoom
  readonly cut?: SliceCut
  readonly order: number
}

/**
 * The boxes that reach a plane, and everything the pieces of the plane are read from.
 */
type SlicePlaneInput = {
  readonly axis: SliceAxis
  readonly place: number
  /**
   * Every room of the source, for the rooms a cut goes through.
   */
  readonly rooms: readonly SliceRoom[]
  /**
   * The rooms that reach the plane.
   */
  readonly roomsHere: readonly SliceRoom[]
  /**
   * The cuts that reach the plane.
   */
  readonly cutsHere: readonly SliceCut[]
  /**
   * The rooms and the cuts that reach the plane, in the order of the source.
   */
  readonly elements: readonly SliceElement[]
  /**
   * The rectangle of every box that reaches the plane.
   */
  readonly rectangles: ReadonlyMap<SliceRoom | SliceCut, Rectangle>
}

/**
 * A piece of a surface before its rectangle is read: the face it comes from, the room it belongs to, and the side of
 * the air.
 */
type SliceMark = {
  readonly face: SliceFace
  readonly room: number
  readonly down: boolean
}

/**
 * A rectangle of a plane in the coordinates of its two axes.
 */
type SliceRectangle = {
  readonly p0: number
  readonly p1: number
  readonly q0: number
  readonly q1: number
}

/**
 * A range of cells in one row or column of a plane.
 */
type SliceRange = {
  readonly from: number
  readonly to: number
}

/**
 * Rounds a place of a level to the precision of the grid.
 *
 * @param value The place to round.
 *
 * @returns The value, rounded.
 */
function roundOf(value: number): number {
  return Math.round(value * PLACE_PRECISION) / PLACE_PRECISION
}

/**
 * Reads the two sides of a box along an axis, rounded to the grid.
 *
 * @param bounds The box.
 * @param axis The axis to read.
 *
 * @returns The place of the two sides, the smaller first.
 */
function sidesOf(bounds: SliceBounds, axis: SliceAxis): { readonly min: number; readonly max: number } {
  if (axis === 'x') {
    return { min: roundOf(bounds.x0), max: roundOf(bounds.x1) }
  }

  if (axis === 'z') {
    return { min: roundOf(bounds.z0), max: roundOf(bounds.z1) }
  }

  return { min: roundOf(Math.min(bounds.yCeil, bounds.yFloor)), max: roundOf(Math.max(bounds.yCeil, bounds.yFloor)) }
}

/**
 * Reads the rectangle of a box on the plane of an axis.
 *
 * @param bounds The box.
 * @param axis The axis of the plane.
 *
 * @returns The rectangle, in the two axes of the plane.
 */
function rectangleOf(bounds: SliceBounds, axis: SliceAxis): Rectangle {
  const { p, q } = PLANE_AXES[axis]
  const first = sidesOf(bounds, p)
  const second = sidesOf(bounds, q)

  return { p0: first.min, p1: first.max, q0: second.min, q1: second.max }
}

/**
 * Tells whether a box reaches a plane of an axis.
 *
 * @param bounds The box.
 * @param axis The axis of the plane.
 * @param place The place of the plane.
 *
 * @returns True when the place is between the two sides of the box.
 */
function reachesOf(bounds: SliceBounds, axis: SliceAxis, place: number): boolean {
  const { min, max } = sidesOf(bounds, axis)

  return min <= place && place <= max
}

/**
 * Tells whether a box is on the `below` side of a plane.
 *
 * @remarks
 * The air of a room is inside its box, so a box whose largest side is the plane is below the plane, and one whose
 * smallest side is the plane is above it. A box that runs through the plane is on both sides.
 *
 * @param bounds The box.
 * @param axis The axis of the plane.
 * @param place The place of the plane.
 * @param below True for the side of the smaller coordinates.
 *
 * @returns True when the box is on that side.
 */
function atSideOf(bounds: SliceBounds, axis: SliceAxis, place: number, below: boolean): boolean {
  const { min, max } = sidesOf(bounds, axis)

  if (below) {
    return min < place && place <= max
  }

  return min <= place && place < max
}

/**
 * Tells whether a rectangle covers a cell of the grid.
 *
 * @param rectangle The rectangle of a box on the plane.
 * @param cell The cell of the grid to test.
 *
 * @returns True when the cell is inside the rectangle.
 */
function coversOf(rectangle: Rectangle, cell: Rectangle): boolean {
  return rectangle.p0 <= cell.p0 && cell.p1 <= rectangle.p1 && rectangle.q0 <= cell.q0 && cell.q1 <= rectangle.q1
}

/**
 * Reads the place of a point of a plane in the space of the level.
 *
 * @param axis The axis of the plane.
 * @param place The place of the plane.
 * @param p The first axis of the plane.
 * @param q The second axis of the plane.
 *
 * @returns The point, in the coordinates of the level.
 */
function pointOf(axis: SliceAxis, place: number, p: number, q: number): ArxVector3 {
  if (axis === 'x') {
    return { x: place, y: q, z: p }
  }

  if (axis === 'y') {
    return { x: p, y: place, z: q }
  }

  return { x: p, y: q, z: place }
}

/**
 * Reads the coordinate of a point along an axis of a face.
 *
 * @param point The place to read in the level.
 * @param origin The place the face counts from.
 * @param axis Which way the coordinate counts.
 *
 * @returns The coordinate, in the units of the level.
 */
function alongOf(point: ArxVector3, origin: ArxVector3, axis: ArxVector3): number {
  const x = (point.x - origin.x) * axis.x
  const y = (point.y - origin.y) * axis.y
  const z = (point.z - origin.z) * axis.z

  return x + y + z
}

/**
 * Reads the normal of a surface that points into the air of a plane.
 *
 * @param axis The axis of the plane.
 * @param down Whether the air is on the side of the smaller coordinates.
 *
 * @returns The normal, which points into the air.
 */
function normalOf(axis: SliceAxis, down: boolean): ArxVector3 {
  let sign = 1

  if (down) {
    sign = -1
  }

  if (axis === 'x') {
    return { x: sign, y: 0, z: 0 }
  }

  if (axis === 'y') {
    return { x: 0, y: sign, z: 0 }
  }

  return { x: 0, y: 0, z: sign }
}

/**
 * Tells whether two marks are the same piece of a plane.
 *
 * @param one The mark of one cell.
 * @param other The mark of the other cell.
 *
 * @returns True when they come from the same face, the same room and the same side of the air.
 */
function sameMarkOf(one: SliceMark | undefined, other: SliceMark | undefined): boolean {
  if (one === undefined || other === undefined) {
    return false
  }

  return one.face === other.face && one.room === other.room && one.down === other.down
}

/**
 * Reads the two coordinates of a rectangle of a plane in the space of a face.
 *
 * @param face The face of the piece.
 * @param axis The axis of the plane.
 * @param place The place of the plane.
 * @param rectangle The rectangle of the plane.
 *
 * @returns The part of the face, along its two axes.
 */
function partOfFace(
  face: SliceFace,
  axis: SliceAxis,
  place: number,
  rectangle: SliceRectangle,
): { readonly u0: number; readonly u1: number; readonly v0: number; readonly v1: number } {
  const one = pointOf(axis, place, rectangle.p0, rectangle.q0)
  const other = pointOf(axis, place, rectangle.p1, rectangle.q1)
  const uOne = alongOf(one, face.corner, face.uAxis)
  const uOther = alongOf(other, face.corner, face.uAxis)
  const vOne = alongOf(one, face.corner, face.vAxis)
  const vOther = alongOf(other, face.corner, face.vAxis)

  return {
    u0: Math.min(uOne, uOther),
    u1: Math.max(uOne, uOther),
    v0: Math.min(vOne, vOther),
    v1: Math.max(vOne, vOther),
  }
}

/**
 * Tells whether a cut takes the air of a cell on one side of a plane.
 *
 * @remarks
 * The cut takes the air of the rooms it goes through, and only of those: a box the source did not name that has no
 * closed volume is not cut, so the cut does nothing where it leaves the rooms of the source. The cell has to be inside
 * one of those rooms on the side of the cut.
 *
 * @param plane The plane and the boxes that reach it.
 * @param cut The cut whose material may take the air of the cell.
 * @param cell The cell to read.
 * @param below True for the side of the smaller coordinates.
 *
 * @returns True when the cut takes the air of the cell on that side.
 */
function cutTakesOf(plane: SlicePlaneInput, cut: SliceCut, cell: Rectangle, below: boolean): boolean {
  const { axis, place, rooms } = plane

  for (const at of cut.through) {
    const room = rooms[at]

    if (room === undefined) {
      continue
    }

    if (!atSideOf(room.bounds, axis, place, below)) {
      continue
    }

    if (coversOf(rectangleOf(room.bounds, axis), cell)) {
      return true
    }
  }

  return false
}

/**
 * Tells whether a cell of a plane is the air of the level on one side of it.
 *
 * @param plane The plane and the boxes that reach it.
 * @param cell The cell to read.
 * @param below True for the side of the smaller coordinates.
 *
 * @returns True when the cell is the air of a room, and no cut takes it.
 */
function airOf(plane: SlicePlaneInput, cell: Rectangle, below: boolean): boolean {
  const { axis, place, roomsHere, cutsHere, rectangles } = plane
  let air = false

  for (const room of roomsHere) {
    const rectangle = rectangles.get(room)

    if (rectangle !== undefined && coversOf(rectangle, cell) && atSideOf(room.bounds, axis, place, below)) {
      air = true

      break
    }
  }

  if (!air) {
    return false
  }

  for (const cut of cutsHere) {
    const rectangle = rectangles.get(cut)

    if (rectangle === undefined || !coversOf(rectangle, cell) || !atSideOf(cut.bounds, axis, place, below)) {
      continue
    }

    if (cutTakesOf(plane, cut, cell, below)) {
      return false
    }
  }

  return true
}

/**
 * Reads the room the air of a cell belongs to, among the rooms a cut goes through.
 *
 * @param plane The plane and the boxes that reach it.
 * @param cut The cut whose material may take the air of the cell.
 * @param cell The cell to read.
 * @param below True for the side of the smaller coordinates.
 *
 * @returns The number of the room, or `undefined` when none of the rooms covers the cell.
 */
function roomOfAirOf(plane: SlicePlaneInput, cut: SliceCut, cell: Rectangle, below: boolean): number | undefined {
  const { axis, place, rooms } = plane

  for (const at of cut.through) {
    const room = rooms[at]

    if (room === undefined || !atSideOf(room.bounds, axis, place, below)) {
      continue
    }

    if (coversOf(rectangleOf(room.bounds, axis), cell)) {
      return room.room
    }
  }

  return undefined
}

/**
 * Reads the face of a cell of a plane, and the room its polygon takes.
 *
 * @remarks
 * A cell whose air is below the plane is the surface of a face that closes a box from below and is drawn, or of a cut
 * whose air it takes; the first one in the order of the source wins. The room of a face of a room is its own; the room
 * of a face of a cut is the room the cut took the air from, which is the room the plug stands in.
 *
 * @param plane The plane and the boxes that reach it.
 * @param cell The cell to read.
 * @param down True when the air is on the side of the smaller coordinates.
 *
 * @returns The mark of the cell, or `undefined` when no drawn face covers it.
 */
function markOf(plane: SlicePlaneInput, cell: Rectangle, down: boolean): SliceMark | undefined {
  const { axis, place, elements, rectangles } = plane

  for (const element of elements) {
    if (element.room !== undefined) {
      const sides = sidesOf(element.room.bounds, axis)
      let wanted = sides.min
      let side: 'min' | 'max' = 'min'

      if (down) {
        wanted = sides.max
        side = 'max'
      }

      const rectangle = rectangles.get(element.room)
      const face = element.room.faces.find((candidate) => {
        return candidate.axis === axis && candidate.side === side
      })

      if (wanted !== place) {
        continue
      }

      if (rectangle === undefined || face === undefined) {
        continue
      }

      if (!coversOf(rectangle, cell) || !face.drawn) {
        continue
      }

      return { face, room: face.room, down }
    }

    if (element.cut === undefined) {
      continue
    }

    const { cut } = element
    const sides = sidesOf(cut.bounds, axis)
    let wanted = sides.max
    let side: 'min' | 'max' = 'max'

    if (down) {
      wanted = sides.min
      side = 'min'
    }

    const rectangle = rectangles.get(cut)
    const face = cut.faces.find((candidate) => {
      return candidate.axis === axis && candidate.side === side
    })

    if (wanted !== place) {
      continue
    }

    if (rectangle === undefined || face === undefined) {
      continue
    }

    if (!coversOf(rectangle, cell) || !face.drawn) {
      continue
    }

    // the cut is the material on the side the air is not on: the air of the cell is below, and the cut is above it
    if (!cutTakesOf(plane, cut, cell, !down)) {
      continue
    }

    const room = roomOfAirOf(plane, cut, cell, down)

    return { face, room: room ?? cut.room, down }
  }

  return undefined
}

/**
 * Reads the coordinates of the grid of a plane.
 *
 * @param rectangles The rectangles of the boxes of the plane.
 * @param axis The axis of the grid: `p` or `q`.
 *
 * @returns The coordinates, from the smallest, without a repeat.
 */
function coordinatesOf(rectangles: ReadonlyMap<SliceRoom | SliceCut, Rectangle>, axis: 'p' | 'q'): number[] {
  const values = new Set<number>()

  for (const rectangle of rectangles.values()) {
    if (axis === 'p') {
      values.add(rectangle.p0)
      values.add(rectangle.p1)
    } else {
      values.add(rectangle.q0)
      values.add(rectangle.q1)
    }
  }

  return [...values].toSorted((one, other) => {
    return one - other
  })
}

/**
 * Reads the piece of every cell of the grid of a plane.
 *
 * @remarks
 * A cell is the air of the rooms that cover it on the side of the smaller coordinates of the plane, on the side of the
 * larger ones, or on both. The cuts take the air away from the rooms they go through, so the air of a side is the rooms
 * minus the cuts there. A cell whose two sides both hold air, or both do not, is not a surface.
 *
 * @param plane The plane and the boxes that reach it.
 * @param ps The coordinates of the grid along the first axis.
 * @param qs The coordinates of the grid along the second axis.
 *
 * @returns The mark of every cell, by the index of its row and its column.
 */
function marksOfPlane(
  plane: SlicePlaneInput,
  ps: readonly number[],
  qs: readonly number[],
): Array<Array<SliceMark | undefined>> {
  const marks: Array<Array<SliceMark | undefined>> = []

  for (let qi = 0; qi < qs.length - 1; qi = qi + 1) {
    const row: Array<SliceMark | undefined> = []

    for (let pi = 0; pi < ps.length - 1; pi = pi + 1) {
      const cell = { p0: ps[pi] ?? 0, p1: ps[pi + 1] ?? 0, q0: qs[qi] ?? 0, q1: qs[qi + 1] ?? 0 }
      const below = airOf(plane, cell, true)
      const above = airOf(plane, cell, false)

      if (below === above) {
        row.push(undefined)

        continue
      }

      row.push(markOf(plane, cell, below))
    }

    marks.push(row)
  }

  return marks
}

/**
 * Tells whether a row of the grid is the piece of a rectangle that is being grown.
 *
 * @param row The marks of the row.
 * @param mark The piece the rectangle is made of.
 * @param range The cells of the rectangle in the row.
 * @param used The cells the pieces took.
 *
 * @returns True when the row is the same piece, and every cell of it is free.
 */
function rowOfMarkOf(
  row: ReadonlyArray<SliceMark | undefined> | undefined,
  mark: SliceMark,
  range: SliceRange,
  used: readonly boolean[] | undefined,
): boolean {
  if (row === undefined || used === undefined) {
    return false
  }

  for (let at = range.from; at < range.to; at = at + 1) {
    if ((used[at] ?? false) || !sameMarkOf(row[at], mark)) {
      return false
    }
  }

  return true
}

/**
 * Reads the pieces of one plane of a level.
 *
 * @remarks
 * The plane is cut into the grid of the rectangles of the boxes that reach it. The cells of one face that stand next to
 * each other are merged into the largest rectangles the grid allows, so the level gets a few quads.
 *
 * @param plane The plane and the boxes that reach it.
 * @param ps The coordinates of the grid along the first axis.
 * @param qs The coordinates of the grid along the second axis.
 *
 * @returns The rectangles of the surface on that plane.
 */
function piecesOfPlane(plane: SlicePlaneInput, ps: readonly number[], qs: readonly number[]): SlicePiece[] {
  const { axis, place } = plane
  const marks = marksOfPlane(plane, ps, qs)
  const pieces: SlicePiece[] = []
  const used = marks.map((row) => {
    return row.map(() => {
      return false
    })
  })

  /**
   * Reads the mark of a free cell.
   *
   * @param qi The row of the cell.
   * @param pi The column of the cell.
   *
   * @returns The mark, or `undefined` when the cell is outside the grid or already used.
   */
  function freeMarkAt(qi: number, pi: number): SliceMark | undefined {
    const mark = marks[qi]?.[pi]

    if (mark === undefined || (used[qi]?.[pi] ?? false)) {
      return undefined
    }

    return mark
  }

  /**
   * Reads the end of the rectangle along the first axis.
   *
   * @param qi The row of the rectangle.
   * @param pi The start of the rectangle.
   * @param mark The mark of the rectangle.
   *
   * @returns The cell after the last one of the rectangle.
   */
  function pEndOf(qi: number, pi: number, mark: SliceMark): number {
    let end = pi + 1

    while (end < ps.length - 1 && !(used[qi]?.[end] ?? false) && sameMarkOf(marks[qi]?.[end], mark)) {
      end = end + 1
    }

    return end
  }

  /**
   * Reads the end of the rectangle along the second axis.
   *
   * @param qi The row of the rectangle.
   * @param pi The start of the rectangle.
   * @param pEnd The cell after the last one along the first axis.
   * @param mark The mark of the rectangle.
   *
   * @returns The row after the last one of the rectangle.
   */
  function qEndOf(qi: number, pi: number, pEnd: number, mark: SliceMark): number {
    let end = qi + 1

    while (end < qs.length - 1 && rowOfMarkOf(marks[end], mark, { from: pi, to: pEnd }, used[end])) {
      end = end + 1
    }

    return end
  }

  /**
   * Marks the cells of a rectangle as used.
   *
   * @param qi The row of the rectangle.
   * @param pi The start of the rectangle.
   * @param pEnd The cell after the last one along the first axis.
   * @param qEnd The row after the last one along the second axis.
   */
  function markUsed(qi: number, pi: number, pEnd: number, qEnd: number): void {
    for (let q = qi; q < qEnd; q = q + 1) {
      for (let p = pi; p < pEnd; p = p + 1) {
        const row = used[q]

        if (row !== undefined) {
          row[p] = true
        }
      }
    }
  }

  for (let qi = 0; qi < qs.length - 1; qi = qi + 1) {
    for (let pi = 0; pi < ps.length - 1; pi = pi + 1) {
      const mark = freeMarkAt(qi, pi)

      if (mark === undefined) {
        continue
      }

      const pEnd = pEndOf(qi, pi, mark)
      const qEnd = qEndOf(qi, pi, pEnd, mark)

      markUsed(qi, pi, pEnd, qEnd)

      const part = partOfFace(mark.face, axis, place, {
        p0: ps[pi] ?? 0,
        p1: ps[pEnd] ?? 0,
        q0: qs[qi] ?? 0,
        q1: qs[qEnd] ?? 0,
      })

      pieces.push({
        face: mark.face,
        normal: normalOf(axis, mark.down),
        room: mark.room,
        ...part,
      })
    }
  }

  return pieces
}

/**
 * Collects the planes a box has faces on.
 *
 * @param places The planes read so far, by their key.
 * @param bounds The box.
 */
function collectPlacesOf(places: Map<string, SlicePlanePlace>, bounds: SliceBounds): void {
  for (const axis of ['x', 'y', 'z'] as const) {
    const { min, max } = sidesOf(bounds, axis)

    places.set(`${axis}@${min}`, { axis, place: min })
    places.set(`${axis}@${max}`, { axis, place: max })
  }
}

/**
 * Reads the signature of the boxes of a plane.
 *
 * @remarks
 * The signature is the faces of the boxes that reach the plane, in the order of the source: the bounds, the number and
 * the definition of every one of them, and the rooms a cut goes through. A plane with the same signature builds the same
 * pieces.
 *
 * @param elements The rooms and the cuts of the plane, in the order of the source.
 * @param rooms Every room of the source, for the rooms of a cut.
 *
 * @returns The text a plane compares to keep its pieces.
 */
function signatureOf(elements: readonly SliceElement[], rooms: readonly SliceRoom[]): string {
  const parts: string[] = []

  for (const element of elements) {
    if (element.room !== undefined) {
      parts.push(`r${element.order}:${element.room.signature}`)

      continue
    }

    if (element.cut !== undefined) {
      const through = element.cut.through.map((at) => {
        return rooms[at]?.signature ?? '-'
      })

      parts.push(`c${element.order}:${element.cut.signature}:${through.join(',')}`)
    }
  }

  return parts.join('|')
}

/**
 * Builds the surface of the rooms of a source, with the cuts of it.
 *
 * @remarks
 * The air of the level is the union of the rooms minus the union of the cuts, and the surface is the boundary of that
 * shape. Every surface lies on a face of a box, so the boundary is read plane by plane: on the plane of a face, the two
 * sides of it are the air of the rooms that reach the plane (minus the cuts), and the surface is the **symmetric
 * difference** of the two sides. A piece is a rectangle of that difference; its face is the first drawn face of the
 * source that covers it (the tie-break of the owner, 2026-12-09), and a piece without one is not a surface (a face the
 * definition leaves out).
 *
 * A plane with the signature of the build before it takes the pieces of that build (`previous`), which is what makes an
 * edit at the end of a source cheap (TODO 436).
 *
 * @param rooms The rooms of the source, in its order.
 * @param cuts The cuts of the source, in its order.
 * @param previous The pieces of the planes of the build before the edit, when the build can keep some of them.
 *
 * @returns The pieces of the surface, and the pieces of every plane.
 */
export function sliceRoomsOf(
  rooms: readonly SliceRoom[],
  cuts: readonly SliceCut[],
  previous?: ReadonlyMap<string, SlicePlane>,
): SliceResult {
  const places = new Map<string, SlicePlanePlace>()
  const pieces: SlicePiece[] = []
  const planes = new Map<string, SlicePlane>()

  for (const room of rooms) {
    collectPlacesOf(places, room.bounds)
  }

  for (const cut of cuts) {
    collectPlacesOf(places, cut.bounds)
  }

  for (const { axis, place } of places.values()) {
    const key = `${axis}@${place}`
    const roomsHere = rooms.filter((room) => {
      return reachesOf(room.bounds, axis, place)
    })
    const cutsHere = cuts.filter((cut) => {
      return reachesOf(cut.bounds, axis, place)
    })
    const elements: SliceElement[] = [
      ...roomsHere.map((room) => {
        return { room, order: room.order }
      }),
      ...cutsHere.map((cut) => {
        return { cut, order: cut.order }
      }),
    ].toSorted((one, other) => {
      return one.order - other.order
    })
    const signature = signatureOf(elements, rooms)
    const kept = previous?.get(key)

    if (kept?.signature === signature) {
      planes.set(key, kept)

      for (const piece of kept.pieces) {
        pieces.push(piece)
      }

      continue
    }

    const rectangles = new Map<SliceRoom | SliceCut, Rectangle>()

    for (const room of roomsHere) {
      rectangles.set(room, rectangleOf(room.bounds, axis))
    }

    for (const cut of cutsHere) {
      rectangles.set(cut, rectangleOf(cut.bounds, axis))
    }

    const ps = coordinatesOf(rectangles, 'p')
    const qs = coordinatesOf(rectangles, 'q')
    let planePieces: SlicePiece[] = []

    if (ps.length >= 2 && qs.length >= 2) {
      planePieces = piecesOfPlane({ axis, place, rooms, roomsHere, cutsHere, elements, rectangles }, ps, qs)
    }

    planes.set(key, { signature, pieces: planePieces })

    for (const piece of planePieces) {
      pieces.push(piece)
    }
  }

  return { pieces, planes }
}
