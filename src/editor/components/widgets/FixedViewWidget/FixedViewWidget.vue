<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import { OrthographicCamera, Vector2, Vector3 } from 'three'
import type { ArxPolygon } from 'arx-convert/types'
import type { ArxMap } from '../../../../generator/ArxMap.ts'
import { cameraStore } from '../camera/cameraStore.ts'
import { levelRevision } from '../../../modules/level/edit/editing.ts'
import { roomRevision } from '../../../modules/rooms/roomRevision.ts'
import { portalRevision } from '../../../modules/rooms/portalSync.ts'
import { isDynamicLightsVisible, isStaticLightsVisible } from '../../../modules/level/edit/dynamicLights.ts'
import { lightingProfile } from '../../../modules/level/edit/lightingProfile.ts'
import { levelStore } from '../../../modules/level/edit/levelStore.ts'
import { hiddenEntitiesRevision, hiddenLightsRevision } from '../../../modules/groups/groupVisibility.ts'
import { isTexturesVisible } from '../../../modules/level/edit/levelTextures.ts'
import { centerOfBounds } from '../shared/cameraBounds.ts'
import { gamePositionToWorld } from '../camera/cameraPose.ts'
import { addPreviewLights } from '../shared/levelScene.ts'
import {
  isEntitiesVisible,
  isLevelPickable,
  isLightsVisible,
  isMeshVisible,
  isPortalsVisible,
  isRoomColorsVisible,
  isZonesVisible,
  isFogsVisible,
  isWireframeVisible,
} from '../shared/levelDisplay.ts'
import { activeFaceGroups } from '../../../modules/groups/groupState.ts'
import { inGroupOf, selectedGroupPolygons } from '../../../modules/groups/groupSelection.ts'
import { isScriptPreviewOn, scriptPreview } from '../../../modules/roomsDsl/scriptPreview.ts'
import { selectionStore } from '../../../modules/selection/selectionStore.ts'
import {
  hoverRoom,
  hoverRooms,
  inspectorHoverRooms,
  litRooms,
  renamingRoom,
  selectedRooms,
} from '../../../modules/rooms/roomStore.ts'
import { pickRoom } from '../../../modules/rooms/roomSelection.ts'
import { DISABLED_MARKER_GRAY, DISABLED_MARKER_OPACITY, isLightDisabled, isLightMuted } from '../shared/lightMarkers.ts'
import { entitiesRevision } from '../../../modules/level/edit/entityEditing.ts'
import { lightsRevision } from '../../../modules/level/edit/lightEditing.ts'
import { pickPolygonAt } from '../View3DWidget/polygonSelection.ts'
import {
  FIELD_OF_VIEW,
  createViewScene,
  disposeViewScene,
  resizeViewScene,
  type ViewScene,
} from '../shared/viewScene.ts'
import type { CameraViewMode } from './cameraAlign.ts'
import { frameFixedView } from './fixedView.ts'
import { offsetOnPlane, type PixelOffset } from './fixedViewTarget.ts'
import { createFixedViewLevel, type FixedViewLevel } from './fixedViewLevel.ts'
import { useFixedViewPointer } from './useFixedViewPointer.ts'
import { markerPoint, markerState, type MarkerState } from './cameraMarker.ts'
import { FOG_MARK_FILL, FOG_MARK_LINE_WIDTH, FOG_MARK_STROKE, fogCirclesOf } from './fogMarks.ts'

/**
 * The direction the widget shows the level from.
 *
 * @remarks
 * One widget per direction (`top`, `bottom`, `front`, `back`, `left`, `right`), and the dock can hold each
 * of them once. This is the THEO Game Maker layout: the small fixed views around the working view. The
 * view is fixed: no pointer lock, no walkable camera, and the url's `position`/`rotation` never reach it.
 */
const props = defineProps<{
  readonly mode: CameraViewMode
}>()

const host = useTemplateRef<HTMLElement>('host')
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const lightsCanvas = useTemplateRef<HTMLCanvasElement>('lights')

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
const zoomLabel = computed(() => {
  return `${zoom.value.toFixed(1)}×`
})

