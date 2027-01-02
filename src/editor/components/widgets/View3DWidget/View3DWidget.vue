<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch } from 'vue'
import { Magnet, Move3d, Rotate3d, Scale3d } from 'lucide-vue-next'
import { PerspectiveCamera, Raycaster, type Group, type Mesh, type Vector3 } from 'three'
import Crosshair from '../../Crosshair.vue'
import { t } from '../../../modules/i18n/i18n.ts'
import type { ArxMap } from '../../../../generator/ArxMap.ts'
import { registerDynamicLightsView } from '../../../modules/level/edit/dynamicLights.ts'
import { registerParticlesView } from '../../../modules/particles/controller.ts'
import { registerFlareView } from '../../../modules/lightFlares/controller.ts'
import { levelStore } from '../../../modules/level/edit/levelStore.ts'
import { LOAD_STEPS } from '../../../modules/level/loadProgress.ts'
import { dataDirState } from '../../../modules/level/source/dataDir.ts'
import { levelZipData } from '../../../modules/level/source/levelZip.ts'
import { getModifierOfKey } from '../../../modules/keyboard/functions.ts'
import { cameraStore } from '../camera/cameraStore.ts'
import { renderPerformanceStore } from '../shared/renderPerformance.ts'
import { rotateVisible, scaleVisible, transformVisible } from '../shared/editModes.ts'
import { nextRotationSnapOf, rotationSnapDegrees, rotationSnapFor, snapModifierHeld } from '../shared/snapping.ts'
import { addPreviewLights, type LevelWireframe } from '../shared/levelScene.ts'
import type { NormalsOverlay } from '../shared/normalsOverlay.ts'
import type { LightMarkerTextures } from '../shared/lightMarkers.ts'
import type { LightSelectionOverlay } from '../shared/lightSelectionOverlay.ts'
import type { ScriptPreviewOverlay } from '../shared/scriptPreviewOverlay.ts'
import type { LightRadiusSpheres } from '../shared/lightRadiusSpheres.ts'
import type { PortalOverlay } from '../shared/portalOverlay.ts'
import type { AnchorOverlay } from '../shared/anchorOverlay.ts'
import type { ZoneOverlay } from '../shared/zoneOverlay.ts'
import type { FogOverlay } from '../shared/fogOverlay.ts'
import { roomPaletteOf } from '../../../../generator/rooms.ts'
import type { RoomOverlay } from '../shared/roomOverlay.ts'
import type { RoomTint } from '../shared/roomTint.ts'
import {
  FIELD_OF_VIEW,
  createViewScene,
  disposeViewScene,
  resizeViewScene,
  type ViewScene,
} from '../shared/viewScene.ts'
import ToggleButton from '../../ToggleButton.vue'
import {
  appendEntityModelsOf,
  localBoundsOfEntityModel,
  refreshEntityModelsOf,
  truncateEntityModelsOf,
  updateEntityModelVisibility,
  updateEntityModels,
} from '../../../modules/level/entities/entityModels.ts'
import {
  finishEntityModelsLoad,
  reportEntityModelsLoad,
  startEntityModelsLoad,
} from '../../../modules/level/entities/entityModelsLoad.ts'
import type { ScriptDialogContentChange } from '../../../modules/entities/entityScriptDialog.ts'
import { hoveredPlayerOf, spawnRevision } from '../../../modules/level/entities/playerSpawn.ts'
import { entityHoverStore, hoveredEntityOf } from '../../../modules/selection/entityHoverStore.ts'
import { selectionStore } from '../../../modules/selection/selectionStore.ts'
import { isEntitiesVisible, showHiddenEntities } from '../shared/levelDisplay.ts'
import type { CameraControls } from './cameraControls.ts'
import { createFrameLoop } from './frameLoop.ts'
import { useSelectionDrag } from './useSelectionDrag.ts'
import { createOrientationGizmo, type OrientationGizmo } from './orientationGizmo.ts'
import type { PolygonSelectionOverlay } from './polygonSelection.ts'
import { createParticleField, type ParticleField } from './particleField.ts'
import { createFlareField, type FlareField } from './flareField.ts'
import { createSelectionGizmo, type SelectionGizmo } from './selectionGizmo.ts'
import { cancelNormalsRebuild, type OverlayHost } from './overlays.ts'
import { hasLevel, hud, roomReadout, snapActive, snapTooltip, status, toggleMagnet } from './readout.ts'
import { bindViewWatches, type ViewWatchesHost } from './viewWatches.ts'
import type { EntityOutline, PlayerOutline } from './entityOutline.ts'
import { createEntityModelCache } from './entityModelCache.ts'
import { attachLevel, detachEntityModels, detachLevel, loadEntityModelsOf } from './levelAttach.ts'
import { createFogModels } from './fogModels.ts'
import { loadPlayerModel, type PlayerModel } from './playerModel.ts'

const host = useTemplateRef<HTMLElement>('host')
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const gizmoCanvas = useTemplateRef<HTMLCanvasElement>('gizmoCanvas')

let view: ViewScene<PerspectiveCamera> | undefined
let gizmo: OrientationGizmo | undefined
/**
 * The common gizmo of the selection, or `undefined` before the view is built.
 */
let selectionGizmo: SelectionGizmo | undefined
/**
 * The particles of the level in this view, or `undefined` before the view is built.
 */
let particleField: ParticleField | undefined
/**
 * The flares of the lights in this view, or `undefined` before the view is built.
 */
let flareField: FlareField | undefined
/**
 * How many flares the last frame of the layer had.
 */
const flareCount = shallowRef(0)
let shown: Mesh[] = []
let wireframe: LevelWireframe | undefined
let normals: NormalsOverlay | undefined
let rooms: RoomOverlay | undefined
let roomTint: RoomTint | undefined
let lightMarkers: Group | undefined
let lightSelection: LightSelectionOverlay | undefined
let scriptPreviewMark: ScriptPreviewOverlay | undefined
let scriptPreviewLights: LightSelectionOverlay | undefined

