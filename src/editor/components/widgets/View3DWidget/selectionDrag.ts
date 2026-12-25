import type { ArxVector3 } from 'arx-convert/types'
import { Quaternion, type Camera, type Object3D, type Scene } from 'three'
import type { TransformControls } from 'three/addons/controls/TransformControls.js'
import type { ArxMap } from '../../../../generator/ArxMap.ts'
import { accelerateRaycast } from '../../../../generator/meshes/bvh.ts'
import { arxVector3toVector3 } from '../../../../generator/meshes.ts'
import {
  createRotateFacesRecord,
  createScaleFacesRecord,
  createTranslateFacesRecord,
} from '../../../modules/history/records/faces.ts'
import type { HistoryRecord } from '../../../modules/history/records/types.ts'
import { bumpLevelRevision } from '../../../modules/level/edit/editing.ts'
import {
  bakeDragOf,
  footprintOfFaces,
  footprintUnionOf,
  type ShadowFootprint,
} from '../../../modules/level/edit/lightPalette.ts'
import { castsShadowsOf, lightingProfile } from '../../../modules/level/edit/lightingProfile.ts'
import {
  snapEdgeEnabled,
  snapEnabled,
  snapModifierHeld,
  snapPlaneEnabled,
  snapVertexEnabled,
} from '../shared/snapping.ts'
import { createEdgeSnap, type EdgeSnap, type EdgeSnapResult } from './edgeSnap.ts'
import { createPlaneSnap, type PlaneSnap, type PlaneSnapResult } from './planeSnap.ts'
import type { PressGuard } from './gizmo/press.ts'
import { steeredScaleOf } from './gizmo/scale.ts'
import { turnAxisAngleOf } from './gizmo/turn.ts'
import { selectionCenterOf } from './selectionCenter.ts'
import { createVertexSnap, type VertexSnap, type VertexSnapResult } from './vertexSnap.ts'

/**
 * What the drag of a selection reads from the gizmo.
 */
export type SelectionDragOptions = {
  /**
   * The scene the markers of the snaps go into.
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
   * The gizmo the drag is read from: its axis and its mode decide what a drag moves.
   */
  readonly controls: TransformControls
  /**
   * The proxy the gizmo moves: its place, its turn and its scale are the gesture.
   */
  readonly proxy: Object3D
  /**
   * The guard that keeps the release of a drag away from the click of the camera.
   */
  readonly pressGuard: PressGuard
  /**
   * The level of the selection.
   *
   * @returns The level, or `undefined` while none is open.
   */
  readonly level: () => ArxMap | undefined
  /**
   * The faces of the selection, by their index in the level.
   *
   * @returns The faces, in the order the store keeps them.
   */
  readonly faces: () => readonly number[]
  /**
   * The gizmo the selection carries, or `undefined` when the author put both of them away.
   *
   * @returns The mode of the drag.
   */
  readonly mode: () => 'rotate' | 'scale' | 'translate' | undefined
  /**
   * Reads the pivot of the turn and the scale, in the coordinates of the level, when the drag sets it.
   *
   * @remarks
   * The common gizmo stands in the center of the box of the whole selection, which is not the center of the faces alone
   * when other kinds are selected. Without it the drag keeps the center of the faces, the way it always did.
   */
  readonly pivotOf?: () => ArxVector3 | undefined
}

/**
 * The drag of the selection: the press, the frames of the gesture and the release.
 *
 * @remarks
 * The gizmo of three moves only the proxy: a frame of the drag writes the corners of the selected faces from it, and the
 * step of the history goes on the stack at the release, after the model is taken back to the place the press found it.
 * The frame is the synchronous write (the view follows the mouse), the step is one command.
 */
export type SelectionDragTransform = {
  /**
   * The translation the faces have taken since the press, in the coordinates of the level (with the snaps).
   */
  readonly translation: ArxVector3
  /**
   * The turn the faces have taken since the press, in the world of the view.
   */
  readonly turn: Quaternion
  /**
   * The scale the faces have taken since the press.
   */
  readonly scale: ArxVector3
}

export type SelectionDrag = {
  /**
   * Starts a drag: the faces, the point the gizmo stood on, and the state a turn is measured from.
   */
  readonly start: () => void
  /**
   * Moves or turns the selected faces by what the gizmo did since the press.
   */
  readonly update: () => SelectionDragTransform | undefined
  /**
   * Ends a drag: the model goes back to where the drag started, and gives the record of the whole move or turn.
   */
  readonly end: () => HistoryRecord | undefined
  /**
   * Whether a drag is on.
   *
   * @returns True while the pointer holds the gizmo.
   */
  readonly isDragging: () => boolean
  /**
   * Frees the snaps and their markers.
   */
  readonly dispose: () => void
}

