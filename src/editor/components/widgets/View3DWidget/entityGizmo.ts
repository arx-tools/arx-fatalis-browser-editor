import type { ArxRotation, ArxVector3 } from 'arx-convert/types'
import { MathUtils, Object3D, Quaternion, Vector3, type Camera, type Scene } from 'three'
import { TransformControls } from 'three/addons/controls/TransformControls.js'
import { watch } from 'vue'
import { arxVector3toVector3 } from '../../../../generator/meshes.ts'
import { commandOf } from '../../../modules/history/commands.ts'
import { createSetEntityTransformRecord } from '../../../modules/history/records/entities.ts'
import { runStep } from '../../../modules/level/edit/editing.ts'
import { entitiesRevision, touchEntities } from '../../../modules/level/edit/entityEditing.ts'
import { levelStore } from '../../../modules/level/edit/levelStore.ts'
import { entityAnglesOf, entityQuaternionOf } from '../../../modules/level/entities/interactiveModel/views.ts'
import { entitySelectionStore } from '../../../modules/selection/entitySelectionStore.ts'
import { rotateVisible, transformVisible } from '../shared/editModes.ts'
import { COARSE_ROTATION_SNAP_DEGREES, snapModifierHeld } from '../shared/snapping.ts'
import { GAME_TURN } from './gizmo/frame.ts'
import { createPressGuard } from './gizmo/press.ts'

/**
 * The pose of an entity at the press of a drag: what the step keeps.
 */
type TransformSnapshot = {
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
function transformOf(index: number): TransformSnapshot | undefined {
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
function sameTransformOf(one: TransformSnapshot, other: TransformSnapshot): boolean {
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
 * Builds the gizmo that moves and turns the selected entity in the 3D view.
 *
 * @remarks
 * The gizmo of three (`TransformControls`) is attached to a proxy at the **place of the DLF**, which is the origin the
 * game turns the entity around: the arrows and the rings stay on the game's axes, the way the gizmo of the spawn and of
 * the lights do, so a drag reads like the compass of the corner.
 *
 * The drag writes the entity on every frame (the model follows it), and the step of the history goes on the stack when
 * the pointer is let go: the step holds the pose of the press and the one of the release, so the undo puts the place and
 * the angles back together. The gizmo is hidden while no entity is selected, and it can not be grabbed while the camera
 * holds the pointer (2026-11-30, the owner).
 *
 * @param options What the gizmo reads from the widget.
 *
 * @returns The handle of the gizmo: the lock switch, the lock guard and the dispose.
 */
export function createEntityGizmo(options: EntityGizmoOptions): EntityGizmo {
  const controls = new TransformControls(options.camera, options.canvas)
  const proxy = new Object3D()
  const helper = controls.getHelper()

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
  const startQuaternion = new Quaternion()
  /**
   * The pose of the press, and the entity it belongs to.
   */
  let start: TransformSnapshot | undefined
  let startIndex: number | undefined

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
   * Puts the gizmo on the selected entity, or takes it away when there is none.
   */
  function sync(): void {
    if (dragging) {
      return
    }

    const map = levelStore.map.value
    const index = entitySelectionStore.entity.value
    const wanted = wantedMode()

    if (map === undefined || index === undefined || wanted === undefined) {
      controls.detach()

      return
    }

    const entity = map.entities[index]

    if (entity === undefined) {
      controls.detach()

      return
    }

    if (mode !== wanted) {
      controls.setMode(wanted)
      mode = wanted
    }

    // the place of the DLF is the origin the game turns the entity around: the proxy stands on it, and the frame of the
    // game keeps the arrows and the rings on the axes of the compass
    proxy.position.copy(arxVector3toVector3(entity.position))
    proxy.quaternion.copy(GAME_TURN)
    proxy.scale.set(1, 1, 1)

    if (controls.object !== proxy) {
      controls.attach(proxy)
    }

    options.onRender()
  }

  /**
   * Starts a drag: the pose of the press, the place of the proxy and the frame of the gizmo.
   */
  function onMouseDown(): void {
    const index = entitySelectionStore.entity.value
    let startPose: TransformSnapshot | undefined

    if (index !== undefined) {
      startPose = transformOf(index)
    }

    if (index === undefined || startPose === undefined) {
      return
    }

    dragging = true
    startIndex = index
    start = startPose
    startWorld.copy(proxy.position)
    startTurn.copy(proxy.quaternion)
    startQuaternion.copy(entityQuaternionOf(startPose.orientation))
  }

  /**
   * Writes the entity on every frame of the drag, so the model walks and turns with the gizmo.
   */
  function onObjectChange(): void {
    const map = levelStore.map.value

    if (!dragging || map === undefined || start === undefined || startIndex === undefined) {
      return
    }

    if (mode === 'rotate') {
      // the turn of the proxy is the one of the world: the model turns by it, from the angles of the press
      turn.copy(proxy.quaternion).multiply(startTurn.clone().invert())
      const quaternion = turn.clone().multiply(startQuaternion)

      map.setEntityTransforms([
        { index: startIndex, position: start.position, orientation: entityAnglesOf(quaternion) },
      ])
    } else {
      const offset = proxy.position.clone().sub(startWorld)
      const position = {
        x: start.position.x - offset.x,
        y: start.position.y - offset.y,
        z: start.position.z + offset.z,
      }

      map.setEntityTransforms([{ index: startIndex, position, orientation: start.orientation }])
    }

    // the model of the entity follows the level: the view reads the revision and puts the model at the new pose
    touchEntities()
    options.onRender()
  }

  /**
   * Ends a drag: the entity stays where it left it, and one step holds the whole move.
   *
   * @remarks
   * A drag that moved nothing is a click of the view. The step is the two poses, so a redo writes the one of the release
   * even after the level was edited in between.
   */
  function onMouseUp(): void {
    pressGuard.touch()

    if (!dragging) {
      return
    }

    dragging = false

    const map = levelStore.map.value
    const before = start
    const index = startIndex

    start = undefined
    startIndex = undefined

    if (map === undefined || before === undefined || index === undefined) {
      sync()

      return
    }

    const after = transformOf(index)

    if (after !== undefined && !sameTransformOf(before, after)) {
      pressGuard.touch()

      const command = commandOf(createSetEntityTransformRecord([{ index, before, after }]), map)

      if (command !== undefined) {
        runStep(command)
      }
    }

    sync()
  }

  const stop = watch(
    [levelStore.map, entitySelectionStore.entity, entitiesRevision, transformVisible, rotateVisible],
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
    dispose: (): void => {
      stop()
      stopSnapSetting()
      controls.removeEventListener('change', options.onRender)
      controls.removeEventListener('objectChange', onObjectChange)
      controls.removeEventListener('mouseDown', onMouseDown)
      controls.removeEventListener('mouseUp', onMouseUp)
      controls.detach()
      controls.dispose()
      options.scene.remove(helper)
      options.scene.remove(proxy)
    },
  }
}