/**
 * The debug spheres of the falloff of the edited light.
 */
let lightRadiusSpheres: LightRadiusSpheres | undefined

let lightTextures: LightMarkerTextures | undefined
let entityModels: Group | undefined
let entityModelsLoadToken: symbol | undefined
let haloAnimationFrame = 0
let playerModel: PlayerModel | undefined

/**
 * Whether the view hides the swap of the textures behind a black curtain.
 *
 * @remarks
 * The cover of the app dims the whole editor until the paint step; from there the view covers only its own stage with
 * black, under the compass and the camera readout, so those stay visible while the new textures come in (TODO 242).
 */
const isSwapCurtainShown = computed(() => {
  return levelStore.status.value === 'loading' && levelStore.progress.value.percent >= LOAD_STEPS.paint.percent
})

/**
 * The rotate step shown now: the stored one, or its next one while Shift is held.
 */
const rotationSnapStep = computed<number>(() => {
  return rotationSnapFor(snapModifierHeld.value)
})

/**
 * The degree label of the rotation step switch.
 */
const rotationSnapLabel = computed<string>(() => {
  return `${rotationSnapStep.value}°`
})

/**
 * The tooltip of the rotation step switch.
 */
const rotationSnapTooltip = computed<string>(() => {
  return t('view.rotationSnapTooltip', { step: rotationSnapLabel.value })
})

/**
 * Moves the rotate step to the next of its three states. Shift shows the next state temporarily; the click leaves the
 * chosen state in the browser.
 */
function cycleRotationSnap(): void {
  rotationSnapDegrees.value = nextRotationSnapOf(rotationSnapDegrees.value)
}

/**
 * Whether the model of the player is on the screen.
 *
 * @remarks
 * The model arrives after the level (it is an FTL of the data directory, decoded and added to the scene when it is
 * read), so a test that picks it, or an author who asks the view, has to know when it is placed: the widget says it
 * with an attribute of its own. It is the one signal the view can give about a thing that is not in the level.
 */
const hasPlayerModel = shallowRef(false)

/**
 * How many models of the entities of the level are on the screen.
 *
 * @remarks
 * The models arrive after the level, one data directory read at a time, so a test that picks one, or an author who asks
 * the view, has to know when they are placed: the widget says it with an attribute of its own, the way the model of the
 * player has one. A model the data directory does not have is drawn as the sign of a missing model, and counted with
 * the others.
 */
const entityModelCount = shallowRef(0)

/**
 * How many zones of the DLF the overlay of the view draws.
 *
 * @remarks
 * The zones are a read of the level (TODO 203): the count is on the widget so a test, and the author, can tell that the
 * level brought zones and the overlay was built for them.
 */
const zoneCount = shallowRef(0)

/**
 * How many fogs of the DLF the overlay of the view draws.
 *
 * @remarks
 * The fogs are a read of the level (TODO 202): the count is on the widget so a test, and the author, can tell that the
 * level brought fogs and the overlay was built for them.
 */
const fogCount = shallowRef(0)

/**
 * How many of the models of the entities are the **sign** of a missing model (a data directory without the FTLs).
 *
 * @remarks
 * The sign is a group of its own (`missing-model`, see `interactiveModel/missingModel.ts`), so the count of the signs
 * is the count of the entities whose model the directory does not have: the author reads it, and a test can tell the
 * models from the signs.
 */
const missingModelCount = shallowRef(0)

/**
 * The generation of the loads of the models: a data directory that changes under a load starts a new one.
 */
let modelsGeneration = 0

/**
 * The generation of the loads of the **entity** models.
 *
 * @remarks
 * A step that changes the list of the entities itself (a delete, or a paste) reads the models again, and its load must not
 * take the group a data directory change is building (or the other way around). The count is separate from
 * {@link modelsGeneration} so a reread of the entities does not drop the model of the player, which is not in the DLF list
 * (TODO 372).
 */
let entityModelsGeneration = 0

/**
 * The model groups of the lists the view showed before, and the key of the present list.
 */
const entityModelCache = createEntityModelCache()

let entityOutline: EntityOutline | undefined
let portalLines: PortalOverlay | undefined
let anchorLines: AnchorOverlay | undefined
let zones: ZoneOverlay | undefined
let fogs: FogOverlay | undefined
const fogModels = createFogModels()
const playerHovered = computed(() => {
  return hoveredPlayerOf()
})

/**
 * Hands the states of the entity models and of the player to the outline.
 *
 * @param force Rebuilds the mask even when the states are the same ones, for a swap of the player's variants.
 */
function syncEntityOutline(force = false): void {
  let player: PlayerOutline | undefined

  if (playerModel !== undefined) {
    player = { group: playerModel.group, selected: selectionStore.spawn.value, hover: playerHovered.value }
  }

  entityOutline?.set({
    models: entityModels,
    selected: [...selectionStore.entities.value],
    hover: hoveredEntityOf(entityHoverStore),
    player,
    force,
  })
}

/**
 * The ray of the occlusion of the flares: the level and the models hide a light from the camera.
 */
const flareRaycaster = new Raycaster()

/**
 * Tells whether the level or an entity hides a light from the camera.
 *
 * @remarks
 * The game casts a ray from the camera to the light, twenty units short of it, and reads the scene and the entities: a
 * flare behind a wall goes away (2026-11-30, the owner). The ray reads the level's own mesh and the models of the
 * entities that are on the screen; the hidden group is not an occluder.
 *
 * @param from The camera.
 * @param to The light.
 *
 * @returns True when something stands between the two.
 */
function isFlareOccluded(from: Vector3, to: Vector3): boolean {
  const direction = to.clone().sub(from)
  const distance = direction.length()

  if (distance <= 20) {
    return false
  }

  flareRaycaster.set(from, direction.normalize())
  flareRaycaster.near = 0
  flareRaycaster.far = distance - 20

  if (flareRaycaster.intersectObjects(shown, false).length > 0) {
    return true
  }

  if (entityModels !== undefined && entityModels.visible) {
    return flareRaycaster.intersectObject(entityModels, true).length > 0
  }

  return false
}

