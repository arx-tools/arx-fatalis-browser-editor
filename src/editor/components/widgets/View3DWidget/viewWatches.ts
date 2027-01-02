import type { Group } from 'three'
import { watch } from 'vue'
import type { ArxMap } from '../../../../generator/ArxMap.ts'
import { arxVector3toVector3 } from '../../../../generator/meshes.ts'
import {
  scriptDialogContentChange,
  type ScriptDialogContentChange,
} from '../../../modules/entities/entityScriptDialog.ts'
import { hoveredFaceGroup, hoveredViewGroup, renamingFaceGroup } from '../../../modules/groups/groupHighlight.ts'
import {
  hoveredViewGroupMembers,
  selectedGroupEntities,
  selectedGroupLights,
} from '../../../modules/groups/groupSelection.ts'
import { activeFaceGroups } from '../../../modules/groups/groupState.ts'
import { isAnchorTicksVisible, isAnchorsVisible } from '../../../modules/anchors/anchorMode.ts'
import { anchorGraphState } from '../../../modules/anchors/anchorGraphStore.ts'
import { levelRevision } from '../../../modules/level/edit/editing.ts'
import { isTexturesVisible } from '../../../modules/level/edit/levelTextures.ts'
import { entitiesRevision } from '../../../modules/level/edit/entityEditing.ts'
import { updateEntityModelVisibility, updateEntityModels } from '../../../modules/level/entities/entityModels.ts'
import { hiddenEntitiesRevision, hiddenLightsRevision } from '../../../modules/groups/groupVisibility.ts'
import { lightsRevision } from '../../../modules/level/edit/lightEditing.ts'
import { isDynamicLightsVisible, isStaticLightsVisible } from '../../../modules/level/edit/dynamicLights.ts'
import { flatNormals, lightingProfile } from '../../../modules/level/edit/lightingProfile.ts'
import { fallEndSphereVisible, fallStartSphereVisible } from '../../../modules/level/edit/lightSpheres.ts'
import { portalRevision } from '../../../modules/rooms/portalSync.ts'
import { roomRevision } from '../../../modules/rooms/roomRevision.ts'
import { hoveredRoom, litRooms, renamingRoom } from '../../../modules/rooms/roomStore.ts'
import { hoveredLightOf, lightHoverStore } from '../../../modules/selection/lightHoverStore.ts'
import {
  hoveredPlayerOf,
  isPlayerHovered,
  isPlayerInspectorHovered,
  isPlayerViewHovered,
} from '../../../modules/level/entities/playerSpawn.ts'
import { entityHoverStore, hoveredEntityOf } from '../../../modules/selection/entityHoverStore.ts'
import { isScriptPreviewOn, scriptPreview } from '../../../modules/roomsDsl/scriptPreview.ts'
import { selectionStore } from '../../../modules/selection/selectionStore.ts'
import {
  isEntitiesVisible,
  isLightsVisible,
  isMeshVisible,
  isNormalsVisible,
  isPortalsVisible,
  isZonesVisible,
  isFogsVisible,
  isRoomColorsVisible,
  showHiddenEntities,
  isWireframeVisible,
  isExportGridVisible,
} from '../shared/levelDisplay.ts'
import { updateLightMarkers, type LightMarkerTextures } from '../shared/lightMarkers.ts'
import type { LevelWireframe } from '../shared/levelScene.ts'
import type { LightRadiusSpheres } from '../shared/lightRadiusSpheres.ts'
import type { LightSelectionOverlay } from '../shared/lightSelectionOverlay.ts'
import type { ScriptPreviewOverlay } from '../shared/scriptPreviewOverlay.ts'
import { normalsLayers, type NormalsOverlay } from '../shared/normalsOverlay.ts'
import type { PortalOverlay } from '../shared/portalOverlay.ts'
import { editedLightOf } from './editedLight.ts'
import { updateScriptPreviewOf } from './levelAttach.ts'
import type { EntityOutline, OutlineStates, PlayerOutline } from './entityOutline.ts'
import type { FrameLoop } from './frameLoop.ts'
import { applyRoomHighlight, repaintRooms, scheduleNormals, updateVisibility, type OverlayHost } from './overlays.ts'
import type { PlayerModel } from './playerModel.ts'
import type { SelectionDrag } from './useSelectionDrag.ts'