let view: ViewScene<OrthographicCamera> | undefined

/**
 * The level the view draws: the wrappers and the overlays of the map, over the scene of this widget.
 *
 * @remarks
 * It is built in the mount, when the scene exists, and it is read again when a map arrives. The widget keeps the scene,
 * the camera and the switches; the level holds what the map brought.
 */
let level: FixedViewLevel | undefined
let observer: ResizeObserver | undefined
let frame = 0

/**
 * How long a requested frame may stay undone before the view asks for it again, in milliseconds.
 *
 * @remarks
 * The browser owes a callback for every `requestAnimationFrame`, and a native dialog (the data dir picker) or a frozen
 * tab can lose one. A view that only draws on a change would keep the picture of its load for good: the watchdog is the
 * way back, and it is short enough that nobody notices it.
 */
const FRAME_WATCHDOG_IN_MS = 250

/**
 * The timer of the watchdog of the requested frame, when one is waiting.
 */
let watchdog: ReturnType<typeof setTimeout> | undefined
let stopWatching: (() => void) | undefined
let stopWatchingCamera: (() => void) | undefined

/**
 * The color of the dot of a light, in the fixed views.
 *
 * @remarks
 * One color for every light: the plan of the level says where the lights are, and the shape and the color of a light
 * are the business of the walkable view and of the Light Inspector (2026-11-19, the owner).
 */
const LIGHT_DOT_COLOR = '#ffd54a'

/**
 * The radius of a dot of a light, in pixels.
 */
const LIGHT_DOT_RADIUS = 1.5

/**
 * The lilac of the mark of the lines of the caret of the `.rooms` editor.
 *
 * @remarks
 * The same lilac the walkable view fills the faces with (`scriptPreviewOverlay`), so the ring of a light and the fill of
 * the box of a line of the source read as one mark (2026-12-08, the owner).
 */
const SCRIPT_PREVIEW_COLOR = '#d295e4'

/**
 * The color of the dot of an entity, in the fixed views.
 *
 * @remarks
 * The yellow is the light and the blue is the fog on the plan: the entity takes a red of its own, so the three reads of
 * the level are apart at a glance (2026-12-01, the owner).
 */
const ENTITY_DOT_COLOR = '#ff4a4a'

/**
 * The radius of a dot of an entity, in pixels.
 */
const ENTITY_DOT_RADIUS = 1.5

/**
 * Draws the dots of the entities into the overlay, or nothing while their switch is off.
 *
 * @remarks
 * A fixed view has no models of the entities: the dot says where an entity stands, at the place of the DLF (the feet of
 * the model, not its middle), so the plan reads like the map of the level (2026-12-01, the owner). The dots go **under**
 * the dots of the lights: an entity and a light at the same place are two reads, and the smaller mark wins.
 *
 * @param context The 2D context of the overlay.
 * @param target The view whose camera projects the entities.
 * @param width The width of the canvas, in pixels.
 * @param height The height of the canvas, in pixels.
 */
function drawEntityDots(
  context: CanvasRenderingContext2D,
  target: ViewScene<OrthographicCamera>,
  width: number,
  height: number,
): void {
  if (!isEntitiesVisible.value) {
    return
  }

  const map = levelStore.map.value
  const halfWidth = width / 2
  const halfHeight = height / 2

  context.fillStyle = ENTITY_DOT_COLOR

  for (const mark of level?.entityMarks() ?? []) {
    if (map?.isHiddenEntity(mark.entity) === true) {
      continue
    }

    const point = mark.position.clone().project(target.camera)

    if (Math.abs(point.z) > 1) {
      continue
    }

    const x = Math.round((point.x + 1) * halfWidth)
    const y = Math.round((1 - point.y) * halfHeight)

    if (x < 0 || y < 0 || x >= width || y >= height) {
      continue
    }

    context.beginPath()
    context.arc(x, y, ENTITY_DOT_RADIUS, 0, Math.PI * 2)
    context.fill()
  }
}

