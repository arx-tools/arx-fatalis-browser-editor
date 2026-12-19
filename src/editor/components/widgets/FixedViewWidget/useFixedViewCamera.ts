import { computed, ref, type ComputedRef, type Ref } from 'vue'
import { Vector3, type OrthographicCamera } from 'three'
import { cameraStore } from '../camera/cameraStore.ts'
import { FIELD_OF_VIEW, type ViewScene } from '../shared/viewScene.ts'
import { centerOfBounds } from '../shared/cameraBounds.ts'
import { gamePositionToWorld } from '../camera/cameraPose.ts'
import type { CameraViewMode } from './cameraAlign.ts'
import { frameFixedView } from './fixedView.ts'
import { offsetOnPlane, type PixelOffset } from './fixedViewTarget.ts'
import type { FixedViewLevel } from './fixedViewLevel.ts'
import { markerPoint, markerState, type MarkerState } from './cameraMarker.ts'

/**
 * What the camera of a fixed view reads of the widget.
 */
export type FixedViewCameraContext = {
  /**
   * The view of the widget, or `undefined` before it is built.
   */
  readonly viewOf: () => ViewScene<OrthographicCamera> | undefined
  /**
   * The level the view draws, when one is on the screen.
   */
  readonly levelOf: () => FixedViewLevel | undefined
  /**
   * The direction the widget shows the level from.
   */
  readonly modeOf: () => CameraViewMode
  /**
   * Asks the widget for a frame when the camera or the marker moved.
   */
  readonly requestRender: () => void
}

/**
 * The camera of a fixed view: the marker of the walkable camera, the zoom and the pan of the view.
 */
export type FixedViewCamera = {
  /**
   * Where the camera marker sits on the canvas, in CSS pixels, and whether it is in front of the camera.
   */
  readonly marker: Ref<MarkerState>
  /**
   * How far this view is zoomed in: `1` is the framed view, the whole level.
   */
  readonly zoom: Ref<number>
  /**
   * The zoom as the corner of the view shows it.
   */
  readonly zoomLabel: ComputedRef<string>
  /**
   * Projects the camera onto the canvas of the framed view.
   */
  readonly updateMarker: (target: ViewScene<OrthographicCamera>) => void
  /**
   * Puts the camera to the direction of the widget, for the current size of the canvas.
   */
  readonly frameView: () => void
  /**
   * Pans the zoomed view by the offset of the pointer.
   */
  readonly panBy: (pixels: PixelOffset) => void
  /**
   * Follows the camera of the walkable view: the marker moves, or a zoomed view frames again.
   */
  readonly followCamera: (target: ViewScene<OrthographicCamera>) => void
}

/**
 * Builds the camera state of a fixed view: the marker, the zoom and the framing of the level.
 *
 * @param context The view, the level and the direction of the widget.
 *
 * @returns The marker, the zoom and the framing of the view.
 */
