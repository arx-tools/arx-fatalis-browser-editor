import type { ArxLight, ArxRotation, ArxVector3 } from 'arx-convert/types'
import { MathUtils, Object3D, Quaternion, Vector2, Vector3, type Box3, type Camera, type Scene } from 'three'
import { TransformControls } from 'three/addons/controls/TransformControls.js'
import { watch } from 'vue'
import type { ArxMap } from '../../../../generator/ArxMap.ts'
import { arxVector3toVector3 } from '../../../../generator/meshes.ts'
import { commandOf } from '../../../modules/history/commands.ts'
import { createCompositeRecord } from '../../../modules/history/records/composite.ts'
import { createSetEntityTransformRecord } from '../../../modules/history/records/entities.ts'
import { createSetEntityAndSpawnTransformRecord } from '../../../modules/history/records/entitySpawn.ts'
import { createSetLightRecord } from '../../../modules/history/records/lights.ts'
import { createSetSpawnRecord } from '../../../modules/history/records/spawn.ts'
import type { HistoryRecord } from '../../../modules/history/records/types.ts'
import { levelRevision, runStep } from '../../../modules/level/edit/editing.ts'
import { entitiesRevision, touchEntities } from '../../../modules/level/edit/entityEditing.ts'
import { cloneLightOf, lightsRevision, touchLights } from '../../../modules/level/edit/lightEditing.ts'
import { refreshLightPalette, type LightPaletteChange } from '../../../modules/level/edit/lightPalette.ts'
import { levelStore } from '../../../modules/level/edit/levelStore.ts'
import {
  playerSpawnOf,
  setPlayerSpawn,
  spawnRevision,
  type PlayerSpawn,
} from '../../../modules/level/entities/playerSpawn.ts'
import { selectionStore } from '../../../modules/selection/selectionStore.ts'
import { rotateVisible, scaleVisible, transformVisible } from '../shared/editModes.ts'
import { rotationSnapCoarse, rotationSnapDegrees, rotationSnapStepOf, snapModifierHeld } from '../shared/snapping.ts'
import { movedEntityPoseOf, scaledEntityPoseOf, turnedEntityPoseOf, type EntityPose } from './entityTransform.ts'
import { makeGizmoOpaque } from './gizmo/opaque.ts'
import { GAME_TURN } from './gizmo/frame.ts'
import { createPressGuard } from './gizmo/press.ts'
import { steeredScaleOf } from './gizmo/scale.ts'
import {
  movedGamePositionOf,
  scaledGamePositionAroundPivotOf,
  scaledRadiiOf,
  scaleFactorOf,
  turnedGamePositionAroundPivotOf,
} from './lightTransform.ts'
import { createSelectionBox, displaySelectionBoxOf, selectionBoxOf } from './selectionBox.ts'
import { createSelectionDrag, type SelectionDragTransform } from './selectionDrag.ts'
import {
  boxSurfaceAnchorOf,
  boxSurfacePointOf,
  gizmoPlaceOf,
  pointOfBoxSurfaceAnchor,
  type BoxSurfaceAnchor,
} from './gizmoPlace.ts'
import { movedSpawnOf, scaledSpawnOf, turnedSpawnAroundPivotOf } from './spawnTransform.ts'

/**
 * The crosshair of the walkable view: the middle of it, in normalized device coordinates.
 */
const CROSSHAIR = new Vector2(0, 0)

/**
 * What the common gizmo reads from the view.
 */
export type SelectionGizmoOptions = {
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
   * Asks the view for a frame, so a moved gizmo or a moved selection is drawn.
   */
  readonly onRender: () => void
  /**
   * Reads the local box of the model of an entity, when the view has it.
   *
   * @remarks
   * The box around the models gives the center the selection box stands on. The models arrive after the level, so the
   * box may be missing when the selection is made; the view refreshes the gizmo when they arrive.
   *
   * @param index The index of the entity in the DLF.
   *
   * @returns The local box, or `undefined` while the model is not loaded.
   */
  readonly localBoundsOf: (index: number) => Box3 | undefined
  /**
   * Reads the local box of the model of the player, when the view has it.
   *
   * @returns The local box, or `undefined` while the model is not loaded.
   */
  readonly playerLocalBoundsOf: () => Box3 | undefined
}

/**
 * The common gizmo of the selection: one handle for every kind of item.
 */