/**
 * Draws the dots of the lights into the overlay, or nothing while their switch is off.
 *
 * @remarks
 * A dot is a small **circle**: the square of the first round read as a pixel of the map at some zooms (2026-11-19, the
 * owner). A light of a switched off layer is not drawn at all: its gray dot was unreadable on the gray faces of the plan,
 * and the author reads the layers that are on (2026-12-01, the owner). A static light of a profile with a light of its
 * own keeps a gray, half transparent dot: it is in the level, and the author has to find it.
 *
 * @param context The 2D context of the overlay.
 * @param target The view whose camera projects the lights.
 * @param width The width of the canvas, in pixels.
 * @param height The height of the canvas, in pixels.
 */
function drawLightDots(
  context: CanvasRenderingContext2D,
  target: ViewScene<OrthographicCamera>,
  width: number,
  height: number,
): void {
  if (!isLightsVisible.value) {
    return
  }

  const map = levelStore.map.value
  const halfWidth = width / 2
  const halfHeight = height / 2

  let previewLights = new Set<number>()

  if (isScriptPreviewOn.value) {
    previewLights = new Set(scriptPreview.value.lights)
  }

  for (const [index, mark] of (level?.lightMarks() ?? []).entries()) {
    if (map?.isHiddenLight(mark.light) === true) {
      continue
    }

    const point = mark.position.clone().project(target.camera)

    if (Math.abs(point.z) > 1) {
      continue
    }

    const x = Math.round((point.x + 1) * halfWidth)
    const y = Math.round((1 - point.y) * halfHeight)

    if (x < 0 || y < 0 || x >= width || y >= height) {
      continue
    }

    // a light of a switched off layer is not on the plan: the dot of the layer that is off would say the opposite
    if (isLightDisabled(mark.light)) {
      continue
    }

    // a static light of a profile with a light of its own is not lit there: its dot stays, half transparent, so the
    // author finds it and can turn it into a semi-dynamic one (2026-11-23, the owner)
    let color = LIGHT_DOT_COLOR
    let alpha = 1

    if (isLightMuted(mark.light)) {
      color = DISABLED_MARKER_GRAY
      alpha = DISABLED_MARKER_OPACITY
    }

    context.globalAlpha = alpha
    context.fillStyle = color
    context.beginPath()
    context.arc(x, y, LIGHT_DOT_RADIUS, 0, Math.PI * 2)
    context.fill()

    // the light of a `with light` line of the caret of the `.rooms` editor takes the ring of the mark (TODO 426)
    if (previewLights.has(index)) {
      context.globalAlpha = 1
      context.strokeStyle = SCRIPT_PREVIEW_COLOR
      context.lineWidth = 2
      context.beginPath()
      context.arc(x, y, LIGHT_DOT_RADIUS + 3, 0, Math.PI * 2)
      context.stroke()
    }
  }

  context.globalAlpha = 1
}

/**
 * Draws a circle of the fogs of the level into the overlay, or nothing while their switch is off.
 *
 * @remarks
 * A circle faces the camera, so the plan of the volume is the same in a top view and in a front one (2026-12-01, the
 * owner). It is drawn **after** the dots of the lights: the fog is over them in the overlay, and its translucent fill
 * leaves the dots readable under it.
 *
 * @param context The 2D context of the overlay.
 * @param target The view whose camera projects the fogs.
 */
function drawFogCircles(context: CanvasRenderingContext2D, target: ViewScene<OrthographicCamera>): void {
  if (!isFogsVisible.value) {
    return
  }

  const stage = target.renderer.domElement
  const circles = fogCirclesOf({
    marks: level?.fogMarks() ?? [],
    camera: target.camera,
    width: stage.clientWidth,
    height: stage.clientHeight,
  })

  context.strokeStyle = FOG_MARK_STROKE
  context.fillStyle = FOG_MARK_FILL
  context.lineWidth = FOG_MARK_LINE_WIDTH

  for (const circle of circles) {
    context.beginPath()
    context.arc(circle.x, circle.y, circle.radius, 0, Math.PI * 2)
    context.fill()
    context.stroke()
  }
}

