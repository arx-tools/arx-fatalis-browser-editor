import { BufferAttribute, BufferGeometry, Color, Mesh, MeshLambertMaterial, SRGBColorSpace, type HSL } from 'three'
import type { ReadonlyArxMap } from '../../../types/readonly.ts'
import { ROOM_COLORS, roomColoringForLevel, roomIdsOf, type RoomColoring } from '../../../../generator/rooms.ts'

/**
 * The color of a face whose room has no color: a room id that is not in the coloring (a polygon with no room, or
 * one the level does not know).
 *
 * @remarks
 * The gray is deliberately outside the palette: a face the map can not place is a data problem, and it should not read
 * as a room.
 */
const UNASSIGNED_COLOR = '#9a9a9a'

/**
 * How many numbers one vertex color holds.
 */
const COLOR_ITEM_SIZE = 3

/**
 * How many vertices one triangle of the geometry owns.
 *
 * @remarks
 * The geometry is not indexed from the point of view of the vertex buffers: every triangle has its own three vertices,
 * so the triangle of a vertex is `floor(vertex / 3)`, the same index the picking uses.
 */
export const VERTICES_PER_TRIANGLE = 3

/**
 * How much of its color a room keeps while the map does not highlight it.
 *
 * @remarks
 * The map is dark by default: the rooms the author works with (the selection, the hover, the room of the crosshair) are
 * at full color, and everything else is dimmed, so the eye goes to them. The value is a dim, not a hide: the shape of
 * the level stays readable around the lit rooms.
 */
const DIMMED = 0.35

/**
 * How much of the step between the dimmed color and the full one the **rename** of a room adds to its state.
 *
 * @remarks
 * The owner's rule (2026-12-04, in HSV in the GIMP; the editor reads the same step in HSL): the color of a room being
 * renamed is the color of its state — the dimmed one, the hover or the pick — plus **half** of the difference between the
 * dimmed and the hover color, so the rename reads over the state it is in and under the next one: the default room turns
 * a step toward the hover, and the hovered one a step further.
 */
const RENAME_STEP = 0.5

/**
 * The step between the dimmed color of a room and its full one that a **picked** room takes on top of the hover.
 *
 * @remarks
 * The picked rooms read with the color of the hover plus the difference between the dimmed color and the full one once
 * more, which brightens them toward the saturation of the palette (the owner's rule: "az alap default szín és a hover
 * szín közti különbség még egyszer alkalmazva").
 */
const ACTIVE_STEP = 1

/**
 * The room map of a level, as a mesh a view can draw.
 *
 * @remarks
 * It is the first piece of the room editing feature: it **shows** the rooms of the level and changes nothing. The mesh
 * owns a **copy** of the positions of the level (the room colors are its own `color` attribute), so the palette of the
 * level (the `color` of the level's geometry, painted by the bake) stays untouched and the textured level keeps its
 * light; the material is flat (a color per vertex, no texture), so the map reads as the rooms of the level and not as
 * its art.
 */