let selection: PolygonSelectionOverlay | undefined

let loadedMap: ArxMap | undefined

let controls: CameraControls | undefined
let observer: ResizeObserver | undefined
let stopWatching: (() => void) | undefined
let stopWatches: Array<() => void> = []

/**
 * The input of the view: the pick of the crosshair, the sweep of the selection and the double click.
 *
 * @remarks
 * The gesture has its own module (`useSelectionDrag.ts`): this is where the widget binds the scene, the level, the
 * overlay and the camera controls to it.
 */
const dragSelection = useSelectionDrag({
  entityModels: () => {
    return entityModels
  },
  view: () => {
    return view
  },
  map: () => {
    return loadedMap
  },
  meshes: () => {
    return shown
  },
  playerMeshes: () => {
    return playerModel?.meshes() ?? []
  },
  overlay: () => {
    return selection
  },
  lightMarkers: () => {
    return lightMarkers
  },
  controls: () => {
    return controls
  },
  roomColorOf: (polygon) => {
    if (rooms === undefined) {
      return undefined
    }

    return roomPaletteOf(polygon.room, rooms.coloring)
  },
})

/**
 * The frame loop of the view: when it draws, and how often it picks.
 *
 * @remarks
 * The loop has its own module (`frameLoop.ts`): this is where the widget binds the scene, the camera controls and the
 * picking to it.
 */
const loop = createFrameLoop({
  view: () => {
    return view
  },
  controls: () => {
    return controls
  },
  pick: () => {
    dragSelection.pickUnderCrosshair()
  },
  updateDrag: dragSelection.updateDrag,
  gizmo: () => {
    return gizmo
  },
  follow: () => {
    // the handle of the selection is read through the camera: a camera that turns moves the middle of the view with it
    selectionGizmo?.place()
  },
  afterRender: () => {
    // the contour of the crosshair and the outline of the entities are screen-space passes, and they go over the scene
    // they were drawn from
    const sceneCamera = view?.camera

    if (sceneCamera !== undefined) {
      selection?.renderCursor(sceneCamera)
      entityOutline?.render(sceneCamera)
    }
  },
})

/**
 * What the overlays of the scene read: the bindings of this widget, as getters.
 *
 * @remarks
 * The overlays live in `overlays.ts`, and the bindings of the scene (`view`, `rooms`, `normals`, ...) are `let`s here:
 * the getters always read the binding of the moment, so a level that comes and goes keeps the two in step.
 */
const overlays: OverlayHost = {
  anchorLines: () => {
    return anchorLines
  },
  loadedMap: () => {
    return loadedMap
  },
  normals: () => {
    return normals
  },
  portalLines: () => {
    return portalLines
  },
  zones: () => {
    return zones
  },
  fogs: () => {
    return fogs
  },
  requestRender: () => {
    loop.requestRender()
  },
  rooms: () => {
    return rooms
  },
  roomTint: () => {
    return roomTint
  },
  shown: () => {
    return shown
  },
  wireframe: () => {
    return wireframe
  },
}

/**
 * What the watches of the view read: the bindings of this widget, as getters.
 */
const watchHost: ViewWatchesHost = {
  dragSelection: () => {
    return dragSelection
  },
  lightMarkers: () => {
    return lightMarkers
  },
  lightRadiusSpheres: () => {
    return lightRadiusSpheres
  },
  lightSelection: () => {
    return lightSelection
  },
  scriptPreviewMark: () => {
    return scriptPreviewMark
  },
  scriptPreviewLights: () => {
    return scriptPreviewLights
  },
  lightTextures: () => {
    return lightTextures
  },
  loadedMap: () => {
    return loadedMap
  },
  loop: () => {
    return loop
  },
  normals: () => {
    return normals
  },
  overlays,
  portalLines: () => {
    return portalLines
  },
  entityOutline: () => {
    return entityOutline
  },
  entityModels: () => {
    return entityModels
  },
  fogModels: () => {
    return fogModels.modelOf()
  },
  reloadEntityModels: () => {
    // eslint-disable-next-line no-use-before-define -- the read of the models is below with the level it reads
    reloadEntityModelsOfCurrentMap()
  },
  refreshEntityModels: (change) => {
    // eslint-disable-next-line no-use-before-define -- the refresh is below with the level it reads
    refreshEntityModelsOfCurrentMap(change)
  },
  playerModel: () => {
    return playerModel
  },
  wireframe: () => {
    return wireframe
  },
}

/**
 * The view takes part in the dynamic light layer: the layer asks it for a frame on every step of the flicker.
 *
 * @remarks
 * A frame of the layer redraws the scene of every view that holds the same level, so the layer knows the views by their
 * render, not by their widget. The registration is a constant of the setup: the view is one of them from the moment it
 * exists, and it leaves the layer when the widget goes away.
 */
const unregisterDynamicLights = registerDynamicLightsView(
  () => {
    loop.requestRender()
  },
  () => {
    return view?.camera
  },
)

/**
 * The view takes part in the layer of the particles: the layer hands it the particles of the frame, and it draws them.
 *
 * @remarks
 * The layer wants the camera of the view for the count of the fire of a light, the frames of the particles to draw, and
 * a frame to draw them in. The registration is a constant of the setup, the way the dynamic layer's is.
 */
const unregisterParticles = registerParticlesView({
  cameraPositionOf: () => {
    return view?.camera.position
  },
  render: () => {
    loop.requestRender()
  },
  setVisible: (visible: boolean): void => {
    particleField?.setVisible(visible)
  },
  update: (frames): void => {
    particleField?.update(frames)
  },
})