export type SelectionGizmo = {
  /**
   * Puts the handle on its place again, on the camera of the frame: the place is read through the camera, so a camera
   * that turns moves it, while the box and the pivot stay on the selection.
   */
  readonly place: () => void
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
   * Reads the selection and the models again: a model arrived or went, and the box and the pivot follow it.
   */
  readonly refresh: () => void
  /**
   * Frees the gizmo and takes it out of the scene.
   */
  readonly dispose: () => void
}

/**
 * The pose an entity has in the level.
 *
 * @param map The level to read.
 * @param index The entity, by its index in the DLF.
 *
 * @returns The pose, with vectors and angles of its own, or `undefined` when the level has no such entity.
 */
function entityPoseOf(map: ArxMap, index: number): EntityPose | undefined {
  const entity = map.entities[index]

  if (entity === undefined) {
    return undefined
  }

  return {
    position: { x: entity.position.x, y: entity.position.y, z: entity.position.z },
    orientation: { a: entity.orientation.a, b: entity.orientation.b, g: entity.orientation.g },
  }
}

/**
 * Tells whether two angles are the same on the circle.
 *
 * @param one The first angle, in degrees.
 * @param other The second angle, in degrees.
 *
 * @returns True when the two angles point the same way.
 */
function sameAngleOf(one: number, other: number): boolean {
  return Math.abs(((one - other + 540) % 360) - 180) < 1e-9
}

/**
 * Tells whether two poses hold the same place and the same angles.
 *
 * @param one The first pose.
 * @param other The second pose.
 *
 * @returns True when the two poses are the same.
 */
function sameEntityPoseOf(one: EntityPose, other: EntityPose): boolean {
  return (
    one.position.x === other.position.x &&
    one.position.y === other.position.y &&
    one.position.z === other.position.z &&
    sameAngleOf(one.orientation.a, other.orientation.a) &&
    sameAngleOf(one.orientation.b, other.orientation.b) &&
    sameAngleOf(one.orientation.g, other.orientation.g)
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
    sameAngleOf(one.yaw, other.yaw)
  )
}

/**
 * Tells whether the gesture has come back to where it started.
 *
 * @param mode What the gizmo does now.
 * @param transform The transform of the gesture since the press.
 *
 * @returns True when the transform of the gesture is the identity.
 */
function identityTransformOf(
  mode: 'rotate' | 'scale' | 'translate' | undefined,
  transform: SelectionDragTransform,
): boolean {
  if (mode === undefined) {
    return false
  }

  if (mode === 'rotate') {
    return Math.abs(transform.turn.w) > 1 - 1e-9
  }

  if (mode === 'scale') {
    return transform.scale.x === 1 && transform.scale.y === 1 && transform.scale.z === 1
  }

  return transform.translation.x === 0 && transform.translation.y === 0 && transform.translation.z === 0
}

/**
 * Tells whether a light changed the place or the two radii the gizmo writes.
 *
 * @param before The light before the drag.
 * @param after The light after the drag.
 *
 * @returns True when the two lights differ in what the gizmo moves.
 */
function lightMovedOf(before: ArxLight, after: ArxLight): boolean {
  return (
    before.position.x !== after.position.x ||
    before.position.y !== after.position.y ||
    before.position.z !== after.position.z ||
    before.fallStart !== after.fallStart ||
    before.fallEnd !== after.fallEnd
  )
}

/**
 * Builds the common gizmo of the selection: one handle and one yellow box for every kind of item.
 *
 * @remarks
 * The **box and the pivot** stand in the center of the box of the whole selection (the faces, the lights, the entities
 * and the spawn of the player together), and the box is the axis-aligned box of the whole selection. The **handle**
 * follows the camera on the three faces of that box toward the camera, whatever kind of item is selected (see `place`).
 * The four kinds have one `TransformControls`, one proxy and one step of the history: a drag of the translate, the
 * rotate or the scale mode moves, turns or scales every selected item together, and the rings and arrows of the handle
 * are on the followed point while the turn and the scale go around the pivot (2026-12-17, the owner).
 *
 * The turn of the whole selection is a rigid turn around the pivot. The faces turn their corners, the entities turn
 * their place and their orientation, the lights turn their place, and the spawn turns its place and its yaw (the player
 * has a yaw only, so a selection with the spawn shows the vertical ring only). The scale moves the places of the
 * entities, of the lights and of the spawn away from the pivot, scales the corners of the faces, and scales the two
 * radii of the lights: the models of an entity and of the player keep their own size.
 *
 * The **snaps of the translate** are the ones of the faces: when the selection holds faces, the corners of the faces
 * snap to the vertices, the edges and the planes of the level, and the whole selection follows the snapped offset. The
 * rotate keeps the snap step of the rotate gizmo (15 degrees by default, 45 with the coarse switch; Shift negates it).
 *
 * The yellow box is drawn whenever the selection holds something, even when the author put the modes away: it is the
 * frame of what the selection is. The gizmo can not be grabbed while the camera holds the pointer.
 *
 * @param options What the gizmo reads from the view.
 *
 * @returns The handle of the gizmo: the place, the lock switch, the lock guard, the refresh and the dispose.
 */
