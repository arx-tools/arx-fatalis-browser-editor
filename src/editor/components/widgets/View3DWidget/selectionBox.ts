import type { ArxRotation, ArxVector3 } from 'arx-convert/types'
import { isQuad } from 'arx-convert/utils'
import { Box3, BoxGeometry, EdgesGeometry, LineBasicMaterial, LineSegments, Matrix4, Vector3 } from 'three'
import type { ArxMap } from '../../../../generator/ArxMap.ts'
import { arxVector3toVector3 } from '../../../../generator/meshes.ts'
import { entityQuaternionOf } from '../../../modules/level/entities/interactiveModel/views.ts'
import { playerSpawnOf, type PlayerSpawn } from '../../../modules/level/entities/playerSpawn.ts'
import { GAME_TURN } from './gizmo/frame.ts'

/**
 * What the selection box reads of an entity.
 */
export type EntitySelectionBoxPart = {
  /**
   * The place of the entity, in the game's coordinates.
   */
  readonly position: ArxVector3
  /**
   * The angles of the entity, in degrees.
   */
  readonly orientation: ArxRotation
  /**
   * The local box of the model of the entity, when the view has it.
   */
  readonly localBounds?: Box3
}

/**
 * The part of the spawn of the player in the box of the selection.
 *
 * @remarks
 * The model of the player turns by `yaw - 180` degrees around the vertical, while the model of an entity turns by
 * `b - 270`; the orientation of the part is the one an entity with the yaw `yaw + 90` has, so the box of the player is
 * turned the way the model stands in the view.
 *
 * @param spawn The feet and the yaw of the player, in the game's coordinates.
 * @param localBounds The local box of the model of the player, when the view has it.
 *
 * @returns The part of the spawn in the selection box.
 */
export function playerSelectionBoxPartOf(spawn: PlayerSpawn, localBounds?: Box3): EntitySelectionBoxPart {
  return {
    position: spawn.position,
    orientation: { a: 0, b: spawn.yaw + 90, g: 0 },
    localBounds,
  }
}

/**
 * A box of the selection, in the world of the view.
 */
export type SelectionBox = {
  /**
   * The box around the items.
   */
  readonly box: Box3
  /**
   * Whether every item had the bounds it needed. It is false while the models of the view are still loading.
   */
  readonly complete: boolean
}

/**
 * Reads the box around the models of the given entities.
 *
 * @remarks
 * The box is the union of the local box of every model, placed and turned by the pose of its entity. An entity without
 * a model box (the models of the view have not arrived yet) joins the box with its place alone, and the result is
 * marked incomplete.
 *
 * @param parts The entities.
 *
 * @returns The box in the world of the view, or `undefined` when there is no entity.
 */
export function entitySelectionBoxOf(parts: Iterable<EntitySelectionBoxPart>): SelectionBox | undefined {
  const box = new Box3()
  const matrix = new Matrix4()
  const scale = new Vector3(1, 1, 1)
  let found = false
  let complete = true

  for (const part of parts) {
    const local = part.localBounds

    if (local === undefined || local.isEmpty()) {
      box.expandByPoint(arxVector3toVector3(part.position))
      complete = false
      found = true

      continue
    }

    matrix.compose(arxVector3toVector3(part.position), entityQuaternionOf(part.orientation), scale)
    box.union(local.clone().applyMatrix4(matrix))
    found = true
  }

  if (!found) {
    return undefined
  }

  return { box, complete }
}

/**
 * Reads the box of the selected faces, in the world of the view.
 *
 * @param map The level to read.
 * @param faces The selected faces, by their index in the level.
 *
 * @returns The box of their corners, or `undefined` when no face of the list is in the level.
 */
export function facesSelectionBoxOf(map: ArxMap, faces: Iterable<number>): Box3 | undefined {
  const box = new Box3()
  const offset = arxVector3toVector3(map.scenePosition)
  let found = false

  for (const index of faces) {
    const polygon = map.polygons[index]

    if (polygon === undefined) {
      continue
    }

    let corners = 3

    if (isQuad(polygon)) {
      corners = 4
    }

    for (let corner = 0; corner < corners; corner++) {
      const vertex = polygon.vertices[corner]

      if (vertex === undefined) {
        continue
      }

      box.expandByPoint(arxVector3toVector3(vertex).sub(offset))
      found = true
    }
  }

  if (!found) {
    return undefined
  }

  return box
}

/**
 * What the box of the whole selection reads.
 */
export type SelectionBoxInput = {
  /**
   * The level to read.
   */
  readonly map: ArxMap
  /**
   * The selected faces, by their index in the level.
   */
  readonly faces: Iterable<number>
  /**
   * The selected lights, by their index in the LLF.
   */
  readonly lights: Iterable<number>
  /**
   * The selected entities, by their index in the DLF.
   */
  readonly entities: Iterable<number>
  /**
   * Whether the spawn of the player is selected.
   */
  readonly spawn: boolean
  /**
   * Reads the local box of the model of an entity, when the view has it.
   *
   * @param index The index of the entity in the DLF.
   *
   * @returns The local box, or `undefined` while the model is not loaded.
   */
  readonly localBoundsOf: (index: number) => Box3 | undefined
  /**
   * The local box of the model of the player, when the view has it.
   */
  readonly playerLocalBoundsOf: Box3 | undefined
}