/**
 * The view takes part in the layer of the flares: the layer hands it the flares of the frame, and it draws them.
 *
 * @remarks
 * The flares are the halo of the lights of the dynamic layer, and the switch of the particles draws them too. The
 * sprite of a flare has a screen-space size, so the view gives the layer the size of one pixel at a depth of one unit.
 */
const unregisterFlares = registerFlareView({
  cameraOf: () => {
    return view?.camera
  },
  pixelScaleOf: (): number => {
    const camera = view?.camera
    const element = view?.renderer.domElement

    if (camera === undefined || element === undefined || element.clientHeight === 0) {
      return 0
    }

    return (4 * Math.tan((camera.fov * Math.PI) / 360)) / element.clientHeight
  },
  isOccludedOf: isFlareOccluded,
  update: (frames): void => {
    flareCount.value = flareField?.update(frames) ?? 0
  },
  setVisible: (visible: boolean): void => {
    flareField?.setVisible(visible)
  },
  render: () => {
    loop.requestRender()
  },
})

/**
 * Recolors the outline of the face under the crosshair when a modifier key goes down or up.
 *
 * @param event The key event of the window.
 */
function onModifierKey(event: KeyboardEvent): void {
  if (getModifierOfKey(event.code) === undefined) {
    return
  }

  loop.holdPick()
}

/**
 * Fits the renderer and the camera to the size of the widget.
 *
 * The dock moves and resizes the widget node, so the canvas has to follow it.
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
  loop.requestRender()
}

/**
 * Builds the scene of the widget: the renderer, the camera and the lights.
 */
function createScene(): void {
  const target = canvas.value
  const gizmoTarget = gizmoCanvas.value

  if (target === null || gizmoTarget === null) {
    return
  }

  view = createViewScene(target, new PerspectiveCamera(FIELD_OF_VIEW, 1, 0.1, 10_000))

  // the scene and the camera of the widget, so a test reads the layers the view put into them and projects a place of
  // the scene to the canvas: the code mirror keeps its view on the content of the field the same way (TODO 443)
  const testCanvas = target as HTMLCanvasElement & { __arxViewScene?: unknown; __arxViewCamera?: unknown }

  testCanvas.__arxViewScene = view.scene
  testCanvas.__arxViewCamera = view.camera

  // the readout of the render performance asks this renderer, and the widget can not reach it another way
  renderPerformanceStore.setRenderer(view.renderer)

  // the walkable view shows the level with the preview lights for now (the lighting round replaces them)
  addPreviewLights(view.scene)

  gizmo = createOrientationGizmo(gizmoTarget, view.camera)
  selectionGizmo = createSelectionGizmo({
    scene: view.scene,
    camera: view.camera,
    canvas: target,
    onRender: (): void => {
      loop.requestRender()
    },
    localBoundsOf: (index) => {
      return localBoundsOfEntityModel(entityModels, index)
    },
    playerLocalBoundsOf: () => {
      return playerModel?.localBounds
    },
  })
  // the particles of the level: the fire of the lights, and the smoke it fades into
  particleField = createParticleField({
    scene: view.scene,
    onRender: (): void => {
      loop.requestRender()
    },
  })
  // the flares of the lights are sprites over the level, the way the game draws them
  flareField = createFlareField({
    scene: view.scene,
    onRender: (): void => {
      loop.requestRender()
    },
  })
  resize()
}

/**
 * Reads the models of the entities of a level into the scene.
 *
 * @remarks
 * The models are a second pass of the load: the list of the DLF is read once the mesh is on the screen, and the models
 * only go in while the same level is still the one the widget shows. A **reread** of the list (a delete, a paste, an
 * undo of one of them) comes through here too, with a new generation: the group of the moment goes first, and a load
 * that arrives late drops its own group (TODO 372).
 *
 * @param map The map of the scene.
 * @param dropped Whether the group of the moment has to leave the scene first (a reread of the list).
 */
function loadEntityModelsFor(map: ArxMap, dropped: boolean): void {
  if (view === undefined) {
    return
  }

  const scene = view
  const generation = ++entityModelsGeneration
  const requestedKey = entityModelCache.listKeyOf(map)
  let loadToken: symbol | undefined

  if (!dropped && map.entities.length > 0) {
    loadToken = startEntityModelsLoad(map.entities.length)
    entityModelsLoadToken = loadToken
  }

  if (dropped && entityModels !== undefined) {
    entityModelCache.store(entityModels, scene)
    entityModels = undefined
    entityModelCount.value = 0
    missingModelCount.value = 0
    // the outline stands on the models of the moment: without them it would keep the lines of the entities that are gone
    syncEntityOutline(true)
    selectionGizmo?.refresh()
  }

  if (dropped) {
    const nextKey = entityModelCache.listKeyOf(map)
    const cached = entityModelCache.take(nextKey)

    if (cached !== undefined) {
      entityModels = cached
      entityModelCache.key = nextKey
      updateEntityModels(cached, map.entities)
      updateEntityModelVisibility(cached, map, showHiddenEntities.value)
      cached.visible = isEntitiesVisible.value
      scene.scene.add(cached)
      entityModelCount.value = cached.children.length
      missingModelCount.value = cached.children.filter((child) => {
        return child.name === 'missing-model'
      }).length
      syncEntityOutline(true)
      selectionGizmo?.refresh()
      loop.requestRender()

      return
    }
  }

  loadEntityModelsOf(
    map,
    { loop, view: scene },
    () => {
      return loadedMap === map && generation === entityModelsGeneration
    },
    {
      zipData: levelZipData.value,
      onProgress: (done, total) => {
        if (loadToken !== undefined) {
          reportEntityModelsLoad(loadToken, done, total)
        }
      },
    },
  )
    .then((group) => {
      if (group === undefined) {
        return
      }

      // the load is not the current one of the level: this group is not the one of the scene
      if (loadedMap !== map || generation !== entityModelsGeneration) {
        detachEntityModels(group, scene)

        return
      }

      entityModels = group
      entityModelCache.key = requestedKey
      entityModelCount.value = group.children.length
      missingModelCount.value = group.children.filter((child) => {
        return child.name === 'missing-model'
      }).length
      // the selection may already be on an entity of the level: the outline and the selection box of the group wait
      // for the models
      syncEntityOutline(true)
      selectionGizmo?.refresh()
      loop.requestRender()

      // the list moved on while the models were read (a delete or a paste came in the middle): the group is of the list
      // of the start, so it is read again for the one the level has now
      if (group.children.length !== map.entities.length) {
        loadEntityModelsFor(map, true)
      }
    })
    .catch(() => {
      // a data directory without the models is not an error of the view: the entities are still in the list
    })
    .finally(() => {
      if (loadToken === undefined) {
        return
      }

      finishEntityModelsLoad(loadToken)

      if (entityModelsLoadToken === loadToken) {
        entityModelsLoadToken = undefined
      }
    })
}

