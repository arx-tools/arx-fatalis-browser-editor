import { MathUtils, Object3D, Quaternion, Vector2, Vector3, type Camera, type Scene } from 'three'
import { TransformControls } from 'three/addons/controls/TransformControls.js'
import { watch } from 'vue'
import type { ArxMap } from '../../../../generator/ArxMap.ts'
import { arxVector3toVector3 } from '../../../../generator/meshes.ts'
import { levelRevision } from '../../../modules/level/edit/editing.ts'
import { levelStore } from '../../../modules/level/edit/levelStore.ts'
import { selectionStore } from '../../../modules/selection/selectionStore.ts'
import { rotateVisible, scaleVisible, transformVisible } from '../shared/editModes.ts'
import { rotationSnapDegrees, rotationSnapFor, snapModifierHeld } from '../shared/snapping.ts'
import { GAME_TURN } from './gizmo/frame.ts'
import { createPressGuard } from './gizmo/press.ts'
import {
  anchorOfPoint,
  isOnView,
  nearestSurfaceIndexOf,
  pointOfAnchor,
  surfaceOf,
  type Surface,
  type SurfaceAnchor,
} from './gizmoPlace.ts'
import type { SurfaceHit } from './polygonSelection.ts'
import { createSelectionDrag } from './selectionDrag.ts'
import { selectionCenterOf } from './selectionCenter.ts'

/**
 * The crosshair of the walkable view: the middle of it, in normalized device coordinates.
 */
const CROSSHAIR = new Vector2(0, 0)

/**
 * What the gizmo reads from the widget.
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
   * Asks the view for a frame, so a moved gizmo or a dragged selection is drawn.
   */
  readonly onRender: () => void
  /**
   * Reads the faces of the level under a point of the view, with the point of each, nearest first.
   *
   * @remarks
   * The handle stands on the surface of the selection, and the place the author looks at is the point of the face under
   * the crosshair: the handle takes the nearest face of that ray that is one of the selected ones, and falls back on the
   * points of the selected faces when the ray meets none of them (see `place`). The ray is read to its end, so a mesh
   * that covers the selection does not take the handle away from it.
   *
   * @returns The faces and the point of each, nearest first; empty when the ray meets nothing.
   */
  readonly surfaceAt?: (point: Vector2) => readonly SurfaceHit[]
}

/**
 * The move gizmo of the selection.
 */
export type SelectionGizmo = {
  /**
   * Puts the handle on its place again, on the camera of the frame: the place is read through the camera, so a camera
   * that turns moves it.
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
   * @returns False just after a drag of the gizmo, so the click that ends it does not lock the camera. A plain click
   * on the gizmo (one that moved nothing) is a click of the view, and it locks.
   */
  readonly canLock: () => boolean
  /**
   * Frees the gizmo and takes it out of the scene.
   */
  readonly dispose: () => void
}

/**
 * Builds the gizmo that moves the selected faces along the three axes of the scene.
 *
 * @remarks
 * The gizmo of three (`TransformControls`) is attached to a proxy that **stands on the surface of the selection**; the
 * proxy is the only object it moves, and the drag writes the corners of the selected faces from it. The axes are the
 * **game's**, the same frame the compass of the corner shows: the proxy stands turned by {@link GAME_TURN}, so the
 * arrows point where the readout and the url say (the green Y down the game's Y), and a drag moves the level the way
 * the arrow points.
 *
 * The drag writes the model on every frame (the view follows it), and the step of the history goes on the stack when
 * the pointer is let go: the model is taken back to the start of the drag first, so the one command adds the whole
 * offset once. The surface the handle stands on is read again when the selection or the level changes, and every frame
 * of the camera puts the handle where the camera looks at (see `place`); the gizmo is hidden while nothing is selected
 * or while the author hid it with `E` (`transformVisible`), and it can not be grabbed while the camera holds the
 * pointer (Escape releases it).
 *
 * @param options What the gizmo reads from the widget.
 *
 * @returns The handle of the gizmo: the lock switch, the lock guard and the dispose.
 */
