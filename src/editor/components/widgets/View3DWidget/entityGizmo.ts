import type { ArxInteractiveObject, ArxRotation, ArxVector3 } from 'arx-convert/types'
import {
  Box3,
  BoxGeometry,
  EdgesGeometry,
  LineBasicMaterial,
  LineSegments,
  MathUtils,
  Matrix4,
  Object3D,
  Quaternion,
  Vector3,
  type Camera,
  type Scene,
} from 'three'
import { TransformControls } from 'three/addons/controls/TransformControls.js'
import { watch } from 'vue'
import { arxVector3toVector3 } from '../../../../generator/meshes.ts'
import { commandOf } from '../../../modules/history/commands.ts'
import { createSetEntityTransformRecord } from '../../../modules/history/records/entities.ts'
import { createSetEntityAndSpawnTransformRecord } from '../../../modules/history/records/entitySpawn.ts'
import { createSetSpawnRecord } from '../../../modules/history/records/spawn.ts'
import type { HistoryRecord } from '../../../modules/history/records/types.ts'
import { runStep } from '../../../modules/level/edit/editing.ts'
import { entitiesRevision, touchEntities } from '../../../modules/level/edit/entityEditing.ts'
import { levelStore } from '../../../modules/level/edit/levelStore.ts'
import { entityAnglesOf, entityQuaternionOf } from '../../../modules/level/entities/interactiveModel/views.ts'
import {
  isPlayerSelected,
  playerSpawnOf,
  setPlayerSpawn,
  spawnRevision,
  type PlayerSpawn,
} from '../../../modules/level/entities/playerSpawn.ts'
import { entitySelectionStore } from '../../../modules/selection/entitySelectionStore.ts'
import { rotateVisible, transformVisible } from '../shared/editModes.ts'
import { COARSE_ROTATION_SNAP_DEGREES, snapModifierHeld } from '../shared/snapping.ts'
import { GAME_TURN } from './gizmo/frame.ts'
import { createPressGuard } from './gizmo/press.ts'
import { movedSpawnOf, turnedSpawnAroundPivotOf } from './spawnGizmo.ts'

/**
 * The pose of an entity at the press of a drag: what the step keeps.
 */
export type EntityPose = {
  /**
   * The place of the entity, in the game's coordinates.
   */
  readonly position: ArxVector3
  /**
   * The angles of the entity, in degrees.
   */
  readonly orientation: ArxRotation
}

/**
 * An entity of the selection at the press of a drag.
 */
type SelectedStart = {
  /**
   * The entity, by its index in the DLF.
   */
  readonly index: number
  /**
   * The pose it had at the press.
   */
  readonly before: EntityPose
}

/**
 * What the entity gizmo reads from the widget.
 */
export type EntityGizmoOptions = {
  /**
   * The scene the gizmo and its proxy go into.
   */
  readonly scene: Scene
  /**
   * The camera the gizmo is drawn through.
   */
  readonly camera: Camera
  /**
   * The canvas the pointer events of the gizmo come from.
   */
  readonly canvas: HTMLCanvasElement
  /**
   * Asks the view for a frame, so a moved entity or a moved gizmo is drawn.
   */
  readonly onRender: () => void
  /**
   * Reads the local box of the model of an entity, when the view has it.
   *
   * @remarks
   * The box around the models gives the center the group turns around. The models arrive after the level, so the box
   * may be missing when the selection is made; the view refreshes the gizmo when they arrive.
   */
  readonly localBoundsOf: (index: number) => Box3 | undefined
  /**
   * Reads the local box of the model of the player, when the view has it.
   *
   * @remarks
   * The spawn of the player is part of the group when it is selected with the entities: its model joins the box the
   * pivot stands on. The model arrives after the level, so the box may be missing when the selection is made.
   */
  readonly playerLocalBoundsOf: () => Box3 | undefined
}

/**
 * The gizmo of the selected entity.
 */
export type EntityGizmo = {
  /**
   * Turns the pointer of the gizmo on or off.
   *
   * @param enabled False while the camera holds the pointer (the gizmo is drawn, but can not be grabbed).
   */
  readonly setEnabled: (enabled: boolean) => void
  /**
   * Whether a click of the canvas may lock the camera.
   *
   * @returns False just after a drag of the gizmo, so the click that ends it does not lock the camera.
   */
  readonly canLock: () => boolean
  /**
   * Reads the selection again: the models of the entity or of the player arrived or went, and the box and the pivot
   * follow them.
   */
  readonly refresh: () => void
  /**
   * Frees the gizmo and takes it out of the scene.
   */
  readonly dispose: () => void
}