/**
 * Reads the models of the entities of the loaded level again.
 *
 * @remarks
 * The steps that change the **list** of the DLF (the delete of the selected entities, and the paste of the clipboard) move
 * the indices of the entities, and the models of the scene were placed by the index of the load: the view reads them again,
 * with their new places, the way the list of the entities is read again. A step that only moves an entity keeps its models
 * and moves them ({@link updateEntityModels}).
 *
 * A list that only grew at the end (a paste or a copy) keeps the models it has and loads the new ones: the game loads
 * the FTL of a model once, and reading every entity again would drop the whole group from the scene for a moment. The
 * same goes for a list cut at the end (the undo of an append, or a delete of the last entities), where the models before
 * the cut stay.
 */
function reloadEntityModelsOfCurrentMap(): void {
  const map = loadedMap

  if (map === undefined) {
    return
  }

  const models = entityModels
  const previousKey = entityModelCache.key
  const nextKey = entityModelCache.listKeyOf(map)

  if (models !== undefined && previousKey !== undefined) {
    if (map.entities.length > models.children.length && (previousKey === '' || nextKey.startsWith(`${previousKey},`))) {
      const first = models.children.length
      const generation = ++entityModelsGeneration

      appendEntityModelsOf(models, map, first, {
        isCurrent: (): boolean => {
          return loadedMap === map && entityModels === models && generation === entityModelsGeneration
        },
        showHiddenEntities: showHiddenEntities.value,
      })
        .then((appended) => {
          if (loadedMap !== map || entityModels !== models || generation !== entityModelsGeneration) {
            return
          }

          if (!appended) {
            loadEntityModelsFor(map, true)

            return
          }

          entityModelCache.key = nextKey
          updateEntityModelVisibility(models, map, showHiddenEntities.value)
          models.visible = isEntitiesVisible.value
          entityModelCount.value = models.children.length
          missingModelCount.value = models.children.filter((child) => {
            return child.name === 'missing-model'
          }).length
          syncEntityOutline(true)
          selectionGizmo?.refresh()
          loop.requestRender()
        })
        .catch(() => {
          if (loadedMap === map && entityModels === models && generation === entityModelsGeneration) {
            loadEntityModelsFor(map, true)
          }
        })

      return
    }

    if (
      map.entities.length < models.children.length &&
      (nextKey === '' || previousKey.startsWith(`${nextKey},`)) &&
      truncateEntityModelsOf(models, map.entities.length)
    ) {
      entityModelCache.key = nextKey
      entityModelCount.value = models.children.length
      missingModelCount.value = models.children.filter((child) => {
        return child.name === 'missing-model'
      }).length
      syncEntityOutline(true)
      selectionGizmo?.refresh()
      loop.requestRender()

      return
    }
  }

  loadEntityModelsFor(map, true)
}

/**
 * Reads the models of the entities a non-whitespace script change can touch again.
 *
 * @remarks
 * The change of the instance script of an entity reads that model again; a change of the main script reads the models
 * of every entity of its class. The other instances stay in the scene.
 *
 * @param change The entity and the panels that changed in a way other than whitespace.
 */
function refreshEntityModelsOfCurrentMap(change: ScriptDialogContentChange): void {
  const map = loadedMap
  const models = entityModels

  if (map === undefined || models === undefined) {
    return
  }

  entityModelCache.clear()

  const generation = entityModelsGeneration

  refreshEntityModelsOf(models, map, change, showHiddenEntities.value)
    .then(() => {
      if (loadedMap !== map || entityModels !== models || generation !== entityModelsGeneration) {
        return
      }

      updateEntityModelVisibility(models, map, showHiddenEntities.value)
      entityModelCount.value = models.children.length
      missingModelCount.value = models.children.filter((child) => {
        return child.name === 'missing-model'
      }).length
      syncEntityOutline(true)
      selectionGizmo?.refresh()
      loop.requestRender()
    })
    .catch(() => {
      // a script that could not be read leaves the models of the moment in the scene
    })
}

function loadModelsOf(map: ArxMap): void {
  if (view === undefined) {
    return
  }

  entityModelCache.clear()

  const scene = view
  const generation = ++modelsGeneration

  // a data directory that changes rereads the model of the fog generator too: the old group goes before the new one
  fogModels.clear(scene)
  fogModels.load(
    map,
    scene,
    () => {
      return loadedMap === map && generation === modelsGeneration
    },
    () => {
      loop.requestRender()
    },
  )

  loadEntityModelsFor(map, false)

  // the model of the player: the spawn of the level, drawn as the human the game puts there (2026-11-24, the owner)
  loadPlayerModel({
    scene: scene.scene,
    onVariantChange: () => {
      // the first person variant is another mesh: the clones of the outline are stale after the swap
      syncEntityOutline(true)
      loop.requestRender()
    },
  })
    .then((model) => {
      if (loadedMap !== map || generation !== modelsGeneration) {
        model?.dispose()

        return
      }

      playerModel = model
      model?.placeAt(map)
      model?.updateFor(scene.camera.position)
      // the switch of the entities may be off when the model arrives: the spawn follows it like the entity models
      if (model !== undefined) {
        model.group.visible = isEntitiesVisible.value
      }

      hasPlayerModel.value = model !== undefined
      // the model may already be selected or under the crosshair: the outline of the player waits for the group
      syncEntityOutline(true)
      selectionGizmo?.refresh()
      loop.requestRender()
    })
    .catch(() => {
      // a data directory without the model is not an error of the view: the spawn is still editable in the list
    })
}