/**
 * Reads the box of the whole selection: the faces, the lights, the entities and the spawn of the player.
 *
 * @remarks
 * The box is the union of the bounds of every selected item, in the world of the view. The lights are points, and a
 * face or an entity without its model joins with what it has: the box is still the one of the selection, and the
 * `complete` flag says whether a model box was missing.
 *
 * @param input What to read.
 *
 * @returns The box of the selection, or `undefined` when nothing of the selection is in the level.
 */
export function selectionBoxOf(input: SelectionBoxInput): SelectionBox | undefined {
  const { localBoundsOf, map, playerLocalBoundsOf } = input
  const box = new Box3()
  let found = false
  let complete = true

  const faces = facesSelectionBoxOf(map, input.faces)

  if (faces !== undefined) {
    box.union(faces)
    found = true
  }

  for (const index of input.lights) {
    const light = map.lights[index]

    if (light === undefined) {
      continue
    }

    box.expandByPoint(arxVector3toVector3(light.position))
    found = true
  }

  const parts: EntitySelectionBoxPart[] = []

  for (const index of input.entities) {
    const entity = map.entities[index]

    if (entity === undefined) {
      continue
    }

    parts.push({
      localBounds: localBoundsOf(index),
      orientation: entity.orientation,
      position: entity.position,
    })
  }

  const entities = entitySelectionBoxOf(parts)

  if (entities !== undefined) {
    box.union(entities.box)
    found = true

    if (!entities.complete) {
      complete = false
    }
  }

  if (input.spawn) {
    const spawn = entitySelectionBoxOf([playerSelectionBoxPartOf(playerSpawnOf(map), playerLocalBoundsOf)])

    if (spawn !== undefined) {
      box.union(spawn.box)
      found = true

      if (!spawn.complete) {
        complete = false
      }
    }
  }

  if (!found) {
    return undefined
  }

  return { box, complete }
}

/**
 * How thick the displayed box is at least, in the units of the view.
 *
 * @remarks
 * A flat face has no thickness, and a light is a point: a box of no thickness would be a plane or a dot that the author
 * cannot see. The displayed box grows to this size around its center, while the pivot stays the center of the selection.
 */
const MIN_SELECTION_BOX_EXTENT = 20

/**
 * Makes a box of the selection visible to the author.
 *
 * @remarks
 * The display of the box keeps the center of the selection and takes at least {@link MIN_SELECTION_BOX_EXTENT} on each
 * axis: a box of zero thickness along an axis would not paint the cuboid that says what the gizmo moves.
 *
 * @param box The axis-aligned box of the selection, in the world of the view.
 *
 * @returns The box to draw.
 */
export function displaySelectionBoxOf(box: Box3): Box3 {
  const center = box.getCenter(new Vector3())
  const size = box.getSize(new Vector3())
  const halfX = Math.max(size.x, MIN_SELECTION_BOX_EXTENT) / 2
  const halfY = Math.max(size.y, MIN_SELECTION_BOX_EXTENT) / 2
  const halfZ = Math.max(size.z, MIN_SELECTION_BOX_EXTENT) / 2

  return new Box3(
    new Vector3(center.x - halfX, center.y - halfY, center.z - halfZ),
    new Vector3(center.x + halfX, center.y + halfY, center.z + halfZ),
  )
}

/**
 * The yellow of the selection box: the frame of the selection.
 */
const SELECTION_BOX_COLOR = 0xff_ff_00

/**
 * The opacity of the selection box.
 *
 * @remarks
 * The box came back at 0.5 (2026-12-17, the owner, after the transparent trial): the outlines of the selection read
 * alone, and the box reads as a frame around them. Set it to 1 for the solid yellow.
 */
const SELECTION_BOX_OPACITY = 0.5

/**
 * Builds the yellow box the gizmo draws around the selection.
 *
 * @remarks
 * The box is a child of the proxy: a move of the proxy carries it, and a turn turns it with the group. Its own turn
 * takes the game's frame off the proxy, so the box stands in the frame of the scene at rest.
 *
 * @returns The object and the dispose of it.
 */
export function createSelectionBox(): { readonly object: LineSegments; readonly dispose: () => void } {
  const source = new BoxGeometry(1, 1, 1)
  const geometry = new EdgesGeometry(source)
  const material = new LineBasicMaterial({
    color: SELECTION_BOX_COLOR,
    depthTest: false,
    depthWrite: false,
    opacity: SELECTION_BOX_OPACITY,
    toneMapped: false,
    transparent: true,
  })
  const object = new LineSegments(geometry, material)

  source.dispose()
  object.name = 'selection-gizmo-box'
  object.renderOrder = 9
  object.visible = false
  object.quaternion.copy(GAME_TURN).invert()

  return {
    object,
    dispose: (): void => {
      geometry.dispose()
      material.dispose()
    },
  }
}