export type RoomOverlay = {
  /**
   * The mesh to put into the scene of a view.
   *
   * @remarks
   * It draws with the colors of {@link RoomOverlay.coloring} while it is visible; a view hides the textured level
   * while it shows this one.
   */
  readonly mesh: Mesh
  /**
   * The coloring the colors were written from.
   */
  readonly coloring: RoomColoring
  /**
   * The position attribute of the level the map copied, or `undefined` when it has not painted yet.
   *
   * @remarks
   * The map owns a copy of the buffers, so a level that moves has to be copied again: `refillGeometry` builds new
   * attributes on every edit, so a different attribute than this one means the map is stale.
   */
  readonly painted: PositionSnapshot | undefined
  /**
   * Colors the rooms again from the level, and writes the colors into the geometry.
   *
   * @remarks
   * An edit (a delete) rebuilds the geometry: the vertex buffers change, and the color attribute has to follow. The
   * room graph also changes when a portal does, and the coloring is read again with it.
   *
   * @param map The level to read.
   */
  readonly repaint: (map: ReadonlyArxMap) => void
  /**
   * Picks the rooms the map keeps at full color, or clears the highlight.
   *
   * @remarks
   * The rooms of the pointer and of the crosshair keep their color; the picked rooms take the stronger color of
   * {@link RoomOverlay.setActive}, and everything else is dimmed. The colors of the rooms are read again here: the rooms
   * of the faces can change without a repaint (the replay of the stored steps), and a highlight written from the coloring
   * before that would leave the new rooms gray.
   *
   * @param rooms The rooms to show at full color; an empty set dims every room.
   */
  readonly setHighlight: (rooms: ReadonlySet<number>) => void
  /**
   * Picks the rooms the map shows with the stronger color: the ones the author selected.
   *
   * @remarks
   * The active color is the step of {@link ACTIVE_STEP} above the full one, so a picked room reads over the room under
   * the pointer (2026-12-04, the owner). A room in both sets is active: the pick wins.
   *
   * @param rooms The rooms to show with the active color.
   */
  readonly setActive: (rooms: ReadonlySet<number>) => void
  /**
   * Marks the room whose name is being typed, or clears it.
   *
   * @remarks
   * The color of the room takes the step of {@link RENAME_STEP} over the state it is in: the dimmed room reads a step
   * toward its hover, and the room under the pointer a step further. The map writes the colors again here, so the rename
   * reads on the map without a pick or a hover to change the sets.
   *
   * @param room The room being renamed, or `undefined` when the field is closed.
   */
  readonly setRenaming: (room: number | undefined) => void
  /**
   * Frees the material and the geometry of the overlay.
   *
   * @remarks
   * The geometry is the overlay's own copy: the geometry of the level is not touched by it.
   */
  readonly dispose: () => void
}

/**
 * The rooms the room map paints with a color of their own.
 */
export type RoomHighlight = {
  /**
   * The rooms of the pointer and of the crosshair, which keep their full color.
   */
  readonly hover: ReadonlySet<number>
  /**
   * The rooms of the selection, which take the stronger color.
   */
  readonly active: ReadonlySet<number>
  /**
   * The room whose name is being typed, when there is one.
   */
  readonly rename: number | undefined
}

/**
 * The color of one room of the palette in every state the map reads it in.
 */
export type RoomColorStates = {
  /**
   * The color of a room away from the author.
   */
  readonly dimmed: Color
  /**
   * The color of the room under the pointer and of the crosshair.
   */
  readonly hover: Color
  /**
   * The color of a picked room: the hover a step of {@link ACTIVE_STEP} further.
   */
  readonly active: Color
  /**
   * The color of a room being renamed, over its dimmed color.
   */
  readonly renameDimmed: Color
  /**
   * The color of a room being renamed, over its hover color.
   */
  readonly renameHover: Color
  /**
   * The color of a room being renamed, over its picked color.
   */
  readonly renameActive: Color
}

/**
 * Clamps a number into a range.
 *
 * @param value The number to clamp.
 * @param min The lowest value it may take.
 * @param max The highest value it may take.
 *
 * @returns The number, inside the range.
 */
