import type { Group, Mesh, PerspectiveCamera } from 'three'
import type { ArxMap } from '../../../../generator/ArxMap.ts'
import { WIREFRAME_WITHOUT_MESH, arxVector3toVector3 } from '../../../../generator/meshes.ts'
import { loadEntityModels, updateEntityModelVisibility } from '../../../modules/level/entities/entityModels.ts'
import { hoveredViewGroup } from '../../../modules/groups/groupHighlight.ts'
import { isPlayerHovered, isPlayerViewHovered } from '../../../modules/level/entities/playerSpawn.ts'
import { disposeModelGroups } from '../../../modules/level/entities/interactiveModel/views.ts'
import { zipFilesWithAssetsOf } from '../../../modules/level/assets/assetFiles.ts'
import { zipFilesOf, type ZipFiles } from '../../../modules/level/source/zipFiles.ts'
import { hoveredLightOf, lightHoverStore } from '../../../modules/selection/lightHoverStore.ts'
import { entityHoverStore } from '../../../modules/selection/entityHoverStore.ts'
import { selectionStore } from '../../../modules/selection/selectionStore.ts'
import { isScriptPreviewOn, scriptPreview } from '../../../modules/roomsDsl/scriptPreview.ts'
import { cameraStore } from '../camera/cameraStore.ts'
import { flatNormals } from '../../../modules/level/edit/lightingProfile.ts'
import { isAnchorTicksVisible, isAnchorsVisible } from '../../../modules/anchors/anchorMode.ts'
import { anchorGraphState } from '../../../modules/anchors/anchorGraphStore.ts'
import {
  isEntitiesVisible,
  isLightsVisible,
  isNormalsVisible,
  showHiddenEntities,
  isWireframeVisible,
  isExportGridVisible,
  isZonesVisible,
  isFogsVisible,
} from '../shared/levelDisplay.ts'
import { attachWireframe, viewMeshesOf, type LevelWireframe } from '../shared/levelScene.ts'
import { attachAnchorOverlay, type AnchorOverlay } from '../shared/anchorOverlay.ts'
import {
  disposeLightMarkers,
  createLightMarkers,
  createLightMarkerTextures,
  type LightMarkerTextures,
} from '../shared/lightMarkers.ts'
import { createLightRadiusSpheres, type LightRadiusSpheres } from '../shared/lightRadiusSpheres.ts'
import { createLightSelectionOverlay, type LightSelectionOverlay } from '../shared/lightSelectionOverlay.ts'
import { attachNormals, normalsLayers, type NormalsOverlay } from '../shared/normalsOverlay.ts'
import { attachPortalLines, type PortalOverlay } from '../shared/portalOverlay.ts'
import { createRoomOverlay, type RoomOverlay } from '../shared/roomOverlay.ts'
import { createRoomTint, type RoomTint } from '../shared/roomTint.ts'
import { createScriptPreviewOverlay, type ScriptPreviewOverlay } from '../shared/scriptPreviewOverlay.ts'
import { createZoneOverlay, type ZoneOverlay } from '../shared/zoneOverlay.ts'
import { createFogOverlay, type FogOverlay } from '../shared/fogOverlay.ts'
import type { ViewScene } from '../shared/viewScene.ts'
import { CameraControls } from './cameraControls.ts'
import { editedLightOf } from './editedLight.ts'
import type { FrameLoop } from './frameLoop.ts'
import {
  applyRoomHighlight,
  cancelNormalsRebuild,
  markRoomsPainted,
  selectedPolygonsOf,
  updateVisibility,
  type OverlayHost,
} from './overlays.ts'
import { createEntityOutline, type EntityOutline } from './entityOutline.ts'
import { createPolygonSelectionOverlay, type PolygonSelectionOverlay } from './polygonSelection.ts'
import type { SelectionGizmo } from './selectionGizmo.ts'
import type { SelectionDrag } from './useSelectionDrag.ts'

export type LevelHandles = {
  anchorLines?: AnchorOverlay
  controls?: CameraControls
  entityOutline?: EntityOutline
  lightMarkers?: Group
  lightRadiusSpheres?: LightRadiusSpheres
  lightSelection?: LightSelectionOverlay
  lightTextures?: LightMarkerTextures
  normals?: NormalsOverlay
  portalLines?: PortalOverlay
  rooms?: RoomOverlay
  roomTint?: RoomTint
  selection?: PolygonSelectionOverlay
  scriptPreviewMark?: ScriptPreviewOverlay
  scriptPreviewLights?: LightSelectionOverlay
  shown?: Mesh[]
  entityModels?: Group
  wireframe?: LevelWireframe
  zones?: ZoneOverlay
  fogs?: FogOverlay
}