export function useFixedViewCamera(context: FixedViewCameraContext): FixedViewCamera {
  /**
   * Where the camera marker sits on the canvas, in CSS pixels, and whether it is in front of the camera.
   *
   * @remarks
   * The marker follows the camera of the walkable view, so it is recomputed when that camera reports a pose
   * (a step, a jump), and when the framing of this view changes (a resize, a level). It is a plain element
   * over the canvas (not a sprite of the scene), so the geometry never covers it and it stays sharp at every
   * size.
   */
  const marker = ref<MarkerState>({ x: 0, y: 0, visible: false, clamped: false, degrees: 0, arrow: false })

  /**
   * How far this view is zoomed in: `1` is the framed view, the whole level.
   *
   * @remarks
   * Every fixed view has its own zoom, and the wheel of the pointer changes it. Above `1` the camera walks in
   * along its own line, toward the marker of the walkable camera, so the place we stand stays in the middle
   * of the small view until the author pans it.
   */
  const zoom = ref(1)

  /**
   * The offset of the zoomed view from the marker, in the space of the meshes.
   *
   * @remarks
   * Dragging a zoomed fixed view pans it: the camera keeps its direction and walks sideways, so the scene follows the
   * pointer. A zoomed view returns to the marker when the camera of the walkable view moves or the view zooms out.
   */
  let panOffset = new Vector3()

  /**
   * The zoom as the corner of the view shows it.
   */
  const zoomLabel = computed((): string => {
    return `${zoom.value.toFixed(1)}×`
  })

  /**
   * Projects the camera onto the canvas of the framed view.
   *
   * @param target The view the marker belongs to.
   */
  function updateMarker(target: ViewScene<OrthographicCamera>): void {
    const level = context.levelOf()
    const player = level?.player()
    const scenePosition = level?.scenePosition()

    if (player === undefined || scenePosition === undefined) {
      marker.value = { x: 0, y: 0, visible: false, clamped: false, degrees: 0, arrow: false }

      return
    }

    marker.value = markerState({
      pose: cameraStore.pose.value,
      player,
      scene: scenePosition,
      camera: target.camera,
      width: target.renderer.domElement.clientWidth,
      height: target.renderer.domElement.clientHeight,
      mode: context.modeOf(),
    })
  }

  /**
   * The point the view is a window on, in the space of the meshes.
   *
   * @remarks
   * The framed (`1×`) view covers the whole level, so it is anchored to the **center of the level**: it never
   * moves, and the marker moves inside the window (a click or a step does not shift the picture).
   *
   * A **zoomed** view is a magnifier around the camera, so it is anchored to the **marker**: the mesh follows
   * the camera and the marker stays in the middle of the canvas, which is where a zoomed view is read from. A drag
   * moves the anchor across the scene.
   *
   * @returns The point to frame, or `undefined` while there is nothing to frame.
   */
  function viewTarget(): Vector3 | undefined {
    const level = context.levelOf()
    const player = level?.player()
    const scenePosition = level?.scenePosition()

    if (zoom.value > 1) {
      if (player === undefined || scenePosition === undefined) {
        return undefined
      }

      return markerPoint(cameraStore.pose.value, player, scenePosition).add(panOffset)
    }

    const bounds = level?.bounds()

    if (bounds === undefined || scenePosition === undefined) {
      return undefined
    }

    return gamePositionToWorld(centerOfBounds(bounds), scenePosition)
  }

  /**
   * Puts the camera to the direction of the widget, for the current size of the canvas.
   *
   * @remarks
   * The level's own `?position`/`?rotation` never reach this camera: the view is always the framed
   * direction, so a link that carries a walkable pose does not move the previews.
   */
  function frameView(): void {
    if (zoom.value <= 1) {
      panOffset = new Vector3()
    }

    const view = context.viewOf()
    const level = context.levelOf()
    const bounds = level?.bounds()
    const scenePosition = level?.scenePosition()

    if (view === undefined || bounds === undefined || scenePosition === undefined) {
      return
    }

    const box = view.renderer.domElement
    let aspect = 1

    if (box.clientHeight > 0) {
      aspect = box.clientWidth / box.clientHeight
    }

    frameFixedView(view.camera, {
      mode: context.modeOf(),
      bounds,
      scene: scenePosition,
      fieldOfView: FIELD_OF_VIEW,
      aspect,
      zoom: zoom.value,
      target: viewTarget(),
    })
    updateMarker(view)
    context.requestRender()
  }

  /**
   * Pans the zoomed view by the offset of the pointer.
   *
   * @param pixels The offset since the previous pointer event.
   */
  function panBy(pixels: PixelOffset): void {
    const view = context.viewOf()

    if (view === undefined || zoom.value <= 1) {
      return
    }

    const height = view.renderer.domElement.clientHeight

    if (height <= 0) {
      return
    }

    // the scene follows the pointer, so the camera walks against it
    panOffset.add(offsetOnPlane(new Vector3(), view.camera, { x: -pixels.x, y: -pixels.y }, height))
    frameView()
  }

  /**
   * Follows the camera of the walkable view: the marker moves, or a zoomed view frames again.
   *
   * @param target The view the camera of the walkable view moved.
   */
  function followCamera(target: ViewScene<OrthographicCamera>): void {
    if (zoom.value > 1) {
      panOffset = new Vector3()
      frameView()

      return
    }

    updateMarker(target)
  }

  return { marker, zoom, zoomLabel, updateMarker, frameView, panBy, followCamera }
}