export function createSelectionGizmo(options: SelectionGizmoOptions): SelectionGizmo {
  const controls = new TransformControls(options.camera, options.canvas)
  const proxy = new Object3D()
  const selectionBox = createSelectionBox()
  const helper = controls.getHelper()

  proxy.name = 'selection-gizmo-proxy'
  helper.name = 'selection-gizmo-helper'

  controls.setMode('translate')
  // the proxy carries the frame of the game, so the arrows point the way the compass and the readout do
  controls.setSpace('local')

  // the handles keep the colors of three: no difference blend, and no translucent state (2026-12-17, the owner)
  makeGizmoOpaque(helper)

  /**
   * Writes the snap the rings use now.
   *
   * @remarks
   * The faces keep the snap setting of the rotate gizmo (15 degrees by default), and the 45 degree step while the
   * coarse switch is on; Shift negates the switch. A selection of the point-like kinds keeps the free turn of the
   * entity gizmo, with the 45 degree step of Shift or the coarse switch: these kinds had no snap step of their own
   * before the common gizmo (2026-12-06, the owner).
   */
  function applyRotationSnap(): void {
    const step = rotationSnapStepOf(
      selectionStore.faces.value.size > 0,
      rotationSnapCoarse.value,
      snapModifierHeld.value,
    )

    if (step === undefined) {
      controls.setRotationSnap(null)

      return
    }

    controls.setRotationSnap(MathUtils.degToRad(step))
  }

  applyRotationSnap()
  const stopSnapSetting = watch(
    [rotationSnapDegrees, rotationSnapCoarse, snapModifierHeld, selectionStore.faces],
    applyRotationSnap,
  )

  options.scene.add(selectionBox.object)
  options.scene.add(helper)
  options.scene.add(proxy)

  let dragging = false
  const pressGuard = createPressGuard()
  /**
   * What the gizmo does now, or `undefined` when the author put every mode away.
   */
  let mode: 'rotate' | 'scale' | 'translate' | undefined
  /**
   * The faces of the selection, in the order the store keeps them.
   */
  let faces: number[] = []
  /**
   * The center of the box in the coordinates of the level, for the faces.
   */
  let facePivot: ArxVector3 | undefined
  /**
   * The center of the box in the world of the view: the pivot of the turn and the scale, and the place the box keeps.
   */
  const pivotWorld = new Vector3()
  /**
   * The box of the whole selection, in the world of the view.
   */
  let selectionAabb: Box3 | undefined
  /**
   * The point of the surface of the box the handle stands on.
   */
  let anchor: BoxSurfaceAnchor | undefined
  /**
   * The camera the handle was placed through.
   */
  const placedCamera = { position: new Vector3(), quaternion: new Quaternion(), known: false }
  /**
   * The selection the anchor was read from: a new set is a new selection.
   */
  let placedFaces: ReadonlySet<number> | undefined
  let placedLights: ReadonlySet<number> | undefined
  let placedEntities: ReadonlySet<number> | undefined
  let placedSpawn: boolean | undefined
  /**
   * The level and the number of its faces the anchor was read from: a delete or an insert moves the faces of the list.
   */
  let placedMap: ArxMap | undefined
  let placedPolygonCount: number | undefined
  /**
   * The place of the proxy, of the pivot and of the box at the press.
   */
  const startProxy = new Vector3()
  const startPivot = new Vector3()
  const startBoxPosition = new Vector3()
  const startBoxQuaternion = new Quaternion()
  const startBoxScale = new Vector3()
  const startQuaternion = new Quaternion()
  let startLights: Array<{ readonly index: number; readonly light: ArxLight }> = []
  let startEntities: Array<{ readonly index: number; readonly pose: EntityPose }> = []
  let startSpawn: PlayerSpawn | undefined

  const faceDrag = createSelectionDrag({
    scene: options.scene,
    camera: options.camera,
    canvas: options.canvas,
    controls,
    proxy,
    pressGuard,
    level: () => {
      return levelStore.map.value
    },
    faces: () => {
      return faces
    },
    mode: () => {
      return mode
    },
    pivotOf: () => {
      return facePivot
    },
  })

  /**
   * The mode the switches of the edit ask for, or `undefined` when every one of them is off.
   *
   * @returns The mode of the gizmo.
   */
  function wantedMode(): 'rotate' | 'scale' | 'translate' | undefined {
    if (rotateVisible.value) {
      return 'rotate'
    }

    if (scaleVisible.value) {
      return 'scale'
    }

    if (transformVisible.value) {
      return 'translate'
    }

    return undefined
  }

  /**
   * Tells whether the camera stands where the handle was placed.
   *
   * @returns True when the handle has the camera it was placed through.
   */
  function cameraIsStill(): boolean {
    return (
      placedCamera.known &&
      options.camera.position.equals(placedCamera.position) &&
      options.camera.quaternion.equals(placedCamera.quaternion)
    )
  }

  /**
   * Reads the camera the handle was placed through.
   */
  function rememberCamera(): void {
    placedCamera.position.copy(options.camera.position)
    placedCamera.quaternion.copy(options.camera.quaternion)
    placedCamera.known = true
  }

  /**
   * Holds the proxy in the gizmo.
   */
  function attachProxy(): void {
    if (controls.object !== proxy) {
      controls.attach(proxy)
    }
  }

  /**
   * Puts the handle on the point of its anchor, when that point is on the view.
   *
   * @remarks
   * The anchor is a point of the surface of the box of the selection, so a step of the history (a drag, a turn, a scale,
   * an undo) or a model that arrives moves the point with the box: the handle goes with it without reading a new point
   * (2026-11-27, the owner). A point that left the view hides the handle instead of pulling it to the margin
   * (2026-12-17, the owner).
   *
   * @returns True when the handle stands on a point.
   */
  function placeOnAnchor(): boolean {
    if (anchor === undefined || selectionAabb === undefined) {
      return false
    }

    const place = gizmoPlaceOf(options.camera, pointOfBoxSurfaceAnchor(anchor, selectionAabb))

    if (place === undefined) {
      return false
    }

    attachProxy()
    proxy.position.copy(place)
    rememberCamera()

    return true
  }

  /**
   * Puts the handle on the surface of the box under the crosshair.
   *
   * @remarks
   * The box of the whole selection gives the surface, and the three faces of it toward the camera cover the silhouette:
   * the handle glides on those faces under the crosshair, and when the crosshair is beside the box it takes the point
   * nearest to it on the same surface (2026-12-17, the owner).
   *
   * @returns True when the handle stands on the box.
   */
  function placeOnBoxSurface(): boolean {
    if (selectionAabb === undefined) {
      return false
    }

    const point = boxSurfacePointOf(selectionAabb, options.camera, CROSSHAIR)

    if (point === undefined) {
      return false
    }

    anchor = boxSurfaceAnchorOf(point, selectionAabb)

    return placeOnAnchor()
  }

  /**
   * Puts the handle on its place again, on the camera of the frame.
   *
   * @remarks
   * The handle stands on the surface of the box of the selection: under the crosshair when the camera looks at the box,
   * and otherwise at the point of that surface nearest to the crosshair (see `boxSurfacePointOf`). A new point is read
   * only when the camera moved or the selection changed: until then the handle goes with the point of the box it holds
   * (2026-11-27, the owner).
   *
   * A box that is not in front of the camera, or whose surface point is off the view, hides the handle: it is not pulled
   * to the margin (2026-12-17, the owner). The drag owns the place of the proxy (its position is the start of the
   * gesture), so the follow waits for the release of it.
   */
  function place(): void {
    if (dragging || mode === undefined || selectionAabb === undefined || levelStore.map.value === undefined) {
      return
    }

    if (anchor !== undefined && cameraIsStill() && placeOnAnchor()) {
      return
    }

    anchor = undefined

    if (placeOnBoxSurface()) {
      return
    }

    controls.detach()
    placedCamera.known = false
  }

  /**
   * Puts the box and the pivot on the selection, and the handle on its followed point.
   *
   * @remarks
   * The box and the pivot are the whole selection and are drawn whenever the selection is not empty, whatever the edit
   * mode is. The handle follows the camera on the surface of the box, and the modes of the edit decide whether it is
   * attached to the proxy.
   */
  function sync(): void {
    if (dragging) {
      return
    }

    const map = levelStore.map.value
    const selectedFaces = selectionStore.faces.value
    const selectedLights = selectionStore.lights.value
    const selectedEntities = selectionStore.entities.value
    const selectedSpawn = selectionStore.spawn.value

    faces = [...selectedFaces]

    // a new selection takes the handle to a point of it (the point of the old one may not be in the new selection at
    // all), and so does a level with another number of faces: a delete or an insert moves the faces of the list
    if (
      map !== placedMap ||
      selectedFaces !== placedFaces ||
      selectedLights !== placedLights ||
      selectedEntities !== placedEntities ||
      selectedSpawn !== placedSpawn ||
      map?.polygons.length !== placedPolygonCount
    ) {
      anchor = undefined
      placedCamera.known = false
    }

    placedMap = map
    placedFaces = selectedFaces
    placedLights = selectedLights
    placedEntities = selectedEntities
    placedSpawn = selectedSpawn
    placedPolygonCount = map?.polygons.length

    if (map === undefined) {
      controls.detach()
      selectionBox.object.visible = false
      facePivot = undefined
      mode = undefined
      anchor = undefined
      selectionAabb = undefined
      placedCamera.known = false
      options.onRender()

      return
    }

    const selection = selectionBoxOf({
      entities: selectionStore.entities.value,
      faces: selectionStore.faces.value,
      lights: selectionStore.lights.value,
      localBoundsOf: options.localBoundsOf,
      map,
      playerLocalBoundsOf: options.playerLocalBoundsOf(),
      spawn: selectionStore.spawn.value,
    })

    if (selection === undefined) {
      controls.detach()
      selectionBox.object.visible = false
      facePivot = undefined
      mode = undefined
      anchor = undefined
      selectionAabb = undefined
      placedCamera.known = false
      options.onRender()

      return
    }

    const center = selection.box.getCenter(new Vector3())
    const displayed = displaySelectionBoxOf(selection.box)

    pivotWorld.copy(center)
    selectionAabb = selection.box
    facePivot = {
      x: map.scenePosition.x - center.x,
      y: map.scenePosition.y - center.y,
      z: map.scenePosition.z + center.z,
    }

    proxy.quaternion.copy(GAME_TURN)
    proxy.scale.set(1, 1, 1)

    selectionBox.object.visible = true
    selectionBox.object.position.copy(center)
    selectionBox.object.quaternion.identity()
    selectionBox.object.scale.copy(displayed.getSize(new Vector3()))

    const wanted = wantedMode()

    if (wanted === undefined) {
      controls.detach()
      mode = undefined
      anchor = undefined
      placedCamera.known = false
      options.onRender()

      return
    }

    if (mode !== wanted) {
      controls.setMode(wanted)
      mode = wanted
    }

    const spawnSelected = selectionStore.spawn.value

    // the player has no pitch nor roll: the turn of a selection with the spawn is around the vertical axis only
    const yOnly = wanted === 'rotate' && spawnSelected

    controls.showX = !yOnly
    controls.showY = true
    controls.showZ = !yOnly

    place()
    options.onRender()
  }

  /**
   * Reads the transform of the gesture from the faces or, when there are none, from the proxy.
   *
   * @returns The whole transform of the gesture, or `undefined` when nothing decides it.
   */
  function transformOfDrag(): SelectionDragTransform | undefined {
    if (faces.length > 0) {
      return faceDrag.update()
    }

    const identityScale = { x: 1, y: 1, z: 1 }
    const noTranslation = { x: 0, y: 0, z: 0 }

    if (mode === 'rotate') {
      const turn = proxy.quaternion.clone().multiply(startQuaternion.clone().invert())

      return { scale: identityScale, translation: noTranslation, turn }
    }

    if (mode === 'scale') {
      const total = steeredScaleOf({ x: proxy.scale.x, y: proxy.scale.y, z: proxy.scale.z }, controls.axis === 'XYZ')

      proxy.scale.set(total.x, total.y, total.z)

      return { scale: total, translation: noTranslation, turn: new Quaternion() }
    }

    const offset = new Vector3().subVectors(proxy.position, startProxy)

    return { scale: identityScale, translation: arxVector3toVector3(offset), turn: new Quaternion() }
  }

  /**
   * Writes the selected lights for the frame of the drag.
   *
   * @param map The level of the selection.
   * @param transform The transform of the gesture.
   */
  function applyLightsOf(map: ArxMap, transform: SelectionDragTransform): void {
    const changes: LightPaletteChange[] = []
    const identity = identityTransformOf(mode, transform)
    let factor = 1

    if (mode === 'scale') {
      factor = scaleFactorOf(new Vector3(transform.scale.x, transform.scale.y, transform.scale.z))
    }

    for (const entry of startLights) {
      const light = map.lights[entry.index]

      if (light === undefined) {
        continue
      }

      const before = cloneLightOf(light)

      if (identity) {
        light.position = { x: entry.light.position.x, y: entry.light.position.y, z: entry.light.position.z }
        light.fallStart = entry.light.fallStart
        light.fallEnd = entry.light.fallEnd
      } else if (mode === 'rotate') {
        light.position = turnedGamePositionAroundPivotOf(entry.light.position, startPivot, transform.turn)
      } else if (mode === 'scale') {
        light.position = scaledGamePositionAroundPivotOf(
          entry.light.position,
          startPivot,
          new Vector3(transform.scale.x, transform.scale.y, transform.scale.z),
        )
        const radii = scaledRadiiOf(entry.light.fallStart, entry.light.fallEnd, factor)

        light.fallStart = radii.fallStart
        light.fallEnd = radii.fallEnd
      } else {
        light.position = movedGamePositionOf(entry.light.position, arxVector3toVector3(transform.translation))
      }

      changes.push({ after: light, before })
    }

    if (changes.length > 0) {
      refreshLightPalette(map, changes)
    }

    touchLights()
  }

  /**
   * Writes the selected entities for the frame of the drag.
   *
   * @param map The level of the selection.
   * @param transform The transform of the gesture.
   */
  function applyEntitiesOf(map: ArxMap, transform: SelectionDragTransform): void {
    const changes: Array<{ readonly index: number; readonly position: ArxVector3; readonly orientation: ArxRotation }> =
      []
    const identity = identityTransformOf(mode, transform)

    for (const entry of startEntities) {
      if (map.entities[entry.index] === undefined) {
        continue
      }

      let pose: EntityPose

      if (identity) {
        pose = {
          position: { x: entry.pose.position.x, y: entry.pose.position.y, z: entry.pose.position.z },
          orientation: {
            a: entry.pose.orientation.a,
            b: entry.pose.orientation.b,
            g: entry.pose.orientation.g,
          },
        }
      } else if (mode === 'rotate') {
        pose = turnedEntityPoseOf(entry.pose, startPivot, transform.turn)
      } else if (mode === 'scale') {
        pose = scaledEntityPoseOf(
          entry.pose,
          startPivot,
          new Vector3(transform.scale.x, transform.scale.y, transform.scale.z),
        )
      } else {
        pose = movedEntityPoseOf(entry.pose, arxVector3toVector3(transform.translation))
      }

      changes.push({ index: entry.index, orientation: pose.orientation, position: pose.position })
    }

    if (changes.length > 0) {
      map.setEntityTransforms(changes)
    }

    touchEntities()
  }

  /**
   * Writes the spawn of the player for the frame of the drag.
   *
   * @param map The level of the selection.
   * @param transform The transform of the gesture.
   */
  function applySpawnOf(map: ArxMap, transform: SelectionDragTransform): void {
    if (startSpawn === undefined) {
      return
    }

    if (identityTransformOf(mode, transform)) {
      setPlayerSpawn(map, startSpawn)

      return
    }

    if (mode === 'rotate') {
      setPlayerSpawn(map, turnedSpawnAroundPivotOf(startSpawn, startPivot, transform.turn))

      return
    }

    if (mode === 'scale') {
      setPlayerSpawn(
        map,
        scaledSpawnOf(startSpawn, startPivot, new Vector3(transform.scale.x, transform.scale.y, transform.scale.z)),
      )

      return
    }

    setPlayerSpawn(map, movedSpawnOf(startSpawn, arxVector3toVector3(transform.translation)))
  }

  /**
   * Writes every kind that is not a face for the frame of the drag.
   *
   * @param transform The transform of the gesture.
   */
  function applyOtherKindsOf(transform: SelectionDragTransform): void {
    const map = levelStore.map.value

    if (map === undefined || mode === undefined) {
      return
    }

    if (startSpawn === undefined && startLights.length === 0 && startEntities.length === 0) {
      return
    }

    pressGuard.touch()

    if (startLights.length > 0) {
      applyLightsOf(map, transform)
    }

    if (startEntities.length > 0) {
      applyEntitiesOf(map, transform)
    }

    if (startSpawn !== undefined) {
      applySpawnOf(map, transform)
    }
  }

  /**
   * Puts the box of the selection on the place of the gesture, around the pivot.
   *
   * @remarks
   * The box is a child of the scene, not of the proxy: the proxy carries the handle on the followed point, while the box
   * stays around the pivot. A drag moves, turns or scales the box the way it does the selection, so the frame of it
   * reads with the art during the gesture (2026-12-17, the owner).
   *
   * @param transform The transform of the gesture.
   */
  function updateBoxOfDrag(transform: SelectionDragTransform): void {
    if (mode === 'translate') {
      selectionBox.object.position.copy(startBoxPosition).add(arxVector3toVector3(transform.translation))
      selectionBox.object.quaternion.copy(startBoxQuaternion)
      selectionBox.object.scale.copy(startBoxScale)

      return
    }

    if (mode === 'rotate') {
      selectionBox.object.position.copy(startBoxPosition)
      selectionBox.object.quaternion.copy(transform.turn).multiply(startBoxQuaternion)
      selectionBox.object.scale.copy(startBoxScale)

      return
    }

    if (mode === 'scale') {
      selectionBox.object.position.copy(startBoxPosition)
      selectionBox.object.quaternion.copy(startBoxQuaternion)
      selectionBox.object.scale.set(
        startBoxScale.x * transform.scale.x,
        startBoxScale.y * transform.scale.y,
        startBoxScale.z * transform.scale.z,
      )
    }
  }

  /**
   * Starts a drag: the poses, the places and the frame of the selection at the press.
   */
  function onMouseDown(): void {
    const map = levelStore.map.value

    if (map === undefined || mode === undefined) {
      return
    }

    dragging = true
    startProxy.copy(proxy.position)
    startPivot.copy(pivotWorld)
    startBoxPosition.copy(selectionBox.object.position)
    startBoxQuaternion.copy(selectionBox.object.quaternion)
    startBoxScale.copy(selectionBox.object.scale)
    startQuaternion.copy(proxy.quaternion)

    if (faces.length > 0) {
      faceDrag.start()
    }

    const lights: Array<{ readonly index: number; readonly light: ArxLight }> = []

    for (const index of [...selectionStore.lights.value].toSorted((one, other) => {
      return one - other
    })) {
      const light = map.lights[index]

      if (light !== undefined) {
        lights.push({ index, light: cloneLightOf(light) })
      }
    }

    startLights = lights

    const entities: Array<{ readonly index: number; readonly pose: EntityPose }> = []

    for (const index of [...selectionStore.entities.value].toSorted((one, other) => {
      return one - other
    })) {
      const pose = entityPoseOf(map, index)

      if (pose !== undefined) {
        entities.push({ index, pose })
      }
    }

    startEntities = entities
    startSpawn = undefined

    if (selectionStore.spawn.value) {
      startSpawn = playerSpawnOf(map)
    }
  }

  /**
   * Writes the selection on every frame of the drag, so the faces, the lights, the entities and the spawn follow the
   * handle together.
   */
  function onObjectChange(): void {
    if (!dragging || mode === undefined) {
      return
    }

    const transform = transformOfDrag()

    if (transform === undefined) {
      return
    }

    applyOtherKindsOf(transform)
    updateBoxOfDrag(transform)
    options.onRender()
  }

  /**
   * Builds the record of the drag from the kinds it moved.
   *
   * @param faceRecord The record of the faces, when the drag had faces.
   * @param lights The lights of the press.
   * @param entities The entities of the press.
   * @param spawnBefore The spawn of the press, when the player was in the selection.
   *
   * @returns The one record of the drag, or `undefined` when nothing changed.
   */
  function recordOfDragOf(
    faceRecord: HistoryRecord | undefined,
    lights: ReadonlyArray<{ readonly index: number; readonly light: ArxLight }>,
    entities: ReadonlyArray<{ readonly index: number; readonly pose: EntityPose }>,
    spawnBefore: PlayerSpawn | undefined,
  ): HistoryRecord | undefined {
    const map = levelStore.map.value

    if (map === undefined) {
      return undefined
    }

    const lightEdits: Array<{ readonly index: number; readonly before: ArxLight; readonly after: ArxLight }> = []

    for (const entry of lights) {
      const light = map.lights[entry.index]

      if (light !== undefined && lightMovedOf(entry.light, light)) {
        lightEdits.push({ after: light, before: entry.light, index: entry.index })
      }
    }

    let lightRecord: HistoryRecord | undefined

    if (lightEdits.length > 0) {
      lightRecord = createSetLightRecord(lightEdits)
    }

    const entityEdits: Array<{ readonly index: number; readonly before: EntityPose; readonly after: EntityPose }> = []

    for (const entry of entities) {
      const after = entityPoseOf(map, entry.index)

      if (after !== undefined && !sameEntityPoseOf(entry.pose, after)) {
        entityEdits.push({ after, before: entry.pose, index: entry.index })
      }
    }

    let spawnAfter: PlayerSpawn | undefined
    let spawnChanged = false

    if (spawnBefore !== undefined) {
      spawnAfter = playerSpawnOf(map)
      spawnChanged = !sameSpawnOf(spawnBefore, spawnAfter)
    }

    let entityRecord: HistoryRecord | undefined

    if (entityEdits.length > 0) {
      if (spawnChanged && spawnBefore !== undefined && spawnAfter !== undefined) {
        entityRecord = createSetEntityAndSpawnTransformRecord(entityEdits, spawnBefore, spawnAfter)
      } else {
        entityRecord = createSetEntityTransformRecord(entityEdits)
      }
    } else if (spawnChanged && spawnBefore !== undefined && spawnAfter !== undefined) {
      entityRecord = createSetSpawnRecord(spawnBefore, spawnAfter)
    }

    const records: HistoryRecord[] = [faceRecord, lightRecord, entityRecord].filter((part): part is HistoryRecord => {
      return part !== undefined
    })

    if (records.length === 1) {
      return records[0]
    }

    if (records.length > 1) {
      return createCompositeRecord(records)
    }

    return undefined
  }

  /**
   * Ends a drag: one step holds the move, the turn or the scale of the whole selection.
   *
   * @remarks
   * The record of the step is the face record of the face drag and the records of the lights, the entities and the
   * spawn. A gesture that touched one kind gets its own record, the way it always did; a gesture that touched more than
   * one kind gets a composite record, so one undo takes the whole drag back.
   */
  function onMouseUp(): void {
    pressGuard.touch()

    if (!dragging) {
      return
    }

    dragging = false

    const map = levelStore.map.value
    const faceRecord = faceDrag.end()
    const lights = startLights
    const entities = startEntities
    const spawnBefore = startSpawn

    startLights = []
    startEntities = []
    startSpawn = undefined

    if (map === undefined) {
      sync()

      return
    }

    const record = recordOfDragOf(faceRecord, lights, entities, spawnBefore)

    if (record !== undefined) {
      const command = commandOf(record, map)

      if (command !== undefined) {
        pressGuard.touch()
        runStep(command)
      }
    }

    sync()
  }

  const stop = watch(
    [
      levelStore.map,
      selectionStore.faces,
      selectionStore.lights,
      selectionStore.entities,
      selectionStore.spawn,
      levelRevision,
      lightsRevision,
      entitiesRevision,
      spawnRevision,
      transformVisible,
      rotateVisible,
      scaleVisible,
    ],
    sync,
    { immediate: true },
  )

  controls.addEventListener('change', options.onRender)
  controls.addEventListener('objectChange', onObjectChange)
  controls.addEventListener('mouseDown', onMouseDown)
  controls.addEventListener('mouseUp', onMouseUp)

  return {
    place,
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
      faceDrag.dispose()
      controls.removeEventListener('change', options.onRender)
      controls.removeEventListener('objectChange', onObjectChange)
      controls.removeEventListener('mouseDown', onMouseDown)
      controls.removeEventListener('mouseUp', onMouseUp)
      controls.detach()
      controls.dispose()
      options.scene.remove(selectionBox.object)
      selectionBox.dispose()
      options.scene.remove(helper)
      options.scene.remove(proxy)
    },
  }
}