/**
 * Shows a map: the layers of the level go into the scene, and the camera starts from the player of the level.
 *
 * @remarks
 * The layers themselves live in `levelAttach.ts`: this is where the widget keeps them, and hands them back on the way
 * out. The models of the entities come later, when their files arrive, and only while the same level is still on the
 * screen.
 *
 * @param map The map the store loaded.
 */
function showMap(map: ArxMap): void {
  const target = canvas.value

  if (view === undefined || target === null) {
    return
  }

  const handles = attachLevel(map, {
    canvas: target,
    dragSelection,
    loop,
    selectionGizmo: () => {
      return selectionGizmo
    },
    view,
  })

  shown = handles.shown ?? []
  rooms = handles.rooms
  roomTint = handles.roomTint
  wireframe = handles.wireframe
  normals = handles.normals
  portalLines = handles.portalLines
  anchorLines = handles.anchorLines
  zones = handles.zones
  zoneCount.value = zones?.count ?? 0
  fogs = handles.fogs
  fogCount.value = fogs?.count ?? 0
  lightTextures = handles.lightTextures
  lightMarkers = handles.lightMarkers
  lightSelection = handles.lightSelection
  scriptPreviewMark = handles.scriptPreviewMark
  scriptPreviewLights = handles.scriptPreviewLights
  lightRadiusSpheres = handles.lightRadiusSpheres
  selection = handles.selection
  controls = handles.controls
  loadedMap = map
  entityOutline = handles.entityOutline

  // TODO 200: the models of the entities of the DLF, loaded over the level that is already on the screen
  loadModelsOf(map)

  loop.requestRender()
}

/**
 * Takes the map out of the scene again: the layers go back to the module that built them.
 */
function hideMap(): void {
  detachLevel(
    {
      controls,
      entityOutline,
      anchorLines,
      lightMarkers,
      lightRadiusSpheres,
      lightSelection,
      lightTextures,
      normals,
      portalLines,
      scriptPreviewLights,
      scriptPreviewMark,
      zones,
      fogs,
      rooms,
      selection,
      entityModels,
      shown,
      wireframe,
    },
    view,
  )

  shown = []
  rooms = undefined
  roomTint = undefined
  wireframe = undefined
  normals = undefined
  portalLines = undefined
  anchorLines = undefined
  lightTextures = undefined
  lightMarkers = undefined
  lightSelection = undefined
  scriptPreviewMark = undefined
  scriptPreviewLights = undefined
  lightRadiusSpheres = undefined
  selection = undefined
  controls = undefined
  entityOutline = undefined
  playerModel?.dispose()
  playerModel = undefined
  hasPlayerModel.value = false
  loadedMap = undefined
  entityModels = undefined
  if (entityModelsLoadToken !== undefined) {
    finishEntityModelsLoad(entityModelsLoadToken)
    entityModelsLoadToken = undefined
  }

  entityModelCache.clear()
  // a load of the entities that is on its way drops its group: the level it reads is gone
  entityModelsGeneration = entityModelsGeneration + 1

  fogModels.clear(view)

  entityModelCount.value = 0
  zoneCount.value = 0
  fogCount.value = 0
  missingModelCount.value = 0
}

/**
 * Keeps the breathing of the halos alive while the view stands still.
 *
 * @remarks
 * A halo grows and shrinks with the wave of the engine, so its frame is continuously asked for while the level has a
 * model with a halo. The flag of the group of the models says whether there is one, so a level without halos keeps the
 * on-demand drawing of the view. The chain stops while the tab is hidden.
 */
function animateHalos(): void {
  haloAnimationFrame = 0

  if (document.visibilityState !== 'visible') {
    return
  }

  haloAnimationFrame = requestAnimationFrame(animateHalos)

  if (entityModels?.userData.hasHalo === true && isEntitiesVisible.value) {
    loop.requestRender()
  }
}

/**
 * Starts the breathing chain of the halos if the page is visible and the chain is not running.
 */
function startHaloAnimation(): void {
  if (haloAnimationFrame === 0 && document.visibilityState === 'visible') {
    haloAnimationFrame = requestAnimationFrame(animateHalos)
  }
}

/**
 * Asks the view for a frame when the tab comes back: the browser may have dropped the frame an earlier request asked
 * for, and a view that keeps its old picture shows nothing of what changed in the background.
 */
function onVisibilityChange(): void {
  if (document.visibilityState === 'visible') {
    startHaloAnimation()
    loop.requestRender()

    return
  }

  if (haloAnimationFrame !== 0) {
    cancelAnimationFrame(haloAnimationFrame)
    haloAnimationFrame = 0
  }
}

