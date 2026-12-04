import { BufferAttribute, BufferGeometry, Mesh, MeshBasicMaterial, type Color } from 'three'
import type { ReadonlyArxMap } from '../../../types/readonly.ts'
import { isTexturesVisible } from '../../../modules/level/edit/levelTextures.ts'
import { ROOM_COLORS, type RoomColoring } from '../../../../generator/rooms.ts'
import {
  colorOfState,
  colorStatesOf,
  coloringOfLevel,
  stateOf,
  VERTICES_PER_TRIANGLE,
  type RoomColorStates,
  type RoomHighlight,
  type RoomState,
} from './roomOverlay.ts'

/**
 * How much of the room color the tint puts over the textures while the room is under the pointer.
 *
 * @remarks
 * The owner's rule (2026-12-04, TODO 380): with the room map off the textures stay on the faces, and the room of the
 * pointer is **half colored** over them; the picked room a step stronger, and the room being renamed the half of that
 * step. The level whose textures are off (the flat view) has no picture to keep, so the rooms take the color whole.
 */
const HOVER_ALPHA = 0.5

/**
 * How much of the room color the tint puts over the textures for a picked room.
 */
const ACTIVE_ALPHA = 0.75

/**
 * The half of the step between the hover and the pick, which the room being renamed takes.
 */
const RENAME_ALPHA_STEP = (ACTIVE_ALPHA - HOVER_ALPHA) / 2

/**
 * How much of the room color the tint puts over the textures for the room being renamed.
 */
const RENAME_ALPHA = HOVER_ALPHA + RENAME_ALPHA_STEP

/**
 * The state a room of the tint paints in: every room of the three sets is one of them.
 */
type TintState = 'active' | 'hover' | 'rename'

/**
 * One layer of the tint: the rooms of one state, at one opacity.
 *
 * @remarks
 * The tint is three meshes and not one, because the alpha of the paint is a property of the material (the vertex color of
 * the level is a color, not a transparency): the hover, the rename and the pick are three opacities of the same layer, and
 * a room is in one of them at a time.
 */
type TintLayer = {
  readonly mesh: Mesh
  readonly material: MeshBasicMaterial
  readonly state: TintState
  /**
   * The opacity of the layer over the textures; the flat view of the level takes it to one.
   */
  readonly opacity: number
}

/**
 * The rooms the tint paints over the level: the hover of the inspector, the pick and the rename, as the room map reads
 * them.
 *
 * @remarks
 * The mesh keeps the depth the level wrote (the offset lifts it off the level: the two share the triangles), so a room
 * behind a wall stays out of the picture; it does not write the depth, so the selection fill and the overlays keep the
 * surface they paint.
 */
export type RoomTint = {
  /**
   * The meshes to put into the scene of a view, one per state.
   */
  readonly meshes: readonly Mesh[]
  /**
   * Copies the geometry of the level again, and colors the rooms the set holds.
   *
   * @param map The level to read.
   */
  readonly refill: (map: ReadonlyArxMap) => void
  /**
   * Takes the rooms to paint, or clears the tint.
   *
   * @param lit The rooms of the hover, the pick and the rename.
   */
  readonly setRooms: (lit: RoomHighlight) => void
  /**
   * Shows or hides the tint with the switches of the view.
   *
   * @param shown Whether the level shows the tint at all: the mesh on, and the room map off.
   */
  readonly setShown: (shown: boolean) => void
  /**
   * Frees the materials and the geometries of the layers.
   */
  readonly dispose: () => void
}

/**
 * Reads the state a room of the tint paints in, or `undefined` when the tint leaves it alone.
 *
 * @param lit The rooms of the tint.
 * @param room The room of a face.
 *
 * @returns The state of the room, the pick first, then the rename, then the hover.
 */
function tintStateOf(lit: RoomHighlight, room: number): TintState | undefined {
  if (lit.active.has(room)) {
    return 'active'
  }

  if (lit.rename === room) {
    return 'rename'
  }

  if (lit.hover.has(room)) {
    return 'hover'
  }

  return undefined
}

/**
 * Reads the state the room map paints a room in, which the color of the tint comes from.
 *
 * @param lit The rooms of the tint.
 * @param room The room of a face.
 *
 * @returns The state of the room, as the map reads it.
 */
function mapStateOf(lit: RoomHighlight, room: number): RoomState {
  return stateOf({ active: lit.active, hover: lit.hover, rename: lit.rename }, room)
}