export function createSelectionGizmo(options: SelectionGizmoOptions): SelectionGizmo {
  const controls = new TransformControls(options.camera, options.canvas)
  const proxy = new Object3D()
  const helper = controls.getHelper()

  controls.setMode('translate')
  // the proxy carries the frame of the game, so the gizmo of every mode turns with it
  controls.setSpace('local')

  // the step of the turn is a setting: 15 degrees by default, 45 while Shift is held. The gizmo reads it on every
  // press, so a change of the setting (or the key) needs no rebuild of the controls.
  /**
   * Writes the snap the gizmo uses now.
   */
  function applyRotationSnap(): void {
    controls.setRotationSnap(MathUtils.degToRad(rotationSnapFor(snapModifierHeld.value)))
  }

  applyRotationSnap()
  const stopSnapSetting = watch([rotationSnapDegrees, snapModifierHeld], applyRotationSnap)

  options.scene.add(helper)
  options.scene.add(proxy)

  const pressGuard = createPressGuard()
  let map: ArxMap | undefined
  let faces: number[] = []
  /**
   * Which gizmo the selection carries, or `undefined` when the author put both of them away with `E` and `Q`.
   */
  let mode: 'rotate' | 'scale' | 'translate' | undefined
  /**
   * The points of the selection the handle may stand on, sampled when the selection is read.
   *
   * @remarks
   * A camera that moves reads the place of the handle again, and a big selection has too many faces to project them
   * all: the points are sampled here (see `surfaceOf`), and the frames of the camera walk the samples. A still camera
   * reads nothing.
   */
  let surface: Surface | undefined
  /**
   * The point of the selection the handle stands on.
   *
   * @remarks
   * The handle is a point of the mesh: the drag, the step of the history and its undo move the corners of the face, and
   * the handle goes with them. It stays that point until the camera moves or the selection changes, which is when a new
   * point is read (2026-11-27, the owner).
   */
  let anchor: SurfaceAnchor | undefined
  /**
   * The camera the anchor was read through.
   *
   * @remarks
   * A still camera leaves the handle on the point it has, whatever the step of an edit does under it: only a camera
   * that moved (or a new selection) reads a new point. The position and the turn of it are the read of a frame.
   */
  const placedCamera = { position: new Vector3(), quaternion: new Quaternion(), known: false }
  /**
   * The selection the anchor was read from, by the set the store keeps it in: a new set is a new selection.
   */
  let placedSelection: ReadonlySet<number> | undefined
  /**
   * How many faces the level had when the anchor was read: a delete or an insert moves the faces of the list.
   */
  let placedPolygonCount: number | undefined

  const drag = createSelectionDrag({
    scene: options.scene,
    camera: options.camera,
    canvas: options.canvas,
    controls,
    proxy,
    pressGuard,
    level: (): ArxMap | undefined => {
      return map
    },
    faces: (): readonly number[] => {
      return faces
    },
    mode: (): 'rotate' | 'scale' | 'translate' | undefined => {
      return mode
    },
    // eslint-disable-next-line no-use-before-define -- the drag calls it only at a release, long after the setup
    onStep: sync,
  })

  /**
   * The gizmo the switches of the edit modes ask for, or `undefined` when neither is on.
   *
   * @remarks
   * The two modes are exclusive: `editModes.ts` puts the other one away when one comes on, so the order here only
   * decides which one a state with both of them on (a stored value of an older build) shows.
   *
   * @returns The mode of the gizmo.
   */
  function wantedMode(): 'rotate' | 'scale' | 'translate' | undefined {
    // the store keeps two of them apart, so a state with two of them on is not one this build makes: the order is what
    // an old value would fall back on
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
   * Tells whether the camera stands where the anchor of the handle was read.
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
   * Puts the handle on a point of the selection, and reads the anchor of it.
   *
   * @param point The point, in the world.
   * @param face The face of the point in the level.
   * @param offset The scene position of the level, which the world subtracts.
   *
   * @returns True when the handle stands on the point; false when the face is not one this build reads.
   */
  function placeOn(point: Vector3, face: number, offset: Vector3): boolean {
    const polygon = map?.polygons[face]

    if (polygon === undefined) {
      return false
    }

    const read = anchorOfPoint(point, polygon, face, offset)

    if (read === undefined) {
      return false
    }

    anchor = read
    attachProxy()
    proxy.position.copy(point)
    rememberCamera()

    return true
  }

  /**
   * Keeps the handle on the point of the mesh it has, while the camera stands.
   *
   * @param level The level of the face of the handle.
   * @param offset The scene position of the level, which the world subtracts.
   *
   * @returns True when the handle stands on that point.
   */
  function placeKept(level: ArxMap, offset: Vector3): boolean {
    if (anchor === undefined || !cameraIsStill()) {
      return false
    }

    const kept = pointOfAnchor(anchor, level, offset)

    if (kept === undefined || !isOnView(kept, options.camera)) {
      return false
    }

    attachProxy()
    proxy.position.copy(kept)

    return true
  }

  /**
   * Puts the handle on the nearest point of the selection under the crosshair.
   *
   * @remarks
   * The ray of the crosshair is read to its end, and the nearest face of it that is **selected** is the answer: a mesh
   * that is not selected (a tree over a floor) is not a place of the handle, and it does not take the handle away from
   * the art either (2026-11-27, the owner).
   *
   * @param offset The scene position of the level, which the world subtracts.
   *
   * @returns True when the handle stands on a point of the selection.
   */
  function placeOnTheCrosshair(offset: Vector3): boolean {
    for (const hit of options.surfaceAt?.(CROSSHAIR) ?? []) {
      if (selectionStore.polygons.value.has(hit.polygon) && placeOn(hit.point, hit.polygon, offset)) {
        return true
      }
    }

    return false
  }

  /**
   * Puts the handle on the nearest point of the selection, whether the camera sees it or not.
   */
  function placeOnNearest(): void {
    if (surface === undefined) {
      return
    }

    const index = nearestSurfaceIndexOf(surface.points, options.camera)

    // nothing of the selection is on the view: nothing under the arrows would say what they move
    if (index === undefined) {
      anchor = undefined
      controls.detach()

      return
    }

    const base = index * 3

    anchor = surface.anchors[index]
    attachProxy()
    proxy.position.set(surface.points[base] ?? 0, surface.points[base + 1] ?? 0, surface.points[base + 2] ?? 0)
    rememberCamera()
  }

  /**
   * Puts the handle on its place again, on the camera of the frame.
   *
   * @remarks
   * The handle stands **on the surface of the selection**, and it is a point of the mesh: a step of the history (the
   * drag that has just been let go, a turn, a scale, an undo) moves the corners of its face, and the handle goes with
   * them, at the same place of the selection it had before (2026-11-27, the owner: the handle jumped to an other point
   * of the selection when the drag was let go).
   *
   * A new point is read only when the camera moved: the nearest face of the selection under the crosshair when the ray
   * of it meets one, and otherwise a point of the selection nearest to the line of the crosshair (see
   * `surfaceCandidatesOf`). Every point of it is a point of the mesh, so the arrows ride on the art the author reads,
   * and a face that is not selected does not move it either (2026-11-27, the owner). A selection that left the view has
   * no candidate at all: the handle is hidden, and it comes back with the mesh.
   *
   * The drag reads the same world units wherever the handle stands (a move of the handle along an axis is one length,
   * whatever the place of it is), so a selection moves the same way from a placed handle. A drag owns the place of the
   * proxy (its position is the start of the gesture), so it waits for the release.
   */
  function place(): void {
    if (mode === undefined || map === undefined || surface === undefined || drag.isDragging()) {
      return
    }

    const offset = arxVector3toVector3(map.scenePosition)

    if (placeKept(map, offset)) {
      return
    }

    if (placeOnTheCrosshair(offset)) {
      return
    }

    placeOnNearest()
  }

  /**
   * Puts the handle away, and forgets the place of it.
   *
   * @remarks
   * Nothing is selected, or the author hid the gizmo of the mode with `E` and `Q`. The place of the handle is kept for
   * the frames that follow the camera, so a hide drops it too: the frame of the camera would put the handle back on the
   * selection (2026-11-27, the `1` of the e2e).
   */
  function hide(): void {
    controls.detach()
    mode = undefined
    surface = undefined
    anchor = undefined
    placedCamera.known = false
  }

  /**
   * Reads the selection and puts the gizmo on the surface of it, at the point the camera looks at.
   */
  function sync(): void {
    if (drag.isDragging()) {
      return
    }

    map = levelStore.map.value
    const selection = selectionStore.polygons.value

    faces = [...selection]

    // a new selection takes the handle to a point of it (the point of the old one may not be in the new selection at
    // all), and so does a level with another number of faces: a delete or an insert moves the faces of the list, and the
    // face of the anchor would not be the one it was read from (2026-11-27)
    if (selection !== placedSelection || map?.polygons.length !== placedPolygonCount) {
      anchor = undefined
    }

    placedSelection = selection
    placedPolygonCount = map?.polygons.length

    // the gizmos are tools of an edit: the author hides them with `E` and `Q`, and the selection stays as it is
    const wanted = wantedMode()

    if (wanted === undefined || map === undefined || faces.length === 0) {
      hide()

      return
    }

    const center = selectionCenterOf(map, faces)

    if (center === undefined) {
      hide()

      return
    }

    if (mode !== wanted) {
      controls.setMode(wanted)
      mode = wanted
    }

    const offset = arxVector3toVector3(map.scenePosition)

    // a turn or a scale of the last drag left the proxy turned or sized, and the gizmo of the next one is read from it:
    // the proxy stands in the game's frame and in its own size between two drags
    proxy.quaternion.copy(GAME_TURN)
    proxy.scale.set(1, 1, 1)

    // the points of the surface are read here, once per selection or level change, and a camera that moved walks them:
    // the handle stands on the art, at the point the camera looks at, and the author grabs the arrows without zooming
    // out (2026-11-27)
    surface = surfaceOf(map, faces, offset)
    place()
    options.onRender()
  }

  const stop = watch(
    [levelStore.map, selectionStore.polygons, levelRevision, transformVisible, rotateVisible, scaleVisible],
    sync,
    { immediate: true },
  )

  controls.addEventListener('change', options.onRender)
  controls.addEventListener('objectChange', drag.update)
  controls.addEventListener('mouseDown', drag.start)
  controls.addEventListener('mouseUp', drag.end)

  return {
    place,
    setEnabled: (enabled: boolean): void => {
      controls.enabled = enabled
    },
    canLock: (): boolean => {
      return pressGuard.isGizmoClick()
    },
    dispose: (): void => {
      stop()
      stopSnapSetting()
      drag.dispose()
      controls.removeEventListener('change', options.onRender)
      controls.removeEventListener('objectChange', drag.update)
      controls.removeEventListener('mouseDown', drag.start)
      controls.removeEventListener('mouseUp', drag.end)
      controls.detach()
      controls.dispose()
      options.scene.remove(helper)
      options.scene.remove(proxy)
    },
  }
}