onMounted(() => {
  createScene()
  startHaloAnimation()

  observer = new ResizeObserver(() => {
    resize()
  })

  // a tab that comes back from the background may have dropped the frame a render request of it owed: the view would
  // keep the picture it had when the tab went away, and only a click (the pointer lock's loop) would draw again
  // (2026-11-23, the owner: the view showed nothing until the first pointer lock)
  document.addEventListener('visibilitychange', onVisibilityChange)

  if (host.value !== null) {
    observer.observe(host.value)
  }

  // The level is not the widget's: it may have been loaded before this widget was even mounted, and it
  // stays loaded when the widget goes away (a layout reset rebuilds the dock, not the map). The watch
  // starts here and not in the setup, because `immediate` has to find the scene already built.
  stopWatching = watch(
    () => {
      return levelStore.map.value
    },
    (map, previous) => {
      if (previous !== undefined) {
        hideMap()
      }

      if (map !== undefined) {
        showMap(map)
      }
    },
    { immediate: true },
  )

  // the switches and the revisions of the view: the same wiring for every widget, in `viewWatches.ts`
  stopWatches = bindViewWatches(watchHost)

  // the model of the player follows the spawn, fades while the camera stands on it, and turns to the first person
  // variant while the camera is in its body
  stopWatches.push(
    // the model of the player is a model of the level too: the switch of the entities takes it off the frame with them
    // (the watch of the entities itself may fire before the model arrives, so the widget follows the switch on its own)
    watch(isEntitiesVisible, (visible) => {
      if (playerModel !== undefined) {
        playerModel.group.visible = visible
      }

      syncEntityOutline(true)
      loop.requestRender()
    }),
    watch(spawnRevision, () => {
      if (loadedMap !== undefined && playerModel !== undefined) {
        playerModel.placeAt(loadedMap)

        if (view !== undefined) {
          playerModel.updateFor(view.camera.position)
        }

        loop.requestRender()
      }
    }),
    watch(
      () => {
        return cameraStore.pose.value
      },
      () => {
        if (playerModel !== undefined && view !== undefined) {
          playerModel.updateFor(view.camera.position)
          loop.requestRender()
        }
      },
    ),
    // the models read the data directory of the level, and the folder can arrive after the level: the textures follow
    // it on their own (the catalog watches it), the models are read again here (TODO 352)
    watch(dataDirState, () => {
      if (loadedMap === undefined) {
        return
      }

      const map = loadedMap

      detachEntityModels(entityModels, view)
      entityModels = undefined
      entityModelCount.value = 0
      missingModelCount.value = 0
      playerModel?.dispose()
      playerModel = undefined
      hasPlayerModel.value = false
      syncEntityOutline(true)
      selectionGizmo?.refresh()

      loadModelsOf(map)
    }),
  )

  globalThis.addEventListener('keydown', onModifierKey)
  globalThis.addEventListener('keyup', onModifierKey)
  document.addEventListener('mousedown', dragSelection.onMouseDown)
  document.addEventListener('mouseup', dragSelection.onMouseUp)
  document.addEventListener('dblclick', dragSelection.onDoubleClick)
})

// the level is not the widget's: it may have been loaded before this widget was even mounted, and it
// stays loaded when the widget goes away (a layout reset rebuilds the dock, not the map)
onBeforeUnmount(() => {
  if (haloAnimationFrame !== 0) {
    cancelAnimationFrame(haloAnimationFrame)
    haloAnimationFrame = 0
  }

  stopWatching?.()
  stopWatching = undefined

  if (entityModelsLoadToken !== undefined) {
    finishEntityModelsLoad(entityModelsLoadToken)
    entityModelsLoadToken = undefined
  }

  for (const stop of stopWatches) {
    stop()
  }

  stopWatches = []

  unregisterDynamicLights()
  unregisterParticles()
  unregisterFlares()

  globalThis.removeEventListener('keydown', onModifierKey)
  globalThis.removeEventListener('keyup', onModifierKey)
  document.removeEventListener('mousedown', dragSelection.onMouseDown)
  document.removeEventListener('mouseup', dragSelection.onMouseUp)
  document.removeEventListener('dblclick', dragSelection.onDoubleClick)

  selection?.dispose()
  selection = undefined

  // the wireframe holds the render target of the negative look, so it goes with the widget (the level stays: its
  // geometry and material belong to the store)
  wireframe?.dispose()
  wireframe = undefined

  // the normals are the lines of this view, built from the polygons of the level: nothing of them belongs to the store
  cancelNormalsRebuild()
  normals?.dispose()
  normals = undefined

  selectionGizmo?.dispose()
  selectionGizmo = undefined
  particleField?.dispose()
  particleField = undefined
  flareField?.dispose()
  flareField = undefined

  document.removeEventListener('visibilitychange', onVisibilityChange)
  observer?.disconnect()
  observer = undefined
  cameraStore.setDriver(undefined)
  controls?.dispose()
  controls = undefined

  loop.stop()

  gizmo?.dispose()
  gizmo = undefined

  if (view !== undefined) {
    // a rebuilt dock puts a new view in place before this one goes: the readout keeps the newer renderer
    if (renderPerformanceStore.renderer.value === view.renderer) {
      renderPerformanceStore.setRenderer(undefined)
    }

    disposeViewScene(view)
    view = undefined
  }
})
</script>