/**
 * Reads the pose of an entity of the level.
 *
 * @param index The entity, by its index in the DLF.
 *
 * @returns The pose, with vectors and angles of its own, or `undefined` when the level has no such entity.
 */
function transformOf(index: number): EntityPose | undefined {
  const level = levelStore.map.value

  if (level === undefined) {
    return undefined
  }

  const entity = level.entities[index]

  if (entity === undefined) {
    return undefined
  }

  return {
    position: { x: entity.position.x, y: entity.position.y, z: entity.position.z },
    orientation: { a: entity.orientation.a, b: entity.orientation.b, g: entity.orientation.g },
  }
}

/**
 * Tells whether two poses hold the same place and the same angles.
 *
 * @param one The first pose.
 * @param other The second pose.
 *
 * @returns True when the two poses are the same.
 */
function sameTransformOf(one: EntityPose, other: EntityPose): boolean {
  return (
    one.position.x === other.position.x &&
    one.position.y === other.position.y &&
    one.position.z === other.position.z &&
    one.orientation.a === other.orientation.a &&
    one.orientation.b === other.orientation.b &&
    one.orientation.g === other.orientation.g
  )
}

/**
 * Tells whether two spawns hold the same place and the same yaw.
 *
 * @param one The first spawn.
 * @param other The second spawn.
 *
 * @returns True when the two spawns are the same.
 */
function sameSpawnOf(one: PlayerSpawn, other: PlayerSpawn): boolean {
  return (
    one.position.x === other.position.x &&
    one.position.y === other.position.y &&
    one.position.z === other.position.z &&
    one.yaw === other.yaw
  )
}

/**
 * The pose of an entity after a move of the world of the view.
 *
 * @remarks
 * The axes of the game are the mirrored axes of the scene: a move of +X on the screen takes the game's X the other
 * way, and the Z is the same. The orientation stays: a move does not turn the entity.
 *
 * @param pose The pose before the move.
 * @param offset The offset of the drag, in the world of the view.
 *
 * @returns The pose after the move.
 */
export function movedEntityPoseOf(pose: EntityPose, offset: Vector3): EntityPose {
  return {
    position: { x: pose.position.x - offset.x, y: pose.position.y - offset.y, z: pose.position.z + offset.z },
    orientation: { ...pose.orientation },
  }
}

/**
 * The pose of an entity after a turn of the world of the view around a pivot.
 *
 * @remarks
 * The whole group turns as one rigid body: the place of the entity turns around the pivot, and its model turns by the
 * same turn. The turn is the one of the proxy, in the world of the view; the mirrored axes of the game are taken at
 * the two ends of the conversion.
 *
 * @param pose The pose before the turn.
 * @param pivot The center of the turn, in the world of the view.
 * @param turn The turn of the drag since the press.
 *
 * @returns The pose after the turn.
 */
export function turnedEntityPoseOf(pose: EntityPose, pivot: Vector3, turn: Quaternion): EntityPose {
  const scene = arxVector3toVector3(pose.position).sub(pivot).applyQuaternion(turn).add(pivot)
  const quaternion = turn.clone().multiply(entityQuaternionOf(pose.orientation))

  return {
    position: { x: -scene.x, y: -scene.y, z: scene.z },
    orientation: entityAnglesOf(quaternion),
  }
}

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
 * The box around the selected entities.
 */
export type EntitySelectionBox = {
  /**
   * The box around every model, in the world of the view.
   */
  readonly box: Box3
  /**
   * Whether every selected entity had a model box. It is false while the models of the view are still loading.
   */
  readonly complete: boolean
}

/**
 * Reads the box around the models of the selected entities.
 *
 * @remarks
 * The box is the union of the local box of every model, placed and turned by the pose of its entity. An entity without
 * a model box (the models of the view have not arrived yet) joins the box with its place alone, and the result is
 * marked incomplete: the box is not drawn for it, but the center still has a place to stand on.
 *
 * @param parts The selected entities.
 *
 * @returns The box of the selection in the world of the view, or `undefined` when there is no entity.
 */