/**
 * What the watches of the walkable view read from the widget.
 *
 * @remarks
 * The bindings of the scene are `let`s of the widget, and a module can not read them: they come in as getters, so a
 * watch always reads the binding of the moment (a level that comes and goes keeps the two in step).
 */
export type ViewWatchesHost = {
  readonly dragSelection: () => SelectionDrag
  readonly entityOutline: () => EntityOutline | undefined
  readonly lightMarkers: () => Group | undefined
  readonly lightRadiusSpheres: () => LightRadiusSpheres | undefined
  readonly lightSelection: () => LightSelectionOverlay | undefined
  readonly scriptPreviewMark: () => ScriptPreviewOverlay | undefined
  readonly scriptPreviewLights: () => LightSelectionOverlay | undefined
  readonly lightTextures: () => LightMarkerTextures | undefined
  readonly loadedMap: () => ArxMap | undefined
  readonly loop: () => FrameLoop
  readonly normals: () => NormalsOverlay | undefined
  readonly overlays: OverlayHost
  readonly portalLines: () => PortalOverlay | undefined
  /**
   * Reads the models of the entities again, with the places of the list of the moment.
   */
  readonly reloadEntityModels: () => void
  /**
   * Reads the models of the entities the script dialog changed again.
   *
   * @param change The entity and the panels that changed in a way other than whitespace.
   */
  readonly refreshEntityModels: (change: ScriptDialogContentChange) => void
  readonly entityModels: () => Group | undefined
  readonly fogModels: () => Group | undefined
  readonly playerModel: () => PlayerModel | undefined
  readonly wireframe: () => LevelWireframe | undefined
}

/**
 * The player as the outline of the models reads it.
 *
 * @param host What the watches read from the widget.
 *
 * @returns The group of the player and its two states, or `undefined` before the model arrives.
 */
function playerOutlineOf(host: ViewWatchesHost): PlayerOutline | undefined {
  const model = host.playerModel()

  if (model === undefined) {
    return undefined
  }

  const groupHover = hoveredViewGroupMembers.value

  return {
    group: model.group,
    hover: groupHover === undefined && hoveredPlayerOf(),
    selected: selectionStore.spawn.value,
  }
}

/**
 * The states the outline of the entity models draws: the selected entities, the group under the crosshair, and the
 * player.
 *
 * @param host What the watches read from the widget.
 * @param models The group of the entity models of the level.
 * @param force Rebuild the mask even when the states are the same ones.
 *
 * @returns What the mask of the outline draws.
 */
function entityOutlineStatesOf(host: ViewWatchesHost, models: Group | undefined, force = false): OutlineStates {
  const groupHover = hoveredViewGroupMembers.value
  let hover: number | undefined
  let hoverGroup: readonly number[] | undefined

  if (groupHover === undefined) {
    hover = hoveredEntityOf(entityHoverStore)
  } else {
    hoverGroup = groupHover.entities
  }

  return {
    force,
    hover,
    hoverGroup,
    models,
    player: playerOutlineOf(host),
    selected: [...selectionStore.entities.value],
    selectedGroup: [...selectedGroupEntities.value],
  }
}

/**
 * Binds the switches and the revisions of the view to the scene.
 *
 * @param host What the watches read from the widget.
 *
 * @returns The stops of the watches, for the unmount of the widget.
 */