/**
 * Draws the marks of the level over the scene: the dots of the entities, the dots of the lights and the circles of the
 * fogs.
 *
 * @remarks
 * The marks are reads of the level on a 2D canvas above the scene, so they stay a pixel wide at every zoom of the view.
 * The order is the size of the marks: the entities under the lights, and the fog over both.
 * The frame is redrawn on every change of a switch, and the canvas is cleared first: a mark that is switched off leaves
 * nothing behind.
 *
 * @param target The view whose camera projects the marks.
 */
function drawMarks(target: ViewScene<OrthographicCamera>): void {
  const overlay = lightsCanvas.value

  if (overlay === null) {
    return
  }

  const stage = target.renderer.domElement
  const width = stage.clientWidth
  const height = stage.clientHeight

  if (overlay.width !== width || overlay.height !== height) {
    overlay.width = width
    overlay.height = height
  }

  const context = overlay.getContext('2d')

  if (context === null) {
    return
  }

  context.clearRect(0, 0, overlay.width, overlay.height)
  drawEntityDots(context, target, width, height)
  drawLightDots(context, target, width, height)
  drawFogCircles(context, target)
}

/**
 * Draws the next frame, at most once per animation frame.
 *
 * @remarks
 * Nothing of this widget moves by itself: the scene is redrawn when the level arrives and when the
 * widget is resized, so there is no render loop.
 *
 * The frame that is already asked for is **canceled and asked again**, and a frame is not skipped because one is
 * pending: a browser may drop the callback it owes (a frozen tab, and a native dialog like the data dir picker of the
 * editor), and the id would stay set forever — the view would draw the state it had at the load and never follow a
 * switch again (2026-11-19, the owner: the dots of a view kept the state of the load).
 *
 * A request also sets a **watchdog**: a callback that never comes would leave the last state on the canvas, and a view
 * that waits for the next change would wait forever. The watchdog asks for a frame again, and it goes away when the
 * frame is drawn.
 */
function requestRender(): void {
  // a frame already asked for draws this state too, so the request waits for it: a caller that asks on every frame
  // (the camera of the walkable view, while the author walks under the pointer lock) would cancel the frame of the
  // last ask over and over, and a zoomed view would follow the camera only when the walk stopped (2026-11-27, the
  // owner). The walkable view carries the same guard since the particles of a level asked on every frame
  // (2026-11-23).
  if (frame !== 0) {
    return
  }

  if (watchdog !== undefined) {
    clearTimeout(watchdog)
  }

  watchdog = setTimeout(() => {
    watchdog = undefined
    frame = 0

    // the widget may be gone by the time a dropped frame is noticed: a view without a scene asks for nothing
    if (view !== undefined) {
      requestRender()
    }
  }, FRAME_WATCHDOG_IN_MS)

  frame = requestAnimationFrame(() => {
    frame = 0

    if (watchdog !== undefined) {
      clearTimeout(watchdog)
      watchdog = undefined
    }

    if (view !== undefined) {
      const target = view

      target.renderer.render(target.scene, target.camera)
      drawMarks(target)
    }
  })
}

/**
 * Projects the camera onto the canvas of the framed view.
 *
 * @param target The view the marker belongs to.
 */
function updateMarker(target: ViewScene<OrthographicCamera>): void {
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
    mode: props.mode,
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
    mode: props.mode,
    bounds,
    scene: scenePosition,
    fieldOfView: FIELD_OF_VIEW,
    aspect,
    zoom: zoom.value,
    target: viewTarget(),
  })
  updateMarker(view)
  requestRender()
}

/**
 * Pans the zoomed view by the offset of the pointer.
 *
 * @param pixels The offset since the previous pointer event.
 */