export type LevelContext = {
  readonly canvas: HTMLCanvasElement
  readonly dragSelection: SelectionDrag
  readonly loop: FrameLoop
  readonly selectionGizmo: () => SelectionGizmo | undefined
  readonly view: ViewScene<PerspectiveCamera>
}

/**
 * The fill of the ring of a light a `with light` line of the `.rooms` source made.
 *
 * @remarks
 * The lilac of the mark of the faces (`scriptPreviewOverlay`), at the transparency of the fill of a picked light: the two
 * marks of a line of the source read as one (2026-12-08, the owner).
 */
const PREVIEW_RING_FILL = 'rgba(210, 149, 228, 0.35)'

/**
 * Puts the mark of the lines of the caret of the `.rooms` editor on the scene.
 *
 * @remarks
 * The editor writes the faces and the lights of the lines of the caret into a store (`scriptPreview`), and this puts
 * them on the view: the faces in the lilac of the format, and the ring of the light of a `with light` line, with the
 * markers of the lights. The mark is off while the switch of the editor is off, and the faces of a source are a reading
 * aid: they are not a selection, and nothing of the level follows them.
 *
 * @param handles The mark of the faces and the rings of the lights of the view.
 * @param map The level the mark is drawn on.
 */
export function updateScriptPreviewOf(
  handles: Pick<LevelHandles, 'scriptPreviewMark' | 'scriptPreviewLights'>,
  map: ArxMap,
): void {
  const { scriptPreviewMark, scriptPreviewLights } = handles
  const preview = scriptPreview.value

  if (scriptPreviewMark !== undefined) {
    scriptPreviewMark.setVisible(isScriptPreviewOn.value)
    scriptPreviewMark.setPolygons(preview.polygons, arxVector3toVector3(map.scenePosition))
  }

  if (scriptPreviewLights !== undefined) {
    scriptPreviewLights.group.visible = isLightsVisible.value
    scriptPreviewLights.update(map.lights, new Set(preview.lights))
  }
}

/**
 * Builds the layers of a level over the scene of the view.
 *
 * @param map The map the store loaded.
 * @param context The scene, the loop and the gestures of the widget that owns them.
 *
 * @returns The handles of the layers: the widget keeps them, and `detachLevel` takes them off again.
 */
