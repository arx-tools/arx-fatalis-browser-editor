<script setup lang="ts">
import { onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue'
import { OrthographicCamera, Vector2 } from 'three'
import type { ArxPolygon } from 'arx-convert/types'
import type { ArxMap } from '../../../../generator/ArxMap.ts'
import { cameraStore } from '../camera/cameraStore.ts'
import { t } from '../../../modules/i18n/i18n.ts'
import { isAnchorTicksVisible, isAnchorsVisible } from '../../../modules/anchors/anchorMode.ts'
import { anchorGraphState } from '../../../modules/anchors/anchorGraphStore.ts'
import { levelRevision } from '../../../modules/level/edit/editing.ts'
import { roomRevision } from '../../../modules/rooms/roomRevision.ts'
import { portalRevision } from '../../../modules/rooms/portalSync.ts'
import { isDynamicLightsVisible, isStaticLightsVisible } from '../../../modules/level/edit/dynamicLights.ts'
import { lightingProfile } from '../../../modules/level/edit/lightingProfile.ts'
import { levelStore } from '../../../modules/level/edit/levelStore.ts'
import { hiddenEntitiesRevision, hiddenLightsRevision } from '../../../modules/groups/groupVisibility.ts'
import { isTexturesVisible } from '../../../modules/level/edit/levelTextures.ts'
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
  isExportGridVisible,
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
import { entitiesRevision } from '../../../modules/level/edit/entityEditing.ts'
import { lightsRevision } from '../../../modules/level/edit/lightEditing.ts'
import { pickPolygonAt } from '../View3DWidget/polygonSelection.ts'
import { createViewScene, disposeViewScene, resizeViewScene, type ViewScene } from '../shared/viewScene.ts'
import { createFixedViewLevel, type FixedViewLevel } from './fixedViewLevel.ts'
import { FIXED_VIEW_MODES, fixedViewModeOf } from './fixedViewMode.ts'
import { useFixedViewPointer } from './useFixedViewPointer.ts'
import { drawFixedViewMarks } from './fixedViewMarks.ts'
import { useFixedViewCamera } from './useFixedViewCamera.ts'

/**
 * The fixed view of the level: one widget with a dropdown for its direction.
 *
 * @remarks
 * The view is fixed: no pointer lock, no walkable camera, and the url's `position`/`rotation` never reach it. The six
 * directions of the former fixed views are the options of its dropdown; the direction belongs to the widget instance and
 * switching it frames the new direction.
 */
const props = defineProps<{ instance?: string }>()
const direction = fixedViewModeOf(props.instance)
const host = useTemplateRef<HTMLElement>('host')
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const lightsCanvas = useTemplateRef<HTMLCanvasElement>('lights')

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
      drawFixedViewMarks(target, lightsCanvas.value, level)
    }
  })
}

/**
 * Writes the anchor graph into the fixed view.
 *
 * @remarks
 * The graph is built and cached by the anchor store. A hidden overlay does not pay for the line geometry of the
 * view: the graph is written when the switch comes on, and the store's update writes it again when the level or the
 * mode changes.
 */
function writeAnchors(): void {
  if (isAnchorsVisible.value) {
    level?.setAnchors(anchorGraphState.value)
  }

  level?.setAnchorsVisible(isAnchorsVisible.value)
  level?.setAnchorTicksVisible(isAnchorTicksVisible.value)
  requestRender()
}

/**
 * The camera of the view: the marker of the walkable camera, the zoom and the framing of the level.
 */
const { marker, zoom, zoomLabel, frameView, panBy, followCamera } = useFixedViewCamera({
  viewOf: () => {
    return view
  },
  levelOf: () => {
    return level
  },
  modeOf: () => {
    return direction.value
  },
  requestRender,
})

// choosing another direction frames the view again: a zoomed view starts from its framed state in the new direction
const stopWatchingMode = watch(direction, () => {
  zoom.value = 1
  frameView()
})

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
    return direction.value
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
    isAnchorsVisible: () => {
      return isAnchorsVisible.value
    },
    isAnchorTicksVisible: () => {
      return isAnchorTicksVisible.value
    },
    isWireframeVisible: () => {
      return isWireframeVisible.value
    },
    isExportGridVisible: () => {
      return isExportGridVisible.value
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
        writeAnchors()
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
      followCamera(view)
    },
  )
})

// the wireframe is a switch of every view at once: the same ref is read by the walkable view too
const stopWatchingWireframe = watch(isWireframeVisible, (visible) => {
  level?.setWireframeVisible(visible)
  requestRender()
})

// the export grid is the child of the wireframe: it chooses the baked tile grid or the model faces of a source
const stopWatchingWireframeGrid = watch(isExportGridVisible, (exportGrid) => {
  level?.setWireframeGrid(exportGrid)
  requestRender()
})

// an edit changes the polygons, but not the objects this view holds: the level refills its geometry in place,
// so the mesh and the wireframe of the scene already draw the new faces. What an edit does need is a frame:
// the views draw on demand, so without this the canvas would keep the picture of the level before the edit.
const stopWatchingEdit = watch(levelRevision, () => {
  level?.repaintRooms()
  level?.setWireframeGrid(isExportGridVisible.value)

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

const stopWatchingAnchors = watch([anchorGraphState, isAnchorsVisible, isAnchorTicksVisible], () => {
  writeAnchors()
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
    stopWatchingMode,
    stopWatchingCamera,
    stopWatchingWireframe,
    stopWatchingWireframeGrid,
    stopWatchingMesh,
    stopWatchingPortals,
    stopWatchingZones,
    stopWatchingFogs,
    stopWatchingAnchors,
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
    <div class="direction">
      <select v-model="direction" :aria-label="t('fixedView.direction')" @wheel.stop>
        <option v-for="option in FIXED_VIEW_MODES" :key="option.id" :value="option.id">{{ option.label }}</option>
      </select>
    </div>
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
    z-index: 4;
    font-family: monospace;
    font-size: 11px;
    line-height: 1.4;
    color: $text;
    background: rgba($surface-app, 0.72);
    border-radius: 3px;
    overflow: hidden;

    select {
      display: block;
      padding: 2px 6px;
      font: inherit;
      color: inherit;
      text-transform: uppercase;
      background: transparent;
      border: 0;
      border-radius: 3px;
      outline: none;
      cursor: pointer;
    }
  }
}
</style>