function panBy(pixels: PixelOffset): void {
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
 * The pointer of the view: the jump and the drag of the walkable camera, the pan of a zoomed view, the wheel of the zoom,
 * and the Shift gestures of the room map.
 *
 * @remarks
 * The gesture has its own module (`useFixedViewPointer.ts`): this is where the widget binds the scene, the level, the
 * zoom, the framing and the room of the face under the pointer to it.
 */
const pointer = useFixedViewPointer({
  view: () => {
    return view
  },
  scenePosition: () => {
    return level?.scenePosition()
  },
  mode: () => {
    return props.mode
  },
  zoom,
  panBy,
  frameView,
  roomAt: (pixel) => {
    const target = view
    const map = levelStore.map.value

    // a level the view does not draw has nothing to pick, the room map with it (2026-12-01, the owner)
    if (target === undefined || map === undefined || !isLevelPickable()) {
      return undefined
    }

    // the middle of the canvas is (0, 0) and the top left corner is (-1, 1), the space the raycaster reads
    const widthShare = pixel.x / pixel.width
    const heightShare = pixel.y / pixel.height
    const doubledWidth = widthShare * 2
    const doubledHeight = heightShare * 2
    const point = new Vector2(doubledWidth - 1, 1 - doubledHeight)
    const index = pickPolygonAt(target.camera, point, level?.meshes() ?? [], map.triangleToPolygon)

    if (index === undefined) {
      return undefined
    }

    const room = map.polygons[index]?.room

    if (room === undefined || room < 0) {
      return undefined
    }

    return room
  },
  hoverRoom,
  selectRoom: (room, mode) => {
    // the same gestures the room list makes: Shift adds the room to the selection and Ctrl/Meta takes it away
    pickRoom(room, mode)
  },
  isRoomMapVisible: () => {
    return isRoomColorsVisible.value
  },
})

/**
 * Fits the renderer and the camera to the size of the widget.
 *
 * @remarks
 * The aspect ratio changes with the dock, and the framing of a direction depends on it, so the view is
 * reframed after every resize (the level stays in the frame).
 */
function resize(): void {
  const element = host.value

  if (element === null || view === undefined) {
    return
  }

  const width = element.clientWidth
  const height = element.clientHeight

  if (width === 0 || height === 0) {
    return
  }

  resizeViewScene(view, width, height)
  frameView()
}

/**
 * Takes the level out of the scene, and lets it go.
 */
function disposeLevel(): void {
  level?.dispose()
  level = undefined
}

/**
 * The polygons of the selection, as the map holds them.
 *
 * @param map The level of the view.
 *
 * @returns The selected polygons, in the order of the map.
 */
function selectedPolygonsOf(map: ArxMap): ArxPolygon[] {
  const polygons: ArxPolygon[] = []

  for (const index of selectionStore.faces.value) {
    const polygon = map.polygons[index]

    if (polygon !== undefined) {
      polygons.push(polygon)
    }
  }

  return polygons
}

onMounted(() => {
  const target = canvas.value

  if (target === null) {
    return
  }

  // a map has no perspective: the level projects to the pixels the way it looks, so a click on the map and
  // the marker of the camera read the same place at any depth
  view = createViewScene(target, new OrthographicCamera(-1, 1, 1, -1, 0.1, 10_000))
  addPreviewLights(view.scene)

  // the level of this view: the wrappers and the overlays over the geometry of the store, with the switches and the
  // selection read on every change through the getters (the module: `fixedViewLevel.ts`)
  const levelOfView = createFixedViewLevel({
    scene: view.scene,
    isMeshVisible: () => {
      return isMeshVisible.value
    },
    isRoomColorsVisible: () => {
      return isRoomColorsVisible.value
    },
    isPortalsVisible: () => {
      return isPortalsVisible.value
    },
    isZonesVisible: () => {
      return isZonesVisible.value
    },
    isWireframeVisible: () => {
      return isWireframeVisible.value
    },
    hoverRooms: () => {
      return hoverRooms.value
    },
    activeRooms: () => {
      return selectedRooms.value
    },
    inspectorHoverRooms: () => {
      return inspectorHoverRooms.value
    },
    renamingRoom: () => {
      return renamingRoom.value
    },
    roomRevision: () => {
      return roomRevision.value
    },
  })

  level = levelOfView

  observer = new ResizeObserver(() => {
    resize()
  })

  if (host.value !== null) {
    observer.observe(host.value)
    host.value.addEventListener('wheel', pointer.onWheel, { passive: false })
  }

  // the click of a fixed view is the navigation of the walkable one, and a Shift pointer belongs to the room
  // map: the press selects a room and the hover lights one
  target.addEventListener('pointerenter', pointer.onPointerEnter)
  target.addEventListener('pointerdown', pointer.onPointerDown)
  target.addEventListener('pointermove', pointer.onPointerMove)
  target.addEventListener('pointerup', pointer.onPointerUp)
  target.addEventListener('pointercancel', pointer.onPointerUp)
  target.addEventListener('pointerleave', pointer.onPointerLeave)
  pointer.start()

  resize()

  // the level is not the widget's: it may have been loaded before this widget was mounted
  stopWatching = watch(
    () => {
      return levelStore.map.value
    },
    (map, previous) => {
      if (previous !== undefined) {
        levelOfView.hide()
        marker.value = { x: 0, y: 0, visible: false, clamped: false, degrees: 0, arrow: false }
      }

      if (map !== undefined) {
        levelOfView.show(map)
        levelOfView.setSelection(selectedPolygonsOf(map), inGroupOf(selectedGroupPolygons.value))
        levelOfView.setScriptPreview()
        frameView()
      }
    },
    { immediate: true },
  )

  // the marker follows the camera of the walkable view: a step or a jump moves it in every fixed view,
  // and the level itself does not have to be drawn again (the dot is a DOM element)
  stopWatchingCamera = watch(
    () => {
      return cameraStore.pose.value
    },
    () => {
      if (view === undefined) {
        return
      }

      // zoomed in, the view is a magnifier around the camera: the mesh is framed again, so the marker stays
      // in the middle of the canvas. The framed view does not move with the camera: there only the marker is
      // updated, which keeps the picture still
      if (zoom.value > 1) {
        panOffset = new Vector3()
        frameView()

        return
      }

      updateMarker(view)
    },
  )
})

// the wireframe is a switch of every view at once: the same ref is read by the walkable view too
const stopWatchingWireframe = watch(isWireframeVisible, (visible) => {
  level?.setWireframeVisible(visible)
  requestRender()
})

// an edit changes the polygons, but not the objects this view holds: the level refills its geometry in place,
// so the mesh and the wireframe of the scene already draw the new faces. What an edit does need is a frame:
// the views draw on demand, so without this the canvas would keep the picture of the level before the edit.
const stopWatchingEdit = watch(levelRevision, () => {
  level?.repaintRooms()

  const current = levelStore.map.value

  if (current !== undefined) {
    level?.setSelection(selectedPolygonsOf(current), inGroupOf(selectedGroupPolygons.value))
  }

  requestRender()
})

// a replay of the stored steps writes the rooms without a level revision (only the room revision moves): the room map
// has to be painted again for it, or a map that came back from the storage stays in the color of the empty rooms
const stopWatchingRoomRevision = watch(roomRevision, () => {
  level?.repaintRooms()
  requestRender()
})

// the mesh is a switch of every view as well: off, the map keeps the wireframe and the marker only
const stopWatchingMesh = watch(isMeshVisible, () => {
  level?.setMeshVisible(isMeshVisible.value)
  requestRender()
})

// the portal outline is a switch of every view at once
const stopWatchingLights = watch(
  [isLightsVisible, isStaticLightsVisible, isDynamicLightsVisible, lightingProfile],
  () => {
    requestRender()
  },
)

const stopWatchingPortals = watch(isPortalsVisible, () => {
  level?.setMeshVisible(isMeshVisible.value)
  requestRender()
})

// the zones of the DLF: a read of the level over the mesh, with its own switch (TODO 203)
const stopWatchingZones = watch(isZonesVisible, () => {
  level?.setZonesVisible(isZonesVisible.value)
  requestRender()
})

// the fogs of the DLF: the circles are drawn by the overlay of the view, with their own switch (TODO 202)
const stopWatchingFogs = watch(isFogsVisible, () => {
  requestRender()
})

// the lights and the entities of a hidden group leave the plan: the dots follow the switch of the group
const stopWatchingHiddenGroups = watch([hiddenLightsRevision, hiddenEntitiesRevision], () => {
  requestRender()
})

// the entities of the DLF: their dots go with the models of the walkable view, on the switch of the entities (TODO 362)
const stopWatchingEntities = watch(isEntitiesVisible, () => {
  requestRender()
})

// a moved entity takes its dot with it: the place of the marks is read again, and the frame follows (TODO 362)
const stopWatchingEntitiesRevision = watch(entitiesRevision, () => {
  level?.refreshMarks()
  requestRender()
})

// a moved light takes its dot with it the same way
const stopWatchingLightsRevision = watch(lightsRevision, () => {
  level?.refreshMarks()
  requestRender()
})

// the portals of a flat level come from its rooms: a room edit rebuilds them, and the outline follows without a new
// level
const stopWatchingPortalRevision = watch(portalRevision, () => {
  const map = levelStore.map.value

  if (map !== undefined) {
    level?.setPortals(map)
  }

  level?.setMeshVisible(isMeshVisible.value)
  requestRender()
})

const stopWatchingRooms = watch(isRoomColorsVisible, () => {
  level?.setMeshVisible(isMeshVisible.value)

  // the highlight is painted only while the map is on, and the lit set may have changed while it was off
  if (isRoomColorsVisible.value) {
    level?.setRoomHighlight(hoverRooms.value, selectedRooms.value, renamingRoom.value)
    // a pointer that stood still while the map was off has a hover to show now
    pointer.refreshHover()
  } else {
    // the Shift hover belongs to the map: a highlight left over would light a room when the map comes back
    hoverRoom(undefined)
  }

  requestRender()
})

// the room inspector picks a room, and the row being renamed takes a color of its own: the small views dim the others
// like the walkable one, and the tint paints the hover over the flat level while the map is off (TODO 380)
const stopWatchingRoom = watch([litRooms, renamingRoom], () => {
  level?.setRoomHighlight(hoverRooms.value, selectedRooms.value, renamingRoom.value)
  requestRender()
})

// the textures of the walkable view come and go: the tint of the small views takes the rooms whole when they are off
// (TODO 380)
const stopWatchingTextures = watch(isTexturesVisible, () => {
  level?.setRoomHighlight(hoverRooms.value, selectedRooms.value, renamingRoom.value)
  requestRender()
})

/**
 * Writes the selection into the fill of the level.
 *
 * @remarks
 * The selection and the groups are the **widget's**, not the map's: the watches are registered once, and the callback
 * reads the level of the moment. They used to be registered in the map's own show, which added a pair for every level
 * of a session over the map of the first one, and left the second level's fill following the faces of the first
 * (2026-11-29).
 */
function writeSelection(): void {
  const map = levelStore.map.value

  if (map !== undefined) {
    level?.setSelection(selectedPolygonsOf(map), inGroupOf(selectedGroupPolygons.value))
  }

  requestRender()
}

/**
 * Writes the mark of the lines of the caret of the `.rooms` editor into the level of the view.
 *
 * @remarks
 * The mark is the editor's, not the map's: the source lines of the caret and the switch of the eye are read from their
 * store, and the fill and the ring of the light follow them (TODO 426).
 */
function writeScriptPreview(): void {
  level?.setScriptPreview()
  requestRender()
}

const stopWatchingScriptPreview = watch([scriptPreview, isScriptPreviewOn, isLightsVisible], writeScriptPreview)

const stopWatchingSelection = watch(selectionStore.faces, writeSelection)
const stopWatchingGroups = watch(activeFaceGroups, writeSelection)

onBeforeUnmount(() => {
  const stops = [
    stopWatching,
    stopWatchingCamera,
    stopWatchingWireframe,
    stopWatchingMesh,
    stopWatchingPortals,
    stopWatchingZones,
    stopWatchingFogs,
    stopWatchingHiddenGroups,
    stopWatchingEntities,
    stopWatchingEntitiesRevision,
    stopWatchingLightsRevision,
    stopWatchingPortalRevision,
    stopWatchingRooms,
    stopWatchingRoom,
    stopWatchingTextures,
    stopWatchingScriptPreview,
    stopWatchingSelection,
    stopWatchingGroups,
    stopWatchingLights,
    stopWatchingEdit,
    stopWatchingRoomRevision,
  ]

  for (const stop of stops) {
    stop?.()
  }

  if (host.value !== null) {
    host.value.removeEventListener('wheel', pointer.onWheel)
  }

  const stage = canvas.value

  if (stage !== null) {
    stage.removeEventListener('pointerenter', pointer.onPointerEnter)
    stage.removeEventListener('pointerdown', pointer.onPointerDown)
    stage.removeEventListener('pointermove', pointer.onPointerMove)
    stage.removeEventListener('pointerup', pointer.onPointerUp)
    stage.removeEventListener('pointercancel', pointer.onPointerUp)
    stage.removeEventListener('pointerleave', pointer.onPointerLeave)
  }

  pointer.stop()

  // a view that goes away can not take its hover with it: the highlight would stay on the map
  hoverRoom(undefined)

  observer?.disconnect()
  observer = undefined

  if (frame !== 0) {
    cancelAnimationFrame(frame)
    frame = 0
  }

  if (watchdog !== undefined) {
    clearTimeout(watchdog)
    watchdog = undefined
  }

  disposeLevel()

  if (view !== undefined) {
    disposeViewScene(view)
    view = undefined
  }
})
</script>

<template>
  <div ref="host" class="FixedViewWidget">
    <canvas ref="canvas" class="stage"></canvas>
    <canvas ref="lights" class="lights" aria-hidden="true"></canvas>
    <svg
      v-if="marker.visible"
      class="camera-mark"
      viewBox="0 0 11 16"
      :style="{
        left: `${marker.x}px`,
        top: `${marker.y}px`,
        transform: `translate(-50%, -50%) rotate(${marker.degrees}deg)`,
      }"
      aria-hidden="true"
    >
      <polygon points="5.5,1 10,15 1,15" />
    </svg>
    <div class="direction">{{ mode }}</div>
    <div class="tools">
      <span class="zoom">{{ zoomLabel }}</span>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use '../../../palette' as *;