export function attachLevel(map: ArxMap, context: LevelContext): LevelHandles {
  const { dragSelection, loop, view } = context
  const shown = viewMeshesOf(map.meshes)

  for (const mesh of shown) {
    view.scene.add(mesh)
  }

  // the room map shares the geometry of the level: it is one more mesh over the same buffers
  const rooms = createRoomOverlay(map)

  markRoomsPainted()

  // the wireframe is a switch: the view puts it over the mesh only while it is on, and every line takes the color of
  // the flat color of the texture of its face
  const wireframe = attachWireframe(view.scene, map.wireframeGeometryFor(isExportGridVisible.value), {
    colored: true,
    gray: WIREFRAME_WITHOUT_MESH,
  })

  wireframe.setVisible(isWireframeVisible.value)

  // the normals are an overlay of their own: a line per face and per corner, built from the visible polygons, and the
  // two switches decide which of the layers is on. Only this view draws them (2026-11-23, the owner)
  const normals = attachNormals(view.scene)

  normals.setLayers(normalsLayers.value)
  normals.setFlat(flatNormals.value)
  normals.setSource(map.visiblePolygons, arxVector3toVector3(map.scenePosition), selectedPolygonsOf(map))
  normals.setVisible(isNormalsVisible.value)

  // the portal outline has no geometry in the level: it is built from the list of the portals, over the same space
  const portalLines = attachPortalLines(view.scene, map.fts.portals, arxVector3toVector3(map.scenePosition))
  // The anchor graph is a debug read like the portal outline, but it has its own switch and mode.
  const anchorLines = attachAnchorOverlay(view.scene)

  anchorLines.setTicksVisible(isAnchorTicksVisible.value)

  if (isAnchorsVisible.value) {
    const anchorState = anchorGraphState.value

    if (anchorState?.map === map) {
      anchorLines.setAnchors(anchorState.anchors, arxVector3toVector3(map.scenePosition))
    }
  }

  anchorLines.setVisible(isAnchorsVisible.value)
  // the zones of the DLF: their polygons over the mesh, as a read of the level (TODO 203)
  const zones = createZoneOverlay(view.scene, map.dlf.zones)

  zones.setVisible(isZonesVisible.value)

  // the fogs of the DLF: a sphere for each volume, as a read of the level (TODO 202)
  const fogs = createFogOverlay(view.scene, map.dlf.fogs)

  fogs.setVisible(isFogsVisible.value)

  // the lights of the LLF: a sparkle for each, at the place of the light, with the color and the fallStart of it
  const lightTextures = createLightMarkerTextures()
  const lightMarkers = createLightMarkers(map.lights, lightTextures, (light) => {
    return map.isHiddenLight(light)
  })

  lightMarkers.visible = isLightsVisible.value
  view.scene.add(lightMarkers)

  // the ring of the selected lights: a sprite per pick, over the marker, in the place of the light
  const lightSelection = createLightSelectionOverlay()

  lightSelection.group.visible = isLightsVisible.value
  lightSelection.update(map.lights, selectionStore.lights.value, hoveredLightOf(lightHoverStore))
  view.scene.add(lightSelection.group)

  // the entities of the DLF: the outline of the picked and of the selected model, in the frame of the canvas. The
  // markers of the first slice are gone, the models are the things the author sees and picks (2026-11-28, the owner).
  // The level is not an occluder of the outline: a hidden mesh or a wall does not cut the line (2026-12-01, the owner)
  const entityOutline = createEntityOutline(view.renderer)

  // the debug spheres of the falloff of the light the editor edits: green for the fall start, red for the fall end
  // the debug spheres are a switch of their own, not a part of the light markers: the fall start and the fall end are
  // read on the light the editor edits, and the marker display has a switch of its own
  const lightRadiusSpheres = createLightRadiusSpheres()

  lightRadiusSpheres.update(editedLightOf(map.lights))
  view.scene.add(lightRadiusSpheres.group)
  view.scene.add(rooms.mesh)

  // the tint of the rooms paints the hover and the pick over the textured level, while the room map is off (TODO 380)
  const roomTint = createRoomTint(map)

  for (const mesh of roomTint.meshes) {
    view.scene.add(mesh)
  }

  // the switches read the wireframe too (its lines follow the mesh), so they come after it is there: a fresh load
  // with the mesh on then starts in the inverted look, not in the gray of a hidden level
  const host: OverlayHost = {
    anchorLines: () => {
      return anchorLines
    },
    loadedMap: () => {
      return map
    },
    normals: () => {
      return normals
    },
    portalLines: () => {
      return portalLines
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
    zones: () => {
      return zones
    },
    fogs: () => {
      return fogs
    },
  }

  updateVisibility(host)
  applyRoomHighlight(host)

  loop.resetPick()

  const selection = createPolygonSelectionOverlay(view.scene, arxVector3toVector3(map.scenePosition), view.renderer)

  // the mark of the lines of the caret of the `.rooms` editor: the faces of the source in the lilac of the format, and the
  // ring of the light of a `with light` line (2026-12-08, the owner; TODO 426)
  const scriptPreviewMark = createScriptPreviewOverlay()

  for (const mesh of scriptPreviewMark.meshes) {
    view.scene.add(mesh)
  }

  const scriptPreviewLights = createLightSelectionOverlay(PREVIEW_RING_FILL)

  view.scene.add(scriptPreviewLights.group)
  updateScriptPreviewOf({ scriptPreviewMark, scriptPreviewLights }, map)

  dragSelection.updateHighlight()
  loop.requestRender()

  // a level change builds a new camera: the old one has to let the pointer and the listeners go
  const controls = new CameraControls({
    canvas: context.canvas,
    camera: view.camera,
    scene: map.scenePosition,
    player: map.player,
    onPoseChange: (pose): void => {
      cameraStore.setPose(pose)
      loop.requestRender()
    },
    canLock: (): boolean => {
      return context.selectionGizmo()?.canLock() ?? true
    },
    onLockChange: (locked: boolean): void => {
      context.selectionGizmo()?.setEnabled(!locked)

      if (locked) {
        loop.startLoop()

        return
      }

      loop.requestRender()
    },
  })

  // the camera controls widget moves this camera, so it needs a handle on it
  cameraStore.setDriver({
    applyPose: (pose): void => {
      controls.applyPose(pose)
    },
    moveToSpawn: (): void => {
      controls.applySpawnPose()
    },
  })

  loop.requestRender()

  return {
    anchorLines,
    controls,
    entityOutline,
    lightMarkers,
    lightRadiusSpheres,
    lightSelection,
    lightTextures,
    normals,
    portalLines,
    rooms,
    roomTint,
    scriptPreviewLights,
    scriptPreviewMark,
    selection,
    shown,
    wireframe,
    zones,
    fogs,
  }
}

/**
 * Takes the models of the entities out of the scene, and frees them.
 *
 * @remarks
 * The models read the data directory of the level, and the widget reads them again when the directory changes
 * (`TODO 352`): the old group goes before the new one arrives, so the scene never shows two sets of them.
 *
 * @param models The group {@link loadEntityModelsOf} built, or `undefined` when there is none.
 * @param view The scene of the widget, or `undefined` when it is gone.
 */
export function detachEntityModels(models: Group | undefined, view: ViewScene<PerspectiveCamera> | undefined): void {
  if (models === undefined) {
    return
  }

  view?.scene.remove(models)
  disposeModelGroups(models)
}

/**
 * Takes the light layer of the map out of the scene.
 *
 * @param handles The handles of the level.
 * @param view The scene the handles were built in.
 */
function detachLightsAndEntity(handles: LevelHandles, view: ViewScene<PerspectiveCamera> | undefined): void {
  const { entityOutline, entityModels, lightMarkers, lightTextures, lightSelection, lightRadiusSpheres } = handles

  if (lightMarkers !== undefined) {
    view?.scene.remove(lightMarkers)
    disposeLightMarkers(lightMarkers)
  }

  if (lightTextures !== undefined) {
    for (const texture of Object.values(lightTextures)) {
      texture.dispose()
    }
  }

  if (lightSelection !== undefined) {
    view?.scene.remove(lightSelection.group)
    lightSelection.dispose()
  }

  if (lightRadiusSpheres !== undefined) {
    view?.scene.remove(lightRadiusSpheres.group)
    lightRadiusSpheres.dispose()
  }

  // the selected lights are indices of the level that went: a new level has a list of its own
  selectionStore.clearLights()
  lightHoverStore.set(undefined)

  entityOutline?.dispose()

  // the selected entity is an index of the level that went: a new level has a list of its own
  selectionStore.clearEntities()
  entityHoverStore.set(undefined)
  // the model of the player went with the level: the crosshair has nothing to hover over any more
  isPlayerHovered.value = false
  isPlayerViewHovered.value = false
  hoveredViewGroup.value = undefined

  detachEntityModels(entityModels, view)
}

/**
 * Takes the meshes of a level out of the scene.
 *
 * @param view The scene, or `undefined` when it is already gone.
 * @param meshes The meshes to remove.
 */
function detachShownMeshesOf(view: ViewScene<PerspectiveCamera> | undefined, meshes: readonly Mesh[]): void {
  for (const mesh of meshes) {
    view?.scene.remove(mesh)
  }
}

/**
 * Takes the room overlays of a level out of the scene.
 *
 * @param handles The handles of the level.
 * @param view The scene, or `undefined` when it is already gone.
 */
function detachRoomLayersOf(handles: LevelHandles, view: ViewScene<PerspectiveCamera> | undefined): void {
  if (handles.roomTint !== undefined) {
    detachShownMeshesOf(view, handles.roomTint.meshes)
    handles.roomTint.dispose()
  }

  // the room map is a mesh of its own, and not one of the meshes of the level: the detach takes it out with the tint,
  // or the rooms of the level that went stay in the scene over the level that came (2026-12-14, the owner: a map
  // switch in the room view left the colored rooms of the level before it)
  if (handles.rooms !== undefined) {
    view?.scene.remove(handles.rooms.mesh)
    handles.rooms.dispose()
  }
}

/**
 * Takes the script preview of a level out of the scene.
 *
 * @param handles The handles of the level.
 * @param view The scene, or `undefined` when it is already gone.
 */
function detachScriptPreviewOf(handles: LevelHandles, view: ViewScene<PerspectiveCamera> | undefined): void {
  if (handles.scriptPreviewMark !== undefined) {
    detachShownMeshesOf(view, handles.scriptPreviewMark.meshes)
    handles.scriptPreviewMark.dispose()
  }

  if (handles.scriptPreviewLights !== undefined) {
    view?.scene.remove(handles.scriptPreviewLights.group)
    handles.scriptPreviewLights.dispose()
  }
}

/**
 * Takes the layers of a level out of the scene.
 *
 * @remarks
 * The geometry and the material belong to the store, so this only removes the wrappers of this widget: a rebuilt
 * widget puts the level back at once. The camera goes with the map: the store keeps the last pose it reported, but
 * nothing is left to move.
 *
 * @param handles What `attachLevel` handed over, as it stands now (a widget that went away mid-load has holes in it).
 * @param view The scene the handles were built in, or `undefined` when the scene is already gone.
 */
export function detachLevel(handles: LevelHandles, view: ViewScene<PerspectiveCamera> | undefined): void {
  detachShownMeshesOf(view, handles.shown ?? [])
  detachLightsAndEntity(handles, view)
  detachRoomLayersOf(handles, view)

  handles.wireframe?.dispose()
  cancelNormalsRebuild()
  handles.anchorLines?.dispose()
  handles.normals?.dispose()
  handles.portalLines?.dispose()
  handles.zones?.dispose()
  handles.fogs?.dispose()
  handles.selection?.dispose()

  detachScriptPreviewOf(handles, view)

  // the crosshair store is not cleared here: the dock is rebuilt when the stored layout arrives, and the old
  // view unmounts after the new one has already picked a face — a write of `undefined` here would hide that
  // face from the inspector. The widgets read the store together with the level, so an index the level no
  // longer has reads as nothing anyway, and the next frame of the live view reports the face it is on.
  cameraStore.setDriver(undefined)
  handles.controls?.dispose()
}

/**
 * What the loader of the entity models reads from the widget.
 */
export type EntityModelsContext = {
  readonly loop: FrameLoop
  readonly view: ViewScene<PerspectiveCamera>
}

/**
 * What the load of the entity models reads from its caller.
 */
export type LoadEntityModelsOfOptions = {
  /**
   * The bytes of the zip the level came from, when it came from one: the models of the zip are read from it.
   */
  readonly zipData?: ArrayBuffer
  /**
   * Called after every entity, with how many models are in and how many entities the level has.
   */
  readonly onProgress?: (done: number, total: number) => void
}

/**
 * Loads the models of the entities of a level, over a level that is already in the scene.
 *
 * @remarks
 * The models are a second pass of the load: the list of the DLF is read once the mesh is on the screen, and the models
 * only go in while the same level is still the one the widget shows. A data directory without the FTLs leaves the
 * entities without a picture, which is not an error of the view.
 *
 * @param map The map of the scene.
 * @param context The scene and the loop of the widget.
 * @param isCurrent Whether the level is still the one of the scene when the models arrive.
 * @param options The zip of the level and the progress callback of the load.
 *
 * @returns The group of the models, or `undefined` when it could not be loaded.
 */
export async function loadEntityModelsOf(
  map: ArxMap,
  context: EntityModelsContext,
  isCurrent: () => boolean,
  options: LoadEntityModelsOfOptions = {},
): Promise<Group | undefined> {
  const { zipData, onProgress } = options
  let zipFiles: ZipFiles | undefined

  if (zipData !== undefined) {
    zipFiles = await zipFilesOf(zipData)
  }

  // the assets the level carries from the copies of entities (their models and scripts) win over the zip and the game
  zipFiles = zipFilesWithAssetsOf(zipFiles, map.assets)

  const models = await loadEntityModels(map, {
    fetchImpl: fetch,
    zipFiles,
    showHiddenEntities: showHiddenEntities.value,
    onProgress,
  }).catch((error: unknown) => {
    console.warn('[entity-models] the models of the entities could not be loaded.', error)

    return undefined
  })

  if (models === undefined || !isCurrent()) {
    models?.dispose()

    return undefined
  }

  updateEntityModelVisibility(models.group, map, showHiddenEntities.value)
  models.group.visible = isEntitiesVisible.value
  context.view.scene.add(models.group)
  context.loop.requestRender()

  return models.group
}