export function bindViewWatches(host: ViewWatchesHost): Array<() => void> {
  const stopWireframe = watch([isWireframeVisible, isExportGridVisible, levelRevision], () => {
    const map = host.loadedMap()
    const wireframe = host.wireframe()

    if (map !== undefined && wireframe !== undefined) {
      wireframe.setGeometry(map.wireframeGeometryFor(isExportGridVisible.value))
      wireframe.setVisible(isWireframeVisible.value)
    }

    host.loop().requestRender()
  })

  // the normals are a switch of this view: the lines stay in the scene, and the switch takes them off the frame (the
  // first time it asks for them the lines are built, so a level that never showed them never pays for them)

  const stopNormals = watch(isNormalsVisible, (visible) => {
    host.normals()?.setVisible(visible)
    host.loop().requestRender()
  })

  // the two layers of the normals are switches too: the one they ask for and the one they leave are two flags on the
  // scene

  const stopNormalsLayers = watch(normalsLayers, (layers) => {
    host.normals()?.setLayers(layers)
    host.loop().requestRender()
  })

  // the flat normals switch changes what the corner normal lines draw: the two layers of one face share the face normal
  // when it is on, and the corner normals of the game when it is off

  const stopFlatNormals = watch(flatNormals, (flat) => {
    host.normals()?.setFlat(flat)
    host.loop().requestRender()
  })

  // an edit changes the polygons, but not the objects this view holds: the level refills its geometry in
  // place, so the mesh and the wireframe of the scene already draw the new faces. What an edit does need is a
  // frame: the view draws on demand, so without this the canvas would keep the picture of the level before
  // the edit (a walk away and back would refresh it, which is exactly what a still picture can not do)

  const stopEdit = watch(levelRevision, () => {
    repaintRooms(host.overlays)
    // the normals are built from the polygons: a moved or deleted face is a new line (and a group that hid a face takes
    // its normal with it). A drag runs this on every frame, so the build waits between two frames of the burst
    scheduleNormals(host.overlays)
    // a moved face is a new fill: the overlay is built from the polygons of the selection
    host.dragSelection().updateHighlight()
    host.loop().requestRender()
  })

  // a replay of the stored steps writes the rooms without a level revision (only the room revision moves): the room map
  // has to be painted again for it, or a map that came back from the storage stays in the color of the empty rooms

  const stopRoomRevision = watch(roomRevision, () => {
    repaintRooms(host.overlays)
    host.loop().requestRender()
  })

  // the mesh is a switch too: off, the level keeps the wireframe and the overlays only

  const stopMesh = watch(isMeshVisible, () => {
    updateVisibility(host.overlays)
    host.loop().requestRender()
  })

  // the light markers are a switch too: the sparkles stay in the scene, and the switch takes them off the frame
  // the light markers follow both the switch and an edit of a light: the shape comes from the flags, and the color, the
  // size and the place from the fields (the light editor and the history steps of a light bump the revision)

  const stopLights = watch(
    [
      isLightsVisible,
      lightsRevision,
      selectionStore.lights,
      lightHoverStore.light,
      lightHoverStore.inspector,
      isStaticLightsVisible,
      isDynamicLightsVisible,
      lightingProfile,
      fallStartSphereVisible,
      fallEndSphereVisible,
      selectedGroupLights,
      hoveredViewGroupMembers,
      hiddenLightsRevision,
    ],
    ([visible]) => {
      const markers = host.lightMarkers()
      const textures = host.lightTextures()
      const map = host.loadedMap()

      if (markers !== undefined) {
        markers.visible = visible

        if (textures !== undefined && map !== undefined) {
          updateLightMarkers(markers, map.lights, textures, (light) => {
            return map.isHiddenLight(light)
          })
        }
      }

      const selection = host.lightSelection()

      if (selection !== undefined && map !== undefined) {
        const groupHover = hoveredViewGroupMembers.value
        let hoveredLight: number | undefined
        let hoveredGroup: ReadonlySet<number> | undefined

        if (groupHover === undefined) {
          hoveredLight = hoveredLightOf(lightHoverStore)
        } else {
          hoveredGroup = new Set(groupHover.lights)
        }

        selection.group.visible = visible
        selection.update(map.lights, selectionStore.lights.value, hoveredLight, {
          hoveredGroup,
          selectedGroup: selectedGroupLights.value,
        })
      }

      const spheres = host.lightRadiusSpheres()

      if (spheres !== undefined && map !== undefined) {
        spheres.update(editedLightOf(map.lights))
      }

      host.loop().requestRender()
    },
  )

  // the entities of the level are a switch like the lights: the models stay in the scene, and the switch takes them off
  // the frame. The pick and the selection mark them with the outline of the model (TODO 306)

  const stopEntities = watch(
    [
      isEntitiesVisible,
      selectionStore.entities,
      entityHoverStore.entity,
      entityHoverStore.inspector,
      selectionStore.spawn,
      isPlayerHovered,
      isPlayerViewHovered,
      isPlayerInspectorHovered,
      selectedGroupEntities,
      hoveredViewGroupMembers,
      hiddenEntitiesRevision,
      showHiddenEntities,
    ],
    ([visible]) => {
      const models = host.entityModels()
      const player = host.playerModel()
      const map = host.loadedMap()

      if (models !== undefined) {
        models.visible = visible

        if (map !== undefined) {
          updateEntityModelVisibility(models, map, showHiddenEntities.value)
        }
      }

      // the model of the spawn is a model of the level too: the switch takes it off with the entities (2026-11-30, the
      // owner)
      if (player !== undefined) {
        player.group.visible = visible
      }

      // the outline is built from the visible meshes: the switch has to rebuild it, not only move the models
      host.entityOutline()?.set(entityOutlineStatesOf(host, models, true))
      host.loop().requestRender()
    },
  )

  // an entity that moved takes its model with it: the models are built once, and the rows of the list read the place
  // from the DLF again (the entity editor, and the undo or the redo of its step). A step that changed the **list** itself
  // (a delete, or a paste) numbers the entities differently, so the models are read again instead of moved (TODO 372)
  const stopEntitiesRevision = watch(entitiesRevision, () => {
    const models = host.entityModels()
    const map = host.loadedMap()

    if (map !== undefined) {
      if (models === undefined) {
        // The models of the list are still loading, for example after a delete. An undo can bring back a list whose
        // group waits in the cache; without asking for the models again that cached group would only appear when the
        // old load finishes. The reload invalidates the old load and takes the cached group at once.
        host.reloadEntityModels()
      } else if (models.children.length === map.entities.length) {
        updateEntityModels(models, map.entities)
        // the outline stands on the model: a moved model leaves the outline of the moment behind without this
        host.entityOutline()?.set(entityOutlineStatesOf(host, models))
      } else {
        host.reloadEntityModels()

        return
      }
    }

    host.loop().requestRender()
  })

  // the scripts of an entity can change its model: the dialog writes the edits on its close, and only the entities the
  // non-whitespace change can touch are read again (TODO 477)
  const stopScriptDialog = watch(scriptDialogContentChange, (change) => {
    if (change === undefined) {
      return
    }

    host.refreshEntityModels(change)
  })

  // the portal outline is a switch of every view at once: the same ref is read by the fixed view

  const stopPortals = watch(isPortalsVisible, () => {
    updateVisibility(host.overlays)
    host.loop().requestRender()
  })

  // the zones of the DLF: a read of the level over the mesh, with its own switch (TODO 203)
  const stopZones = watch(isZonesVisible, () => {
    updateVisibility(host.overlays)
    host.loop().requestRender()
  })

  // the fogs of the DLF: a volume read, with its own switch (TODO 202)
  const stopFogs = watch(isFogsVisible, () => {
    updateVisibility(host.overlays)

    const models = host.fogModels()

    if (models !== undefined) {
      models.visible = isFogsVisible.value
    }

    host.loop().requestRender()
  })

  // the portals of a flat level come from its rooms: a room edit rebuilds them, and the outline follows without a new
  // level

  const stopPortalRevision = watch(portalRevision, () => {
    const map = host.loadedMap()

    if (map !== undefined) {
      host.portalLines()?.setPortals(map.fts.portals, arxVector3toVector3(map.scenePosition))
    }

    updateVisibility(host.overlays)
    host.loop().requestRender()
  })

  // The anchors are a debug layer of their own: the graph state follows the level and the mode, and this switch only
  // decides whether the finished graph is on the screen.

  const stopAnchors = watch(isAnchorsVisible, (visible) => {
    const lines = host.overlays.anchorLines()

    if (lines === undefined) {
      return
    }

    if (visible) {
      const map = host.loadedMap()
      const state = anchorGraphState.value

      if (map !== undefined && state?.map === map) {
        lines.setAnchors(state.anchors, arxVector3toVector3(map.scenePosition))
      }
    }

    lines.setVisible(visible)
    host.loop().requestRender()
  })

  const stopAnchorTicks = watch(isAnchorTicksVisible, (visible) => {
    host.overlays.anchorLines()?.setTicksVisible(visible)
    host.loop().requestRender()
  })

  const stopAnchorGraph = watch(anchorGraphState, () => {
    const lines = host.overlays.anchorLines()
    const map = host.loadedMap()

    if (lines === undefined || map === undefined || !isAnchorsVisible.value) {
      return
    }

    const state = anchorGraphState.value

    if (state?.map === map) {
      lines.setAnchors(state.anchors, arxVector3toVector3(map.scenePosition))
    } else {
      lines.setAnchors([], arxVector3toVector3(map.scenePosition))
    }

    lines.setVisible(true)
    host.loop().requestRender()
  })

  const stopRooms = watch(isRoomColorsVisible, () => {
    updateVisibility(host.overlays)
    // the fill gets its gray base with the map, so a switch of the map repaints the selection too
    host.dragSelection().updateHighlight()
    // the highlight of the map joins the switch: it is painted only while the map is on
    applyRoomHighlight(host.overlays)
    host.loop().requestRender()
  })

  // the room inspector picks a room: the map dims the others, so the picked room reads at a glance

  const stopRoom = watch(litRooms, () => {
    applyRoomHighlight(host.overlays)
  })

  // the room whose name is typed takes a color of its own on the map: a half step over the state it is in (TODO 378)
  const stopRoomRename = watch(renamingRoom, () => {
    applyRoomHighlight(host.overlays)
  })

  // the tint of the rooms over the textures follows the pointer of the inspector: the hover of the list is not the room
  // of the crosshair (TODO 380)
  const stopRoomHover = watch(hoveredRoom, () => {
    applyRoomHighlight(host.overlays)
  })

  // the textures of the level come and go: with them off the rooms of the tint take their faces whole (TODO 380)
  const stopTextures = watch(isTexturesVisible, () => {
    applyRoomHighlight(host.overlays)
    host.loop().requestRender()
  })

  // the selection is shared with the statistics widget: a change draws the fill of the polygons, and gives the lines of
  // the selected faces their color (the rebuild waits between two frames of a sweep, like an edit does)

  // the mark of the lines of the caret of the `.rooms` editor: the faces and the light of the line the author stands on
  // (TODO 426). The mark is built from the source polygons, so it follows the store and the switch of the editor, not a
  // revision of the level

  const stopScriptPreview = watch([scriptPreview, isScriptPreviewOn, isLightsVisible], () => {
    const map = host.loadedMap()

    if (map !== undefined) {
      updateScriptPreviewOf(
        { scriptPreviewMark: host.scriptPreviewMark(), scriptPreviewLights: host.scriptPreviewLights() },
        map,
      )
    }

    host.loop().requestRender()
  })

  const stopSelection = watch(selectionStore.faces, () => {
    host.dragSelection().updateHighlight()
    scheduleNormals(host.overlays)
    host.loop().requestRender()
  })

  // the groups color the fill (the red of a locked group) and the phantom of the crosshair: making or taking apart a
  // group changes the picture without touching the selection (2026-11-18, the owner)

  const stopGroups = watch(activeFaceGroups, () => {
    host.dragSelection().updateHighlight()
    // a hidden group takes its faces out of the mesh, and the normals follow the faces the mesh draws
    scheduleNormals(host.overlays)
    host.loop().requestRender()
  })

  // the group the list points at, and the one being renamed, join the fill of the view: the hover previews the group
  // in the faint red, the rename reads as the picked group (TODO 376, 377)
  const stopGroupPreview = watch([hoveredFaceGroup, renamingFaceGroup, hoveredViewGroup], () => {
    host.dragSelection().updateHighlight()
    host.loop().requestRender()
  })

  return [
    stopWireframe,
    stopNormals,
    stopNormalsLayers,
    stopFlatNormals,
    stopEdit,
    stopRoomRevision,
    stopMesh,
    stopLights,
    stopEntities,
    stopEntitiesRevision,
    stopScriptDialog,
    stopPortals,
    stopZones,
    stopFogs,
    stopPortalRevision,
    stopAnchors,
    stopAnchorTicks,
    stopAnchorGraph,
    stopRooms,
    stopRoom,
    stopRoomRename,
    stopRoomHover,
    stopTextures,
    stopScriptPreview,
    stopSelection,
    stopGroups,
    stopGroupPreview,
  ]
}