/**
 * Builds the drag of the selection, with the snaps of a translate gesture.
 *
 * @param options What the drag reads from the gizmo.
 *
 * @returns The drag, with nothing selected and no snap built.
 */
export function createSelectionDrag(options: SelectionDragOptions): SelectionDrag {
  let dragging = false
  let startWorld = { x: 0, y: 0, z: 0 }
  let applied: ArxVector3 = { x: 0, y: 0, z: 0 }
  /**
   * The middle of the selection at the press, in the coordinates of the level: the point a turn turns around.
   */
  let pivot: ArxVector3 | undefined
  /**
   * The quaternion of the gizmo at the press, and the turn the model has taken since.
   */
  let startQuaternion = new Quaternion()
  let appliedTurn = new Quaternion()
  /**
   * The scale the model has taken since the press.
   */
  let appliedScale: ArxVector3 = { x: 1, y: 1, z: 1 }
  /**
   * The box the faces of the drag stood in at the frame before, so the shadow they cast follows the mouse and the place
   * they have left takes the light of its own back.
   */
  let dragFootprint: ShadowFootprint | undefined
  /**
   * The snap of the translate drag, when it is on. The vertices are collected at the first frame that needs them.
   */
  let vertexSnap: VertexSnap | undefined
  /**
   * The edge rail of the translate drag: the face under a corner, and its edge along the drag.
   */
  let edgeSnap: EdgeSnap | undefined
  /**
   * The plane snap of the translate drag: the face a corner of the selection lands on.
   */
  let planeSnap: PlaneSnap | undefined
  /**
   * The move the model had taken when the snaps were built.
   *
   * @remarks
   * The snaps read the corners and the targets from the level **as it is when they are built**. A drag that starts
   * without the magnet builds them later, and the selection has already moved by then: the snaps have to see that
   * move taken out of the translation, or their sources would be one move ahead of the model and the snap would land
   * beside the plane (the case of 2026-11-21, Shift in the middle of a drag).
   */
  let snapStart: ArxVector3 = { x: 0, y: 0, z: 0 }

  /**
   * Whether the translate drag snaps to the vertices: the magnet, negated by Shift for the length of the drag.
   *
   * @returns True when the corner of the selection should take the nearest vertex.
   */
  function isSnapActive(): boolean {
    return snapEnabled.value !== snapModifierHeld.value
  }

  /**
   * Puts the markers of the snaps away, except the one that won the frame.
   *
   * @param winner The snap whose marker stays, or `undefined` for none of them.
   */
  function hideSnapsExcept(winner: 'edge' | 'vertex' | 'plane' | undefined): void {
    if (winner !== 'edge') {
      edgeSnap?.hide()
    }

    if (winner !== 'vertex') {
      vertexSnap?.hide()
    }

    if (winner !== 'plane') {
      planeSnap?.hide()
    }
  }

  /**
   * Tells whether a snap would pull the selection against the drag.
   *
   * @remarks
   * A snap is there to bring the selection to a target the author is dragging it to: once the drag has gone past the
   * target, the correction points back, and holding the selection would fight the drag (a face lifted past a floor
   * stayed on it while the pointer kept going). Such a target is let go at once, so the selection passes it.
   *
   * @param correction The move the snap asks for, on the axes of the drag.
   * @param movement The translation of the drag since the snaps were built.
   *
   * @returns True when the correction runs against the drag.
   */
  function opposes(correction: ArxVector3, movement: ArxVector3): boolean {
    const x = correction.x * movement.x
    const y = correction.y * movement.y
    const z = correction.z * movement.z
    const dot = x + y + z
    const length = Math.abs(movement.x) + Math.abs(movement.y) + Math.abs(movement.z)

    // a drag that has not moved yet has no direction: every target is ahead of it
    if (length < 1e-6) {
      return false
    }

    return dot < 0
  }

  /**
   * Builds the snaps of the drag from the level the selection is on.
   *
   * @remarks
   * They are built on the first frame that needs them, not at the press: a drag that started before the magnet or Shift
   * was on has to snap too, and a drag that never snaps pays nothing for the targets of the level.
   */
  function startSnaps(): void {
    const level = options.level()
    const faces = options.faces()

    if (level === undefined || faces.length === 0) {
      return
    }

    snapStart = { x: applied.x, y: applied.y, z: applied.z }
    vertexSnap = createVertexSnap(level, faces, {
      camera: options.camera,
      canvas: options.canvas,
      scene: options.scene,
    })
    edgeSnap = createEdgeSnap(level, faces, {
      camera: options.camera,
      canvas: options.canvas,
      scene: options.scene,
    })
    planeSnap = createPlaneSnap(level, faces, {
      camera: options.camera,
      canvas: options.canvas,
      scene: options.scene,
    })
  }

  /**
   * Frees the snaps and their markers.
   */
  function stopSnaps(): void {
    vertexSnap?.dispose()
    vertexSnap = undefined
    edgeSnap?.dispose()
    edgeSnap = undefined
    planeSnap?.dispose()
    planeSnap = undefined
  }

  /**
   * Reads the correction of the snaps of a translate frame.
   *
   * @remarks
   * The edge rail wins when it has a target: the side of the selection rides on the edge of the level, and the vertex of
   * a corner would pull it off the rail on every frame (the zig-zag of a drag along the edge). The vertex is the target
   * when no edge is near, which is the precise snap of a corner. The plane snap is the last of the three: it lands a
   * corner on a face, which is the loose target of a drag toward a surface, and the two precise ones go before it. The
   * marker of the one that lost is put away.
   *
   * @param total The raw translation of the drag, in the coordinates of the level.
   *
   * @returns The correction to add to the translation.
   */
  function snapCorrectionOf(total: ArxVector3): ArxVector3 {
    const active = isSnapActive()
    let vertex: VertexSnapResult | undefined
    let edge: EdgeSnapResult | undefined
    let plane: PlaneSnapResult | undefined
    // the snaps were built from the level as it stood at `snapStart`: the move since then is the translation they read
    const sinceBuild: ArxVector3 = {
      x: total.x - snapStart.x,
      y: total.y - snapStart.y,
      z: total.z - snapStart.z,
    }

    if (edgeSnap !== undefined && active && snapEdgeEnabled.value) {
      edge = edgeSnap.snap(sinceBuild, options.controls.axis)
    }

    if (vertexSnap !== undefined && active && snapVertexEnabled.value) {
      vertex = vertexSnap.snap(sinceBuild, options.controls.axis)
    }

    if (planeSnap !== undefined && active && snapPlaneEnabled.value) {
      plane = planeSnap.snap(sinceBuild, options.controls.axis)
    }

    if (edge?.target !== undefined && !opposes(edge.correction, sinceBuild)) {
      hideSnapsExcept('edge')

      return edge.correction
    }

    if (vertex?.target !== undefined && !opposes(vertex.correction, sinceBuild)) {
      hideSnapsExcept('vertex')

      return vertex.correction
    }

    if (plane?.target !== undefined && !opposes(plane.correction, sinceBuild)) {
      hideSnapsExcept('plane')

      return plane.correction
    }

    hideSnapsExcept(undefined)

    return { x: 0, y: 0, z: 0 }
  }

  /**
   * Bakes the light of the frame of a drag: the faces the drag moved, and the shadow they cast on the corners under them.
   *
   * @remarks
   * The bake of the step at the release writes the whole level; a drag runs on every pointer move, so a frame bakes only
   * what the motion changes (see `bakeDragOf`), and the profile without the shadows pays for the moved faces alone.
   *
   * The tree of the raycast of the level (the BVH) is built again here: a drag moves the faces without the step that
   * rebuilds it, so the rays of the shadows would test the place the mesh **used to stand** and the shadow would stay
   * where it was until the release (2026-11-27, the owner: the shadow of a drag followed the mouse only when the button
   * came up). The rebuild of a level is a few milliseconds at most.
   *
   * @param level The level of the selection.
   * @param faces The faces the drag moves.
   */
  function bakeDragFrameOf(level: ArxMap, faces: readonly number[]): void {
    if (castsShadowsOf(lightingProfile.value)) {
      const mesh = level.solidMeshes[0]

      if (mesh !== undefined) {
        accelerateRaycast(mesh, { indirect: true })
      }
    }

    const current = footprintOfFaces(level, faces)

    if (current === undefined) {
      return
    }

    // the frame bakes where the faces are now and where they were at the frame before: the box stays small, and a drag
    // that runs long does not grow it into the whole level (the limit of a frame is `DRAG_BAKE_LIMIT` corners)
    let box = current

    if (dragFootprint !== undefined) {
      box = footprintUnionOf(dragFootprint, current)
    }

    bakeDragOf(level, faces, box)
    dragFootprint = current
  }

  /**
   * Reads the level and the faces of a frame, and notes that the drag moved something.
   *
   * @returns The level and the faces, or `undefined` when there is nothing to move.
   */
  function movableOf(): { level: ArxMap; faces: readonly number[] } | undefined {
    const level = options.level()
    const faces = options.faces()

    if (level === undefined || faces.length === 0) {
      return undefined
    }

    return { level, faces }
  }

  /**
   * Scales the selected faces by the scale the gizmo has taken since the press.
   *
   * @remarks
   * The proxy starts the drag in its own size, so its scale is the whole of the gesture: the faces take the factor of
   * it against the last frame (a step), the way a move takes the travel of the arrows. The factors are kept away from
   * zero (`MIN_SCALE_FACTOR` of `ArxMap`): a face turned into a line could not be undone, and the proxy is written back
   * to the clamped numbers so the gizmo shows what the faces do.
   */
  function scaleSelection(): void {
    const movable = movableOf()

    if (movable === undefined || pivot === undefined) {
      return
    }

    const total = steeredScaleOf(
      { x: options.proxy.scale.x, y: options.proxy.scale.y, z: options.proxy.scale.z },
      options.controls.axis === 'XYZ',
    )

    options.proxy.scale.set(total.x, total.y, total.z)

    const step = {
      x: total.x / appliedScale.x,
      y: total.y / appliedScale.y,
      z: total.z / appliedScale.z,
    }

    if (step.x === 1 && step.y === 1 && step.z === 1) {
      return
    }

    movable.level.polygons.scale(movable.faces, pivot, step)
    appliedScale = total
    options.pressGuard.touch()
    bumpLevelRevision()
    bakeDragFrameOf(movable.level, movable.faces)
  }

  /**
   * Turns the selected faces by the turn the gizmo has taken since the press.
   *
   * @remarks
   * The rings turn the proxy, and the model follows by the **step** between this frame and the last one, the way a move
   * follows the travel of the arrows: a drag runs this on every frame, so the faces are turned in place and the geometry
   * is not built again. The turn is in the scene of the mesh, and the level takes it with the mirrored axis (the mirror
   * of the scene is a half turn around Z, so the angle stays).
   */
  function turnSelection(): void {
    const movable = movableOf()

    if (movable === undefined || pivot === undefined) {
      return
    }

    // the turn of the drag since the press: the proxy stands in the game's frame at the press, so the turn of it is
    // the delta of the world
    const total = options.proxy.quaternion.clone().multiply(startQuaternion.clone().invert())
    const step = total.clone().multiply(appliedTurn.clone().invert())

    if (Math.abs(step.w) > 1 - 1e-9) {
      return
    }

    const turn = turnAxisAngleOf(step)
    const axis = arxVector3toVector3(turn.axis)

    movable.level.polygons.rotate(movable.faces, {
      angle: turn.angle,
      axis: { x: axis.x, y: axis.y, z: axis.z },
      pivot,
    })
    appliedTurn = total
    options.pressGuard.touch()
    bumpLevelRevision()
    bakeDragFrameOf(movable.level, movable.faces)
  }

  /**
   * Moves the selected faces by what the gizmo did since the press, and snaps them.
   *
   * @remarks
   * The model follows the raw travel of the proxy plus the correction of the snap of this frame, so letting the snap go
   * takes the correction back instead of leaving the selection at the last snapped place.
   */
  function translateSelection(): void {
    const movable = movableOf()

    if (movable === undefined) {
      return
    }

    const world = {
      x: options.proxy.position.x - startWorld.x,
      y: options.proxy.position.y - startWorld.y,
      z: options.proxy.position.z - startWorld.z,
    }
    const total = arxVector3toVector3(world)

    if (vertexSnap === undefined && isSnapActive()) {
      startSnaps()
    }

    const correction = snapCorrectionOf(total)
    const snapped = { x: total.x + correction.x, y: total.y + correction.y, z: total.z + correction.z }
    const step = { x: snapped.x - applied.x, y: snapped.y - applied.y, z: snapped.z - applied.z }

    if (step.x === 0 && step.y === 0 && step.z === 0) {
      return
    }

    movable.level.polygons.translate(movable.faces, step)
    applied = snapped
    options.pressGuard.touch()
    bumpLevelRevision()
    bakeDragFrameOf(movable.level, movable.faces)
  }

  /**
   * Ends a drag of the scale gizmo: the model goes back to where the press found it, and one step scales it once.
   *
   * @remarks
   * The same reason as the turn: a drag of the handles is a stream of small scales, and the step of the undo scales by
   * the inverse of the factors of the whole drag, so the faces have to stand where the press found them. A drag that
   * scaled nothing is a click of the view.
   *
   * @param level The level of the selection.
   * @param faces The faces the drag moves.
   */
  function endScaleDrag(level: ArxMap, faces: readonly number[]): HistoryRecord | undefined {
    if (pivot === undefined) {
      return undefined
    }

    if (appliedScale.x === 1 && appliedScale.y === 1 && appliedScale.z === 1) {
      return undefined
    }

    options.pressGuard.touch()

    const inverse = { x: 1 / appliedScale.x, y: 1 / appliedScale.y, z: 1 / appliedScale.z }

    level.polygons.scale(faces, pivot, inverse)

    const record = createScaleFacesRecord(faces, pivot, appliedScale)
    appliedScale = { x: 1, y: 1, z: 1 }

    return record
  }

  /**
   * Ends a drag of the rotate gizmo: the model goes back to where the press found it, and one step turns it once.
   *
   * @remarks
   * A drag of the rings is a stream of small turns, and every one of them leaves the model a hair off the place it
   * started from: the undo of the step turns the faces by the axis and the angle of the whole drag, so the model has to
   * stand where the press found it before the step applies it. A drag that turned nothing is a click of the view.
   *
   * @param level The level of the selection.
   * @param faces The faces the drag moves.
   */
  function endTurnDrag(level: ArxMap, faces: readonly number[]): HistoryRecord | undefined {
    if (pivot === undefined) {
      return undefined
    }

    const turn = turnAxisAngleOf(appliedTurn)

    if (turn.angle === 0) {
      return undefined
    }

    options.pressGuard.touch()

    const axis = arxVector3toVector3(turn.axis)
    const levelAxis = { x: axis.x, y: axis.y, z: axis.z }

    level.polygons.rotate(faces, { angle: -turn.angle, axis: levelAxis, pivot })

    const record = createRotateFacesRecord(faces, pivot, levelAxis, turn.angle)
    appliedTurn = new Quaternion()

    return record
  }

  /**
   * Ends a drag of the translate gizmo: the model goes back to where the press found it, and one step moves it once.
   *
   * @remarks
   * A drag of the arrows is a stream of small moves, and the step of the undo moves the faces by the inverse of the whole
   * move, so the faces have to stand where the press found them. A drag that moved nothing is a click of the view, and
   * it hands the click to the camera.
   *
   * @param level The level of the selection.
   * @param faces The faces the drag moves.
   */
  function endTranslateDrag(level: ArxMap, faces: readonly number[]): HistoryRecord | undefined {
    if (applied.x === 0 && applied.y === 0 && applied.z === 0) {
      // a click on the gizmo that moved nothing is a click of the view: it may lock the camera
      return undefined
    }

    options.pressGuard.touch()

    const total = applied
    const back = { x: -total.x, y: -total.y, z: -total.z }

    level.polygons.translate(faces, back)

    const record = createTranslateFacesRecord(faces, total)
    applied = { x: 0, y: 0, z: 0 }

    return record
  }

  return {
    start: (): void => {
      const level = options.level()
      const faces = options.faces()

      if (level === undefined || faces.length === 0) {
        return
      }

      dragging = true
      applied = { x: 0, y: 0, z: 0 }
      startWorld = {
        x: options.proxy.position.x,
        y: options.proxy.position.y,
        z: options.proxy.position.z,
      }
      startQuaternion = options.proxy.quaternion.clone()
      appliedTurn = new Quaternion()
      appliedScale = { x: 1, y: 1, z: 1 }
      dragFootprint = undefined
      pivot = options.pivotOf?.() ?? selectionCenterOf(level, faces)
    },
    update: (): SelectionDragTransform | undefined => {
      if (!dragging) {
        return undefined
      }

      const mode = options.mode()

      if (mode === 'rotate') {
        turnSelection()
      } else if (mode === 'scale') {
        scaleSelection()
      } else {
        translateSelection()
      }

      return {
        scale: appliedScale,
        translation: applied,
        turn: appliedTurn.clone(),
      }
    },
    end: (): HistoryRecord | undefined => {
      options.pressGuard.touch()

      if (!dragging) {
        return undefined
      }

      dragging = false
      stopSnaps()

      const level = options.level()
      const faces = options.faces()

      if (level === undefined) {
        return undefined
      }

      const mode = options.mode()

      if (mode === 'rotate') {
        return endTurnDrag(level, faces)
      }

      if (mode === 'scale') {
        return endScaleDrag(level, faces)
      }

      return endTranslateDrag(level, faces)
    },
    isDragging: (): boolean => {
      return dragging
    },
    dispose: (): void => {
      stopSnaps()
    },
  }
}