<template>
  <div
    ref="host"
    class="View3DWidget"
    :data-player-model="hasPlayerModel"
    :data-flares="flareCount"
    :data-zones="zoneCount"
    :data-fogs="fogCount"
    :data-player-hover="playerHovered"
    :data-entity-models="entityModelCount"
    :data-missing-models="missingModelCount"
  >
    <canvas ref="canvas" class="stage"></canvas>
    <div v-if="isSwapCurtainShown" class="swap-curtain" aria-hidden="true" />
    <!-- the crosshair marks the middle of the level: while the level loads, the status text is there -->
    <Crosshair v-if="status === '' && hasLevel" />
    <!-- the tools of the view, in the top right corner: the edit modes, with the snap of the transform under the
         translate and the rotation step under the rotate -->
    <div class="view-tools">
      <div class="mode-switcher" role="group" :aria-label="t('view.editMode')">
        <ToggleButton
          class="mode-toggle tool-toggle"
          :pressed="transformVisible"
          :label="t('view.transform')"
          :tooltip="t('view.transformTooltip')"
          tooltip-placement="left"
          @update:pressed="transformVisible = $event"
        >
          <Move3d :size="15" aria-hidden="true" />
        </ToggleButton>
        <ToggleButton
          class="mode-toggle tool-toggle"
          :pressed="rotateVisible"
          :label="t('view.rotate')"
          :tooltip="t('view.rotateTooltip')"
          tooltip-placement="left"
          @update:pressed="rotateVisible = $event"
        >
          <Rotate3d :size="15" aria-hidden="true" />
        </ToggleButton>
        <ToggleButton
          class="mode-toggle tool-toggle"
          :pressed="scaleVisible"
          :label="t('view.scale')"
          :tooltip="t('view.scaleTooltip')"
          tooltip-placement="left"
          @update:pressed="scaleVisible = $event"
        >
          <Scale3d :size="15" aria-hidden="true" />
        </ToggleButton>
      </div>
      <ToggleButton
        v-if="transformVisible"
        class="snap-toggle tool-toggle"
        :pressed="snapActive"
        :label="t('view.snapSelection')"
        :tooltip="snapTooltip"
        tooltip-placement="left"
        :data-shifted="snapModifierHeld"
        @update:pressed="toggleMagnet"
      >
        <Magnet :size="15" />
      </ToggleButton>
      <button
        v-if="rotateVisible"
        class="rotation-snap-toggle tool-toggle"
        type="button"
        :aria-label="t('view.rotationSnapStep')"
        v-tooltip="{ content: rotationSnapTooltip, placement: 'left' }"
        :data-shifted="snapModifierHeld"
        @click="cycleRotationSnap"
      >
        {{ rotationSnapLabel }}
      </button>
    </div>
    <div class="gizmo" aria-hidden="true">
      <canvas ref="gizmoCanvas"></canvas>
    </div>
    <div v-if="hud !== ''" class="hud">{{ hud }}</div>
    <div v-if="roomReadout !== ''" class="room-readout">{{ roomReadout }}</div>
    <p v-if="status !== ''" class="status">{{ status }}</p>
  </div>
</template>

<style scoped lang="scss">
@use '../../../palette' as *;

// The 3D view: the canvas fills the widget and the renderer follows its size. The readout and the
// status line are plain elements above the canvas (the readout is not painted into it), so both are
// selectable and stylable, and neither takes the pointer away from the canvas.
.View3DWidget {
  position: relative;

  height: 100%;
  overflow: hidden;
  background: $surface-widget;
  color: $text-muted;

  .stage {
    display: block;
    width: 100%;
    height: 100%;
  }

  // the black cover of the texture swap: above the canvas, and before the overlays of the view in the DOM, so the
  // compass and the camera readout paint over it (TODO 242)
  .swap-curtain {
    position: absolute;
    inset: 0;
    background: $ink;
    pointer-events: none;
  }

  // the tools of the view: the three edit modes on top, the snap of the transform under the translate and the
  // rotation step under the rotate, in the top right corner above the canvas
  .view-tools {
    position: absolute;
    top: 8px;
    right: 8px;
    display: grid;
    grid-template-columns: repeat(3, 28px);
    gap: 4px 2px;
    align-items: start;
    justify-items: start;
  }

  .tool-toggle {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    padding: 0;
    color: $text-muted;
    background: rgba($surface-app, 0.72);
    border: 1px solid $border-dark;
    border-radius: 4px;
    cursor: pointer;

    &[aria-pressed='true'] {
      color: $accent;
      background: rgba($accent, 0.18);
      border-color: $interactive;
    }

    // the temporary state of Shift reads as a ring: the fill is the switch the author left on, the ring is the key
    &[data-shifted='true'] {
      box-shadow: 0 0 0 1px $accent;
    }

    &:hover:not(:disabled) {
      color: $text;
      background: rgba($surface-app, 0.72);
    }
  }

  // the mode buttons sit together as one group: the one that is on is the active edit mode
  .mode-switcher {
    grid-column: 1 / -1;
    display: flex;
    gap: 2px;
  }

  // the snap of the translate sits under the transform, and the step of the rotate under the rotate
  .snap-toggle {
    grid-column: 1;
  }

  .rotation-snap-toggle {
    grid-column: 2;
    justify-self: center;
    width: auto;
    min-width: 38px;
    padding: 0 6px;
    // the text reads lighter than the icon at the same token: this keeps the off state beside the magnet icon
    color: $text-icon;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  // the compass sits in a translucent disc, so the thin triad reads on a light level and on the dark
  // empty space alike; it takes no pointer, the canvas below keeps the pointer lock. The disc is a bit
  // smaller than the square the helper draws in: the canvas is transparent around the triad, so it can
  // hang over the edge of the disc without showing
  .gizmo {
    position: absolute;
    right: 8px;
    bottom: 8px;
    width: 110px;
    height: 110px;
    border-radius: 50%;
    background: rgba($ink, 0.35);
    pointer-events: none;

    canvas {
      position: absolute;
      top: 50%;
      left: 50%;
      display: block;
      width: 128px;
      height: 128px;
      transform: translate(-50%, -50%);
    }
  }

  // the camera readout: two lines, in the game's debug hud format
  .hud {
    position: absolute;
    top: 8px;
    left: 8px;
    padding: 4px 8px;
    font-family: monospace;
    font-size: 12px;
    line-height: 1.4;
    white-space: pre;
    color: $text;
    background: rgba($surface-app, 0.72);
    border-radius: 3px;
    pointer-events: none;
  }

  // the room under the crosshair: the quiet box of the readout, at the bottom of the view, where it does not fight
  // with the numbers of the camera (and with the compass in the corner)
  .room-readout {
    position: absolute;
    bottom: 8px;
    left: 50%;
    max-width: calc(100% - 32px);
    padding: 4px 10px;
    overflow: hidden;
    font-family: monospace;
    font-size: 12px;
    line-height: 1.4;
    white-space: nowrap;
    color: $text;
    text-overflow: ellipsis;
    background: rgba($surface-app, 0.72);
    border-radius: 3px;
    transform: translateX(-50%);
    pointer-events: none;
  }

  .status {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    margin: 0;
    padding: 16px;
    font-size: 13px;
    text-align: center;
    pointer-events: none;
  }
}
</style>