// A fixed view: the canvas fills the widget and the only overlay is the name of the direction, so it is
// clear which one this is.
.FixedViewWidget {
  position: relative;
  height: 100%;
  overflow: hidden;
  background: $surface-widget;

  // the crosshair says the click goes somewhere: both the framed and the zoomed view move the camera
  // the marks of the level: a 2D overlay over the scene, so a dot of a light is 3 by 3 pixels and a circle of a fog
  // keeps the size of its volume at every zoom of the view
  .lights {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }

  .stage {
    display: block;
    width: 100%;
    height: 100%;
    cursor: crosshair;
  }

  // where the camera of the walkable view stands: the red arrowhead the game itself uses for the player,
  // turned with the way the camera looks. It does not scale with the zoom: it marks a place, not a piece
  // of geometry. An `svg` keeps the outline a true pixel wide on the slanted sides, too
  .camera-mark {
    position: absolute;
    width: 11px;
    height: 16px;
    overflow: visible;
    pointer-events: none;

    polygon {
      fill: $marker;
      stroke: $ink;
      stroke-width: 1;
      stroke-linejoin: round;
    }
  }

  // the tools of the view, in the corner: the zoom, right aligned
  .tools {
    position: absolute;
    top: 6px;
    right: 6px;
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .zoom {
    padding: 2px 6px;
    font-family: monospace;
    font-size: 11px;
    line-height: 1.4;
    color: $text;
    background: rgba($surface-app, 0.72);
    border-radius: 3px;
    pointer-events: none;
  }

  .direction {
    position: absolute;
    top: 6px;
    left: 6px;
    padding: 2px 6px;
    font-family: monospace;
    font-size: 11px;
    line-height: 1.4;
    text-transform: uppercase;
    color: $text;
    background: rgba($surface-app, 0.72);
    border-radius: 3px;
    pointer-events: none;
  }
}
</style>