function clamped(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/**
 * The difference between two colors of the palette, in the three channels of HSL.
 */
type HslStep = {
  /**
   * The difference of the hue, wrapped to the short way around the circle.
   */
  readonly h: number
  /**
   * The difference of the lightness.
   */
  readonly l: number
  /**
   * The difference of the saturation.
   */
  readonly s: number
}

/**
 * Reads the step between two colors of the palette, in HSL of the sRGB space.
 *
 * @remarks
 * The owner measured the states in HSV (the GIMP has no HSL): the step is the difference of the three channels, and the
 * two families of channels read the same distance between two colors of the palette — the hue is the same in both, the
 * saturation and the lightness are two reads of the same distance. The hue takes the short way around the circle.
 *
 * @param from The state the step starts from.
 * @param to The state the step ends at.
 *
 * @returns The difference of the three channels, the hue wrapped to the short way.
 */
function hslStepOf(from: HSL, to: HSL): HslStep {
  const rawHue = to.h - from.h

  return { h: rawHue - Math.round(rawHue), l: to.l - from.l, s: to.s - from.s }
}

/**
 * Reads a color of the palette in one state of the map.
 *
 * @param from The color of the state the room is in.
 * @param step The difference between the dimmed color and the full one.
 * @param amount How much of the step to add: half of it for the rename, a whole one for the pick.
 *
 * @returns The color of the state, as the vertex buffer reads it.
 */
function steppedColorOf(from: Color, step: HslStep, amount: number): Color {
  const hsl = from.getHSL({ h: 0, l: 0, s: 0 }, SRGBColorSpace)
  const hueStep = step.h * amount
  const saturationStep = step.s * amount
  const lightnessStep = step.l * amount
  const hue = (hsl.h + hueStep + 1) % 1
  const saturation = clamped(hsl.s + saturationStep, 0, 1)
  const lightness = clamped(hsl.l + lightnessStep, 0, 1)

  return new Color().setHSL(hue, saturation, lightness, SRGBColorSpace)
}

/**
 * Reads the color of a room of the palette in every state of the map.
 *
 * @param hex The color the palette gives the room, the way the generator writes it (`#6b7937`).
 *
 * @returns The color of the room in the five states the map paints.
 */
export function colorStatesOf(hex: string): RoomColorStates {
  const hover = new Color(hex)
  const dimmed = hover.clone().multiplyScalar(DIMMED)
  const hoverHsl = hover.getHSL({ h: 0, s: 0, l: 0 }, SRGBColorSpace)
  const dimmedHsl = dimmed.getHSL({ h: 0, s: 0, l: 0 }, SRGBColorSpace)
  const step = hslStepOf(dimmedHsl, hoverHsl)

  return {
    active: steppedColorOf(hover, step, ACTIVE_STEP),
    dimmed,
    hover,
    renameActive: steppedColorOf(hover, step, ACTIVE_STEP + RENAME_STEP),
    renameDimmed: steppedColorOf(dimmed, step, RENAME_STEP),
    renameHover: steppedColorOf(hover, step, RENAME_STEP),
  }
}

/**
 * The color of one room of the palette in every state, read once for all the room maps.
 *
 * @remarks
 * The colors of a palette entry do not change: the HSL steps and the allocations of the map were on the way of every
 * highlight of the room view (2026-12-14, the owner: a room switch had a lag)
 */
const ROOM_PALETTE: readonly RoomColorStates[] = ROOM_COLORS.map((hex): RoomColorStates => {
  return colorStatesOf(hex)
})

/**
 * The color of the faces the level has no room for, in the two states they read in.
 */
const UNASSIGNED = new Color(UNASSIGNED_COLOR)

/**
 * The dimmed color of the faces the level has no room for.
 */
const DIMMED_UNASSIGNED = UNASSIGNED.clone().multiplyScalar(DIMMED)

/**
 * The state a room of the map reads in.
 */
export type RoomState = 'active' | 'dimmed' | 'hover'

/**
 * Reads the state of a room of the map: the pick wins over the hover, and the hover over the dim.
 *
 * @param lit The rooms of the map.
 * @param room The room of the face, or `undefined` for a face without one.
 *
 * @returns The state the room paints in.
 */
export function stateOf(lit: RoomHighlight, room: number | undefined): RoomState {
  if (room === undefined) {
    return 'dimmed'
  }

  if (lit.active.has(room)) {
    return 'active'
  }

  if (lit.hover.has(room)) {
    return 'hover'
  }

  return 'dimmed'
}

/**
 * Reads the color of a room of the palette in a state, with the step of a rename when the room is being named.
 *
 * @param states The color of the room in every state.
 * @param state The state of the room.
 * @param rename Whether the room is being renamed.
 *
 * @returns The color of the vertex.
 */
export function colorOfState(states: RoomColorStates, state: RoomState, rename: boolean): Color {
  if (rename) {
    if (state === 'active') {
      return states.renameActive
    }

    if (state === 'hover') {
      return states.renameHover
    }

    return states.renameDimmed
  }

  if (state === 'active') {
    return states.active
  }

  if (state === 'hover') {
    return states.hover
  }

  return states.dimmed
}

/**
 * Reads a signature of the rooms of the faces of a level, which tells whether the colors of the map are stale.
 *
 * @remarks
 * The colors of a room come from the rooms of the level, so a write of the rooms (the replay of the steps) changes the
 * map without a repaint of the geometry. The signature is what the map reads instead of the coloring of every room on
 * every highlight (the coloring was read again on every hover of the room view, 2026-12-14).
 *
 * @param map The level to read.
 *
 * @returns A signature of the rooms of the faces, in the order of the polygons.
 */
function roomsSignatureOf(map: ReadonlyArxMap): string {
  let hash = 0
  let count = 0

  for (const polygon of map.polygons) {
    hash = Math.imul(hash, 31) + polygon.room + 1
    count = count + 1
  }

  return `${count}:${hash}`
}

/**
 * The position buffer of a level, as the decision of a repaint reads it.
 *
 * @remarks
 * Two shapes of change: an insert or a delete **replaces** the attribute (`refillGeometry` builds a new one), and a
 * translate, a rotation or a scale writes **into** it (`needsUpdate` moves its `version` on). The buffer the map copied
 * is stale in both cases, so the decision reads the attribute and its version together.
 */
export type PositionSnapshot = {
  readonly attribute: BufferAttribute
  readonly version: number
}

/**
 * What the decision of a repaint of the room map reads.
 */
export type RoomRepaintState = {
  /**
   * The position buffer of the level, as it is now.
   */
  readonly level: PositionSnapshot | undefined
  /**
   * The position buffer the map copied, or `undefined` when it has not painted yet.
   */
  readonly painted: PositionSnapshot | undefined
  /**
   * The revision of the rooms the colors were written from.
   */
  readonly paintedRevision: number
  /**
   * The revision of the rooms the level has now.
   */
  readonly revision: number
}

/**
 * Reads the position buffer of a level.
 *
 * @param map The level to read.
 *
 * @returns The attribute and its version, or `undefined` when the level has no geometry.
 */
export function positionSnapshotOf(map: ReadonlyArxMap): PositionSnapshot | undefined {
  const attribute = map.solidMeshes[0]?.geometry.getAttribute('position')

  // the level builds its geometry, so the position is a plain buffer: an interleaved one has no version to tell a
  // write in place, and a snapshot the decision can not trust is no snapshot (the map paints again)
  if (!(attribute instanceof BufferAttribute)) {
    return undefined
  }

  return { attribute, version: attribute.version }
}

/**
 * Tells whether the map copied the buffer the level has now.
 *
 * @param level The position buffer of the level, as it is now.
 * @param painted The snapshot the map painted the colors from.
 *
 * @returns True when both are the same attribute at the same version.
 */
function isSameBuffer(level: PositionSnapshot | undefined, painted: PositionSnapshot | undefined): boolean {
  if (level === undefined || painted === undefined) {
    return false
  }

  return level.attribute === painted.attribute && level.version === painted.version
}

/**
 * Whether the colors of the room map have to be written again.
 *
 * @remarks
 * Two things make the colors stale: an edit that rebuilds the geometry (a delete, an insert, a translate: `refillGeometry`
 * builds **new** attributes, so the attribute the map copied is not the one of the level any more), and a write of the
 * rooms of the faces (a move into a room the map has not colored yet: the buffers stay the same, so only the revision of
 * the rooms tells it, 2026-11-15).
 *
 * @param state The buffers of the geometry and the two revisions.
 *
 * @returns True when the map has to be painted again.
 */
export function roomsNeedRepaint(state: RoomRepaintState): boolean {
  return !isSameBuffer(state.level, state.painted) || state.paintedRevision !== state.revision
}

/**
 * Reads the color of the rooms of a level.
 *
 * @param map The level to read.
 *
 * @returns The color of every room the level has a face in.
 */
export function coloringOfLevel(map: ReadonlyArxMap): RoomColoring {
  return roomColoringForLevel(
    roomIdsOf(
      map.polygons.map((polygon) => {
        return polygon.room
      }),
    ),
  )
}

/**
 * Builds the room map of a level.
 *
 * @param map The level to color.
 *
 * @returns The overlay, ready to be put into a scene.
 */
export function createRoomOverlay(map: ReadonlyArxMap): RoomOverlay {
  // the geometry of the overlay is its own: it copies the positions of the level, and the room colors are its `color`
  // attribute. The level's geometry keeps its own `color` (the palette of the baked light), which the textured level
  // draws with, so the room map never writes over the light
  const geometry = new BufferGeometry()
  const material = new MeshLambertMaterial({ vertexColors: true })
  const mesh = new Mesh(geometry, material)

  // the name the scene reads the room map of a level by: a layer of another level that stayed in the scene shows in it
  // (2026-12-14, the owner: a map switch left the room map of the level before it)
  mesh.name = 'room-map'
  mesh.visible = false

  let coloring: RoomColoring = { colors: new Map(), colorCount: 0 }
  let painted: PositionSnapshot | undefined
  let level = map
  const lit: { active: ReadonlySet<number>; hover: ReadonlySet<number>; rename: number | undefined } = {
    active: new Set(),
    hover: new Set(),
    rename: undefined,
  }
  let signature = ''

  /**
   * The triangles of every room of the level, which a highlight writes without the rest of the level.
   */
  let roomTriangles = new Map<number, number[]>()

  /**
   * The buffer of the colors of the vertices, and the attribute that shows it.
   */
  let colors: Float32Array | undefined
  let colorAttribute: BufferAttribute | undefined

  /**
   * Reads the color of a room of the level in its state of the moment.
   *
   * @param room The room of the face.
   *
   * @returns The color of the vertices of the room.
   */
  function colorOfRoom(room: number | undefined): Color {
    const state = stateOf(lit, room)
    let base = UNASSIGNED

    if (state === 'dimmed') {
      base = DIMMED_UNASSIGNED
    }

    if (room === undefined) {
      return base
    }

    const colorIndex = coloring.colors.get(room)

    if (colorIndex === undefined) {
      return base
    }

    return colorOfState(ROOM_PALETTE[colorIndex % ROOM_PALETTE.length], state, lit.rename === room)
  }

  /**
   * Writes the color of a vertex into the buffer of the colors.
   *
   * @param vertex The index of the vertex.
   * @param color The value of the three channels of the vertex.
   */
  function writeVertexOf(vertex: number, color: Color): void {
    if (colors === undefined) {
      return
    }

    const offset = vertex * COLOR_ITEM_SIZE

    colors[offset] = color.r
    colors[offset + 1] = color.g
    colors[offset + 2] = color.b
  }

  /**
   * Writes the colors of every vertex of the level, and builds the triangles of the rooms.
   *
   * @param next The level to read.
   */
  function writeAllColorsOf(next: ReadonlyArxMap): void {
    const positions = geometry.getAttribute('position')

    colors = new Float32Array(positions.count * COLOR_ITEM_SIZE)
    roomTriangles = new Map()

    for (let triangle = 0; triangle * VERTICES_PER_TRIANGLE < positions.count; triangle++) {
      const polygon = next.polygons[next.triangleToPolygon[triangle]]
      const room = polygon?.room

      if (room !== undefined) {
        const triangles = roomTriangles.get(room)

        if (triangles === undefined) {
          roomTriangles.set(room, [triangle])
        } else {
          triangles.push(triangle)
        }
      }

      const color = colorOfRoom(room)

      const first = triangle * VERTICES_PER_TRIANGLE

      for (let corner = 0; corner < VERTICES_PER_TRIANGLE; corner++) {
        writeVertexOf(first + corner, color)
      }
    }

    colorAttribute = new BufferAttribute(colors, COLOR_ITEM_SIZE)
    geometry.setAttribute('color', colorAttribute)
  }

  /**
   * Writes the colors of the triangles of one room.
   *
   * @param room The room to write.
   */
  function writeRoomOf(room: number): void {
    const triangles = roomTriangles.get(room)

    if (triangles === undefined) {
      return
    }

    const color = colorOfRoom(room)

    for (const triangle of triangles) {
      const first = triangle * VERTICES_PER_TRIANGLE

      for (let corner = 0; corner < VERTICES_PER_TRIANGLE; corner++) {
        writeVertexOf(first + corner, color)
      }
    }
  }

  /**
   * The rooms whose color changes between two states of the highlight.
   *
   * @param previous The rooms of the map before the change.
   * @param next The rooms of the map after it.
   *
   * @returns The rooms that have to be written again.
   */
  function changedRoomsOf(previous: RoomHighlight, next: RoomHighlight): Set<number> {
    const rooms = new Set<number>(previous.hover)

    for (const room of next.hover) {
      rooms.add(room)
    }

    for (const room of previous.active) {
      rooms.add(room)
    }

    for (const room of next.active) {
      rooms.add(room)
    }

    if (previous.rename !== undefined) {
      rooms.add(previous.rename)
    }

    if (next.rename !== undefined) {
      rooms.add(next.rename)
    }

    const changed = new Set<number>()

    for (const room of rooms) {
      if (stateOf(previous, room) !== stateOf(next, room) || (previous.rename === room) !== (next.rename === room)) {
        changed.add(room)
      }
    }

    return changed
  }

  /**
   * Colors the rooms of a level and writes the colors into the geometry.
   *
   * @param next The level to read.
   */
  function repaint(next: ReadonlyArxMap): void {
    level = next
    coloring = coloringOfLevel(next)
    signature = roomsSignatureOf(next)

    // the positions follow the level: an edit rebuilds its geometry, and the overlay copies the new buffers
    const { geometry: levelGeometry } = next.solidMeshes[0]
    const { index } = levelGeometry
    const position = levelGeometry.getAttribute('position') as BufferAttribute

    painted = { attribute: position, version: position.version }
    geometry.setAttribute('position', position.clone())

    if (index === null) {
      geometry.setIndex(null)
    } else {
      geometry.setIndex(index.clone())
    }

    writeAllColorsOf(next)

    // the geometry has a new position buffer, so the volume three culls it by is stale: the renderer reads the sphere
    // once and keeps it, and an edit that grows the level (an import) would leave the map culled by the shape of
    // before it (2026-11-28, the owner: the room view went black after an import, while the textured level stayed)
    geometry.computeBoundingSphere()
  }

  /**
   * Takes the highlight of the map, and writes the rooms whose colors it changes.
   *
   * @remarks
   * The room of the crosshair changes on every step of the camera: the map writes the triangles of the room that went
   * and of the room that came, and not the color of every vertex of the level (2026-12-14, the owner: a room switch had
   * a lag). The reading of the rooms of the faces is kept by a signature: a replay that wrote them without a repaint
   * read the coloring again here (2026-11-15).
   *
   * @param next The highlight of the map after the change.
   */
  function applyHighlightOf(next: RoomHighlight): void {
    const previous: RoomHighlight = { active: lit.active, hover: lit.hover, rename: lit.rename }

    lit.active = next.active
    lit.hover = next.hover
    lit.rename = next.rename

    // the write of the rooms can come without a repaint: the coloring and the colors are read again with the level
    if (roomsSignatureOf(level) !== signature) {
      repaint(level)

      return
    }

    const changed = changedRoomsOf(previous, lit)

    if (colorAttribute === undefined || changed.size === 0) {
      return
    }

    for (const room of changed) {
      writeRoomOf(room)
    }

    colorAttribute.needsUpdate = true
  }

  repaint(map)

  return {
    mesh,
    get coloring(): RoomColoring {
      return coloring
    },
    get painted(): PositionSnapshot | undefined {
      return painted
    },
    repaint,
    setHighlight: (rooms: ReadonlySet<number>): void => {
      applyHighlightOf({ active: lit.active, hover: rooms, rename: lit.rename })
    },
    setActive: (rooms: ReadonlySet<number>): void => {
      applyHighlightOf({ active: rooms, hover: lit.hover, rename: lit.rename })
    },
    setRenaming: (room: number | undefined): void => {
      applyHighlightOf({ active: lit.active, hover: lit.hover, rename: room })
    },
    dispose: (): void => {
      material.dispose()
      geometry.dispose()
    },
  }
}