/**
 * Builds the tint of the rooms of a level.
 *
 * @param map The level the tint follows.
 *
 * @returns The tint, with nothing to paint yet.
 */
export function createRoomTint(map: ReadonlyArxMap): RoomTint {
  let level = map
  let coloring: RoomColoring = coloringOfLevel(map)
  let palette: readonly RoomColorStates[] = ROOM_COLORS.map((hex) => {
    return colorStatesOf(hex)
  })
  let lit: RoomHighlight = { active: new Set(), hover: new Set(), rename: undefined }
  let shown = false

  const states: ReadonlyArray<{ readonly state: TintState }> = [
    { state: 'hover' },
    { state: 'rename' },
    { state: 'active' },
  ]

  const layers: TintLayer[] = states.map(({ state }) => {
    let opacity = HOVER_ALPHA

    if (state === 'rename') {
      opacity = RENAME_ALPHA
    } else if (state === 'active') {
      opacity = ACTIVE_ALPHA
    }

    const material = new MeshBasicMaterial({
      depthWrite: false,
      polygonOffset: true,
      // the level draws its own triangles at the same place: the offset puts the tint in front of them
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
      transparent: true,
      opacity,
      vertexColors: true,
    })
    const mesh = new Mesh(new BufferGeometry(), material)

    mesh.name = `room-tint-${state}`
    mesh.renderOrder = 5
    mesh.visible = false

    return { mesh, material, opacity, state }
  })

  /**
   * Builds the geometry of one layer: the triangles of the rooms of its state, with the color of the room map.
   *
   * @param layer The layer to fill.
   */
  function fillLayer(layer: TintLayer): void {
    const positions = level.solidMeshes[0].geometry.getAttribute('position')
    const geometry = new BufferGeometry()
    const vertices: number[] = []
    const colors: number[] = []
    // the flat view of the level: no picture under the tint, so the room color is the whole face
    const flat = !isTexturesVisible.value

    const { opacity } = layer
    let fillOpacity = opacity

    if (flat) {
      fillOpacity = 1
    }

    layer.material.opacity = fillOpacity

    for (let triangle = 0; triangle * VERTICES_PER_TRIANGLE < positions.count; triangle++) {
      const { polygons } = level
      const polygon = polygons[level.triangleToPolygon[triangle]]

      if (polygon === undefined) {
        continue
      }

      const state = tintStateOf(lit, polygon.room)

      if (state !== layer.state) {
        continue
      }

      const colorIndex = coloring.colors.get(polygon.room)
      let color: Color | undefined

      if (colorIndex !== undefined) {
        const states = palette[colorIndex % palette.length]
        const rename = lit.rename === polygon.room

        color = colorOfState(states, mapStateOf(lit, polygon.room), rename)
      }

      if (color === undefined) {
        continue
      }

      const base = triangle * VERTICES_PER_TRIANGLE

      for (let corner = 0; corner < VERTICES_PER_TRIANGLE; corner++) {
        const vertex = base + corner

        vertices.push(positions.getX(vertex), positions.getY(vertex), positions.getZ(vertex))
        colors.push(color.r, color.g, color.b)
      }
    }

    geometry.setAttribute('position', new BufferAttribute(new Float32Array(vertices), 3))
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3))
    geometry.computeBoundingSphere()

    layer.mesh.geometry.dispose()
    layer.mesh.geometry = geometry

    let sized = 0

    if (shown && vertices.length > 0) {
      sized = 1
    }

    layer.mesh.visible = sized > 0
  }

  /**
   * Fills every layer, and takes the opacity each of them has at the current switches.
   */
  function fillLayers(): void {
    for (const layer of layers) {
      fillLayer(layer)
    }
  }

  /**
   * Copies the geometry of the level again, and fills the layers.
   *
   * @param next The level to read.
   */
  function refill(next: ReadonlyArxMap): void {
    level = next
    coloring = coloringOfLevel(next)
    palette = ROOM_COLORS.map((hex) => {
      return colorStatesOf(hex)
    })

    fillLayers()
  }

  return {
    meshes: layers.map((layer) => {
      return layer.mesh
    }),
    refill,
    setRooms: (rooms: RoomHighlight): void => {
      lit = rooms
      fillLayers()
    },
    setShown: (value: boolean): void => {
      shown = value
      fillLayers()
    },
    dispose: (): void => {
      for (const layer of layers) {
        layer.material.dispose()
        layer.mesh.geometry.dispose()
      }
    },
  }
}