export function entitySelectionBoxOf(parts: Iterable<EntitySelectionBoxPart>): EntitySelectionBox | undefined {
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
 * The yellow of the selection box: the line of the selected entities.
 */
const SELECTION_BOX_COLOR = 0xff_ff_00

/**
 * Builds the box the gizmo draws around the selected entities.
 *
 * @remarks
 * The box is a child of the proxy: a move of the proxy carries it, and a turn turns it with the group. Its own turn
 * takes the game's frame off the proxy, so the box stands in the frame of the scene at rest.
 *
 * @returns The object and the dispose of it.
 */
function createSelectionBox(): { readonly object: LineSegments; readonly dispose: () => void } {
  const source = new BoxGeometry(1, 1, 1)
  const geometry = new EdgesGeometry(source)
  const material = new LineBasicMaterial({
    color: SELECTION_BOX_COLOR,
    toneMapped: false,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    opacity: 0.9,
  })
  const object = new LineSegments(geometry, material)

  source.dispose()
  object.name = 'entity-selection-box'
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

/**
 * Builds the gizmo that moves and turns the selected entities in the 3D view.
 *
 * @remarks
 * The gizmo of three (`TransformControls`) is attached to a proxy. One entity keeps the **place of the DLF** as the
 * pivot, which is the origin the game turns it around: the arrows and the rings stay on the game's axes, the way the
 * gizmo of the spawn and of the lights do. More than one entity is a group: the box around their models is drawn, and
 * the middle of it is the pivot of both the arrows and the rings. The turn moves the place of every entity around that
 * center and turns its model by the same turn, the way a rigid body turns.
 *
 * The spawn of the player can be a pick of the group beside the entities: its model joins the box and the pivot, and
 * the rotation keeps the vertical axis only because the game turns the player around it and zeroes the pitch. The one
 * step of the history writes the entities and the spawn together (2026-12-16, the owner).
 *
 * The drag writes every entity of the selection on every frame (their models follow it), and one step of the history
 * goes on the stack when the pointer is let go: the step holds the poses of the press and the ones of the release, so
 * the undo puts the places and the angles of the whole group back together. The gizmo is hidden while no entity is
 * selected, and it can not be grabbed while the camera holds the pointer (2026-11-30, the owner).
 *
 * @param options What the gizmo reads from the widget.
 *
 * @returns The handle of the gizmo: the lock switch, the lock guard, the refresh and the dispose.
 */
export function createEntityGizmo(options: EntityGizmoOptions): EntityGizmo {
  const controls = new TransformControls(options.camera, options.canvas)
  const proxy = new Object3D()
  const selectionBox = createSelectionBox()
  const helper = controls.getHelper()

  proxy.name = 'entity-gizmo-proxy'
  proxy.add(selectionBox.object)
  helper.name = 'entity-gizmo-helper'

  controls.setMode('translate')
  controls.setSpace('local')

  /*
   * The turn of the rings is free, the way the drag always was: Shift takes it to the coarse step of the selection
   * gizmo, so a quarter of the turn is one move of the pointer (2026-12-06, the owner). The gizmo reads the key on
   * every press, and a release puts the free turn back.
   */
  /**
   * Writes the snap the rings use now.
   */
  function applyRotationSnap(): void {
    if (snapModifierHeld.value) {
      controls.setRotationSnap(MathUtils.degToRad(COARSE_ROTATION_SNAP_DEGREES))

      return
    }

    controls.setRotationSnap(null)
  }

  applyRotationSnap()
  const stopSnapSetting = watch(snapModifierHeld, applyRotationSnap)

  options.scene.add(helper)
  options.scene.add(proxy)

  let dragging = false
  const pressGuard = createPressGuard()
  /**
   * What the gizmo does now: the place of the entity, or its angles.
   */
  let mode: 'rotate' | 'translate' | undefined
  const startWorld = new Vector3()
  const startTurn = new Quaternion()
  const turn = new Quaternion()
  /**
   * The pose of the press, for every entity the drag moves.
   */
  let start: readonly SelectedStart[] | undefined
  /**
   * The spawn of the press, when the player is part of the group.
   */
  let startSpawn: PlayerSpawn | undefined

  /**
   * The mode the gizmo takes from the switches of the edit, or `undefined` when none of them is on.
   *
   * @returns The mode of the gizmo.
   */
  function wantedMode(): 'rotate' | 'translate' | undefined {
    if (rotateVisible.value) {
      return 'rotate'
    }

    if (transformVisible.value) {
      return 'translate'
    }

    return undefined
  }

  /**
   * Puts the gizmo on the selection, or takes it away when there is none.
   *
   * @remarks
   * One entity keeps the place of its DLF as the pivot. More than one is read as a group: the box around their models
   * gives the center, and the box is drawn when its models are all there. The box stands in the frame of the scene, the
   * arrow of the translate and the rings of the rotate turn it with the group. The selected spawn of the player joins
   * the box and the pivot, and its game keeps the rotate on the vertical axis.
   */
  function sync(): void {
    if (dragging) {
      return
    }

    const map = levelStore.map.value
    const wanted = wantedMode()
    const indices = [...entitySelectionStore.entities.value].toSorted((one, other) => {
      return one - other
    })

    if (map === undefined || wanted === undefined || indices.length === 0) {
      controls.detach()
      selectionBox.object.visible = false
      options.onRender()

      return
    }

    const selected: Array<{ readonly index: number; readonly entity: ArxInteractiveObject }> = []

    for (const index of indices) {
      const entity = map.entities[index]

      if (entity !== undefined) {
        selected.push({ index, entity })
      }
    }

    if (selected.length === 0) {
      controls.detach()
      selectionBox.object.visible = false
      options.onRender()

      return
    }

    if (mode !== wanted) {
      controls.setMode(wanted)
      mode = wanted
    }

    const spawnSelected = isPlayerSelected.value
    let spawn: PlayerSpawn | undefined

    if (spawnSelected) {
      spawn = playerSpawnOf(map)
    }

    let itemCount = selected.length

    if (spawn !== undefined) {
      itemCount = itemCount + 1
    }

    // the player has no pitch nor roll: the turn of a group with the spawn is around the vertical axis only
    let yOnly = false

    if (wanted === 'rotate' && spawnSelected) {
      yOnly = true
    }

    controls.showX = !yOnly
    controls.showY = true
    controls.showZ = !yOnly

    let center: Vector3 | undefined

    selectionBox.object.visible = false

    if (itemCount > 1) {
      const parts: EntitySelectionBoxPart[] = selected.map(({ index, entity }) => {
        return {
          position: entity.position,
          orientation: entity.orientation,
          localBounds: options.localBoundsOf(index),
        }
      })

      if (spawn !== undefined) {
        parts.push(playerSelectionBoxPartOf(spawn, options.playerLocalBoundsOf()))
      }

      const selection = entitySelectionBoxOf(parts)

      if (selection !== undefined) {
        center = selection.box.getCenter(new Vector3())
        selectionBox.object.scale.copy(selection.box.getSize(new Vector3()))
        selectionBox.object.visible = selection.complete
      }
    }

    if (center === undefined) {
      const first = selected[0]

      if (first === undefined) {
        controls.detach()
        selectionBox.object.visible = false
        options.onRender()

        return
      }

      center = arxVector3toVector3(first.entity.position)
    }

    // the proxy stands on the pivot: the place of the DLF for one entity, the middle of the box of the group for more
    proxy.position.copy(center)
    proxy.quaternion.copy(GAME_TURN)
    proxy.scale.set(1, 1, 1)

    if (controls.object !== proxy) {
      controls.attach(proxy)
    }

    options.onRender()
  }

  /**
   * Starts a drag: the poses of the press, the place of the proxy and the frame of the gizmo.
   */
  function onMouseDown(): void {
    const indices = [...entitySelectionStore.entities.value].toSorted((one, other) => {
      return one - other
    })
    const starts: SelectedStart[] = []

    for (const index of indices) {
      const before = transformOf(index)

      if (before !== undefined) {
        starts.push({ index, before })
      }
    }

    if (starts.length === 0) {
      return
    }

    const map = levelStore.map.value

    startSpawn = undefined

    if (map !== undefined && isPlayerSelected.value) {
      startSpawn = playerSpawnOf(map)
    }

    dragging = true
    start = starts
    startWorld.copy(proxy.position)
    startTurn.copy(proxy.quaternion)
  }

  /**
   * Writes the selected entities and the spawn on every frame of the drag, so their models walk and turn with the
   * gizmo.
   *
   * @remarks
   * The poses are read from the press every frame: the translate applies the offset of the proxy to all of them, and
   * the rotate turns their places around the pivot and their models by the turn of the rings. One turn of the group is
   * a rigid turn: the places of the entities move around the center, and every model turns by the same angle. The spawn
   * of the player, when it is in the group, turns its place around the same center and its yaw by the vertical part of
   * the turn.
   */
  function onObjectChange(): void {
    const map = levelStore.map.value

    if (!dragging || map === undefined || start === undefined || mode === undefined) {
      return
    }

    const changes: Array<{ readonly index: number; readonly position: ArxVector3; readonly orientation: ArxRotation }> =
      []

    if (mode === 'rotate') {
      // the turn of the proxy is the one of the world: the places and the models turn by it from the poses of the press
      turn.copy(proxy.quaternion).multiply(startTurn.clone().invert())

      for (const item of start) {
        const pose = turnedEntityPoseOf(item.before, startWorld, turn)
        changes.push({ index: item.index, position: pose.position, orientation: pose.orientation })
      }

      if (startSpawn !== undefined) {
        setPlayerSpawn(map, turnedSpawnAroundPivotOf(startSpawn, startWorld, turn))
      }
    } else {
      const offset = proxy.position.clone().sub(startWorld)

      for (const item of start) {
        const pose = movedEntityPoseOf(item.before, offset)
        changes.push({ index: item.index, position: pose.position, orientation: pose.orientation })
      }

      if (startSpawn !== undefined) {
        setPlayerSpawn(map, movedSpawnOf(startSpawn, offset))
      }
    }

    map.setEntityTransforms(changes)

    // the models of the entities follow the level: the view reads the revision and puts the models at the new poses
    touchEntities()
    options.onRender()
  }

  /**
   * Ends a drag: the selection stays where it left it, and one step holds the whole move or turn.
   *
   * @remarks
   * A drag that changed nothing is a click of the view. The step holds the poses of the press and of the release for
   * every entity the drag changed, and the two spawn snapshots when the player was in the group, so the undo puts the
   * place and the angles of the whole group back together.
   */
  function onMouseUp(): void {
    pressGuard.touch()

    if (!dragging) {
      return
    }

    dragging = false

    const map = levelStore.map.value
    const before = start
    const spawnBefore = startSpawn

    start = undefined
    startSpawn = undefined

    if (map === undefined || before === undefined) {
      sync()

      return
    }

    const edits: Array<{ readonly index: number; readonly before: EntityPose; readonly after: EntityPose }> = []

    for (const item of before) {
      const after = transformOf(item.index)

      if (after !== undefined && !sameTransformOf(item.before, after)) {
        edits.push({ index: item.index, before: item.before, after })
      }
    }

    let spawnAfter: PlayerSpawn | undefined
    let spawnChanged = false

    if (spawnBefore !== undefined) {
      spawnAfter = playerSpawnOf(map)
      spawnChanged = !sameSpawnOf(spawnBefore, spawnAfter)
    }

    let record: HistoryRecord | undefined

    if (edits.length > 0) {
      if (spawnChanged && spawnBefore !== undefined && spawnAfter !== undefined) {
        record = createSetEntityAndSpawnTransformRecord(edits, spawnBefore, spawnAfter)
      } else {
        record = createSetEntityTransformRecord(edits)
      }
    } else if (spawnChanged && spawnBefore !== undefined && spawnAfter !== undefined) {
      record = createSetSpawnRecord(spawnBefore, spawnAfter)
    }

    if (record !== undefined) {
      pressGuard.touch()

      const command = commandOf(record, map)

      if (command !== undefined) {
        runStep(command)
      }
    }

    sync()
  }

  const stop = watch(
    [
      levelStore.map,
      entitySelectionStore.entities,
      isPlayerSelected,
      spawnRevision,
      entitiesRevision,
      transformVisible,
      rotateVisible,
    ],
    sync,
    { immediate: true },
  )

  controls.addEventListener('change', options.onRender)
  controls.addEventListener('objectChange', onObjectChange)
  controls.addEventListener('mouseDown', onMouseDown)
  controls.addEventListener('mouseUp', onMouseUp)

  return {
    setEnabled: (enabled: boolean): void => {
      controls.enabled = enabled
    },
    canLock: (): boolean => {
      return pressGuard.isGizmoClick()
    },
    refresh: (): void => {
      sync()
    },
    dispose: (): void => {
      stop()
      stopSnapSetting()
      controls.removeEventListener('change', options.onRender)
      controls.removeEventListener('objectChange', onObjectChange)
      controls.removeEventListener('mouseDown', onMouseDown)
      controls.removeEventListener('mouseUp', onMouseUp)
      controls.detach()
      controls.dispose()
      proxy.remove(selectionBox.object)
      selectionBox.dispose()
      options.scene.remove(helper)
      options.scene.remove(proxy)
    },
  }
}
