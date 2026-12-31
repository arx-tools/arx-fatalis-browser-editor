import type { ArxFog, ArxInteractiveObject, ArxLight, ArxPolygon, ArxVector3 } from 'arx-convert/types'
import type { Mesh, Scene, Vector3 } from 'three'
import type { ArxMap } from '../../../../generator/ArxMap.ts'
import { arxVector3toVector3 } from '../../../../generator/meshes.ts'
import {
  attachWireframe,
  gameBoundsOf,
  previewMaterial,
  viewMeshesOf,
  type LevelWireframe,
} from '../shared/levelScene.ts'
import { attachPortalLines, type PortalOverlay } from '../shared/portalOverlay.ts'
import { attachAnchorOverlay, type AnchorOverlay } from '../shared/anchorOverlay.ts'
import { createRoomOverlay, positionSnapshotOf, roomsNeedRepaint, type RoomOverlay } from '../shared/roomOverlay.ts'
import { createRoomTint, type RoomTint } from '../shared/roomTint.ts'
import { createZoneOverlay, type ZoneOverlay } from '../shared/zoneOverlay.ts'
import { createPolygonSelectionOverlay, type PolygonSelectionOverlay } from '../View3DWidget/polygonSelection.ts'
import { createScriptPreviewOverlay, type ScriptPreviewOverlay } from '../shared/scriptPreviewOverlay.ts'
import { isScriptPreviewOn, scriptPreview } from '../../../modules/roomsDsl/scriptPreview.ts'
import type { CameraBounds } from '../shared/cameraBounds.ts'
import type { AnchorGraphState } from '../../../modules/anchors/anchorGraphStore.ts'

/**
 * The dot of a light on the plan of a fixed view.
 */
export type LightMark = {
  /**
   * The place of the light, in the space of the meshes.
   */
  readonly position: Vector3
  /**
   * The light the dot stands for.
   */
  readonly light: ArxLight
}

/**
 * The dot of an entity on the plan of a fixed view.
 */
export type EntityMark = {
  /**
   * The place of the entity, in the space of the meshes.
   */
  readonly position: Vector3
  /**
   * The entity the dot stands for.
   */
  readonly entity: ArxInteractiveObject
}

/**
 * The circle of a fog on the plan of a fixed view.
 */
export type FogMark = {
  /**
   * The place of the fog, in the space of the meshes.
   */
  readonly position: Vector3
  /**
   * The fog the circle stands for.
   */
  readonly fog: ArxFog
}

/**
 * What the level of a fixed view reads from the widget.
 */
export type FixedViewLevelOptions = {
  /**
   * The scene the wrappers and the overlays of the level go into.
   */
  readonly scene: Scene
  /**
   * Whether the surfaces of the level are on.
   *
   * @returns True while the mesh switch of the editor is on.
   */
  readonly isMeshVisible: () => boolean
  /**
   * Whether the room map is on.
   *
   * @returns True while the room colors are shown.
   */
  readonly isRoomColorsVisible: () => boolean
  /**
   * Whether the portal outline is on.
   *
   * @returns True while the portals are shown.
   */
  readonly isPortalsVisible: () => boolean
  /**
   * Whether the wireframe is on.
   *
   * @returns True while the wireframe switch of the editor is on.
   */
  readonly isWireframeVisible: () => boolean
  /**
   * Whether the wireframe shows the export tile grid.
   *
   * @returns True while the grid of the baked polygons is drawn instead of the model faces.
   */
  readonly isExportGridVisible: () => boolean
  /**
   * The rooms the room map keeps at full color: the hover of the room inspector and the room of the crosshair.
   *
   * @returns The rooms of the hover.
   */
  readonly hoverRooms: () => ReadonlySet<number>
  /**
   * The rooms the room map shows with the stronger color: the ones of the selection.
   *
   * @returns The rooms the author picked.
   */
  readonly activeRooms: () => ReadonlySet<number>
  /**
   * The rooms the tint of the level paints over its surfaces: the hover of the room inspector.
   *
   * @returns The rooms of the pointer.
   */
  readonly inspectorHoverRooms: () => ReadonlySet<number>
  /**
   * The room whose name is being typed, or `undefined` when the field is closed.
   *
   * @returns The room of the rename.
   */
  readonly renamingRoom: () => number | undefined
  /**
   * The revision of the rooms: a move into another room leaves the geometry as it was.
   *
   * @returns The number the room colors were written from.
   */
  readonly roomRevision: () => number
  /**
   * Whether the zones of the DLF are on.
   *
   * @returns True while the zones are shown.
   */
  readonly isZonesVisible: () => boolean
  /**
   * Whether the anchor graph is on.
   *
   * @returns True while the anchors are shown.
   */
  readonly isAnchorsVisible: () => boolean
  /**
   * Whether the vertical anchor ticks are on.
   *
   * @returns True while the ticks are shown.
   */
  readonly isAnchorTicksVisible: () => boolean
}

/**
 * The level a fixed view draws: the wrappers, the overlays and the box of the map.
 *
 * @remarks
 * The wrappers (a mesh, a wireframe, the portal outline, the room map and the fill of the selection) can only stand in
 * **one** scene, so every 3D widget builds its own set over the geometry and the materials of the store (see
 * `viewMeshesOf`). This is the set of a fixed view: the widget owns the scene and the camera, and the level here holds
 * what the map brought.
 *
 * The level is read again when a map arrives, and it is taken out of the scene when another map comes or the widget
 * goes away. The switches of the editor and the selection are not the level's: the widget reads them on every change
 * and writes them into the level with {@link FixedViewLevel.setMeshVisible} and
 * {@link FixedViewLevel.setSelection}.
 */
export type FixedViewLevel = {
  /**
   * The point the camera of the walkable view stands on, in the coordinates of the game.
   *
   * @returns The point, or `undefined` while there is no level.
   */
  readonly player: () => ArxVector3 | undefined
  /**
   * The box of the level, for the framing of the view.
   *
   * @returns The box, or `undefined` while there is no level.
   */
  readonly bounds: () => CameraBounds | undefined
  /**
   * The wrappers of the level, for a ray of the view.
   *
   * @returns The meshes of this view, in the order of the level; empty while there is no level.
   */
  readonly meshes: () => readonly Mesh[]
  /**
   * The scene position of the level, the origin of the conversion between the game's and the scene's space.
   *
   * @returns The position, or `undefined` while there is no level.
   */
  readonly scenePosition: () => ArxVector3 | undefined
  /**
   * The lights of the level, with the place of each in the space of the meshes.
   *
   * @returns The dots the view draws, in the order of the level.
   */
  readonly lightMarks: () => readonly LightMark[]
  /**
   * The entities of the DLF, with the place of each in the space of the meshes.
   *
   * @returns The dots the view draws, in the order of the level.
   */
  readonly entityMarks: () => readonly EntityMark[]
  /**
   * The fogs of the DLF, with the place of each in the space of the meshes.
   *
   * @returns The circles the view draws, in the order of the level.
   */
  readonly fogMarks: () => readonly FogMark[]
  /**
   * Reads the places of the lights and of the entities again after a move.
   *
   * @remarks
   * The marks are a copy of the places of the objects of the level, and the editor moves a light or an entity in place:
   * the view reads the places again, so its dots follow the object without a new level.
   */
  readonly refreshMarks: () => void
  /**
   * Reads a map into the scene.
   *
   * @param map The level the store loaded.
   */
  readonly show: (map: ArxMap) => void
  /**
   * Takes the level out of the scene again, and frees the wrappers of this view.
   */
  readonly hide: () => void
  /**
   * Shows or hides the surfaces, the room map and the portal outline, by the switches of the editor.
   *
   * @param visible Whether the level should be drawn at all.
   */
  readonly setMeshVisible: (visible: boolean) => void
  /**
   * Shows or hides the wireframe of the level.
   *
   * @param visible Whether the lines should be drawn.
   */
  readonly setWireframeVisible: (visible: boolean) => void
  /**
   * Shows the baked tile grid or the model faces of a `.rooms` source in the wireframe.
   *
   * @param exportGrid Whether the grid of the baked polygons is drawn.
   */
  readonly setWireframeGrid: (exportGrid: boolean) => void
  /**
   * Reads the portals of a level again.
   *
   * @remarks
   * The portals of a flat level come from its rooms: a room edit rebuilds them, and the outline follows without a new
   * level.
   *
   * @param map The level of the view.
   */
  readonly setPortals: (map: ArxMap) => void
  /**
   * Shows or hides the zones of the DLF.
   *
   * @param visible Whether the zones should be drawn.
   */
  readonly setZonesVisible: (visible: boolean) => void
  /**
   * Writes the anchor graph the view draws.
   *
   * @param state The graph state, or `undefined` to clear the graph.
   */
  readonly setAnchors: (state: AnchorGraphState | undefined) => void
  /**
   * Shows or hides the anchor graph.
   *
   * @param visible Whether the anchors should be drawn.
   */
  readonly setAnchorsVisible: (visible: boolean) => void
  /**
   * Shows or hides the vertical anchor ticks, leaving the links alone.
   *
   * @param visible Whether the ticks should be drawn.
   */
  readonly setAnchorTicksVisible: (visible: boolean) => void
  /**
   * Paints the rooms the inspector highlights on the room map.
   *
   * @param hover The rooms of the pointer and of the crosshair, which keep their color.
   * @param active The rooms of the selection, which take the stronger color.
   */
  readonly setRoomHighlight: (
    hover: ReadonlySet<number>,
    active: ReadonlySet<number>,
    rename: number | undefined,
  ) => void
  /**
   * Reads the selection into the fill of the view.
   *
   * @param polygons The selected polygons, in any order.
   * @param inGroup Whether a polygon is in one of the selected groups, which colors it differently.
   */
  readonly setSelection: (polygons: readonly ArxPolygon[], inGroup: (polygon: ArxPolygon) => boolean) => void
  /**
   * Reads the mark of the lines of the caret of the `.rooms` editor into the view.
   *
   * @remarks
   * The faces of the lines of the caret are the ones of the source, so the view builds the mark from the store of the
   * editor and not from its own polygons (TODO 426).
   */
  readonly setScriptPreview: () => void
  /**
   * Colors the room map again after an edit, when its buffers are stale.
   */
  readonly repaintRooms: () => void
  /**
   * Frees the level and takes it out of the scene.
   */
  readonly dispose: () => void
}

/**
 * Builds the level of a fixed view over a scene.
 *
 * @param options What the level reads from the widget.
 *
 * @returns The level, with nothing in the scene yet.
 */
export function createFixedViewLevel(options: FixedViewLevelOptions): FixedViewLevel {
  let map: ArxMap | undefined
  let meshes: Mesh[] = []
  let rooms: RoomOverlay | undefined
  let tint: RoomTint | undefined
  let wireframe: LevelWireframe | undefined
  let portalLines: PortalOverlay | undefined
  let anchorLines: AnchorOverlay | undefined
  let zones: ZoneOverlay | undefined
  let selection: PolygonSelectionOverlay | undefined
  let previewMark: ScriptPreviewOverlay | undefined
  let lightMarks: LightMark[] = []
  let entityMarks: EntityMark[] = []
  let fogMarks: FogMark[] = []
  let player: ArxVector3 | undefined
  let bounds: CameraBounds | undefined
  let scenePosition: ArxVector3 | undefined
  /**
   * The revision of the rooms the colors of the room map were written from.
   */
  let paintedRevision = options.roomRevision()

  /**
   * Shows or hides the surfaces, the room map and the portal outline.
   *
   * @param visible Whether the level should be drawn at all.
   */
  function setMeshVisible(visible: boolean): void {
    const showRooms = visible && options.isRoomColorsVisible()

    for (const mesh of meshes) {
      mesh.visible = visible && !showRooms
    }

    if (rooms !== undefined) {
      rooms.mesh.visible = showRooms
    }

    // the tint of the rooms paints the hover and the pick over the flat level while the map is off (TODO 380)
    tint?.setShown(visible && !showRooms)

    // the portal outline is drawn over the surfaces, so it goes with the mesh like the room map does
    portalLines?.setVisible(visible && options.isPortalsVisible())
    zones?.setVisible(options.isZonesVisible())
  }

  /**
   * Colors the room map again when its buffers are stale.
   */
  function repaintRooms(): void {
    if (map === undefined || rooms === undefined) {
      return
    }

    const revision = options.roomRevision()

    if (
      roomsNeedRepaint({
        level: positionSnapshotOf(map),
        painted: rooms.painted,
        paintedRevision,
        revision,
      })
    ) {
      paintedRevision = revision
      rooms.repaint(map)
      tint?.refill(map)
    }
  }

  /**
   * Reads the places of the lights and of the entities of the level into the marks.
   */
  function refreshMarks(): void {
    if (map === undefined) {
      return
    }

    lightMarks = map.lights.map((light) => {
      return { position: arxVector3toVector3(light.position), light }
    })

    entityMarks = map.dlf.interactiveObjects.map((entity) => {
      return { position: arxVector3toVector3(entity.position), entity }
    })
  }

  /**
   * Reads a map into the scene.
   *
   * @param next The level the store loaded.
   */
  function show(next: ArxMap): void {
    map = next

    // the small views keep the flat, neutral face of the level: their own material, so a later texture or
    // lighting round can not repaint them
    // the whole level is one mesh, so the flat material draws every polygon: the faces of a fully transparent texture
    // (the walls of the game, the holes of a color key) are cut by the alpha test of the walkable view, not here — the
    // map is a silhouette, and the few faces of a stairwell do not change it
    meshes = viewMeshesOf(next.solidMeshes, previewMaterial())

    for (const mesh of meshes) {
      options.scene.add(mesh)
    }

    // the room map shares the geometry of the level, so the small views show the same rooms
    rooms = createRoomOverlay(next)
    tint = createRoomTint(next)
    paintedRevision = options.roomRevision()

    tint.setRooms({
      active: options.activeRooms(),
      hover: options.inspectorHoverRooms(),
      rename: options.renamingRoom(),
    })

    for (const tintMesh of tint.meshes) {
      options.scene.add(tintMesh)
    }

    // the map paints the lit rooms only while it is on: the switch of the map applies the set when it comes on
    if (options.isRoomColorsVisible()) {
      rooms.setHighlight(options.hoverRooms())
      rooms.setActive(options.activeRooms())
      rooms.setRenaming(options.renamingRoom())
    }

    options.scene.add(rooms.mesh)
    setMeshVisible(options.isMeshVisible())

    // the small views draw the same wireframe as the walkable one, from the same geometry
    wireframe = attachWireframe(options.scene, next.wireframeGeometryFor(options.isExportGridVisible()))
    wireframe.setVisible(options.isWireframeVisible())

    // the portal outline, in the space of the same meshes
    portalLines = attachPortalLines(options.scene, next.fts.portals, arxVector3toVector3(next.scenePosition))
    portalLines.setVisible(options.isMeshVisible() && options.isPortalsVisible())
    anchorLines = attachAnchorOverlay(options.scene)
    anchorLines.setVisible(options.isAnchorsVisible())
    anchorLines.setTicksVisible(options.isAnchorTicksVisible())
    zones = createZoneOverlay(options.scene, next.dlf.zones)
    zones.setVisible(options.isZonesVisible())

    // the lights of the LLF and the entities of the DLF: the fixed views draw a dot for each, in the overlay above the
    // canvas (the lights are yellow, the entities red)
    refreshMarks()

    // the fogs of the DLF: the fixed views draw a circle for every fog, in the same overlay (2026-12-01, the owner)
    fogMarks = next.dlf.fogs.map((fog) => {
      return { position: arxVector3toVector3(fog.position), fog }
    })

    // the fill of the selection, in the space of the same meshes
    selection = createPolygonSelectionOverlay(options.scene, arxVector3toVector3(next.scenePosition))

    // the mark of the lines of the caret of the `.rooms` editor, in the space of the same meshes (TODO 426)
    previewMark = createScriptPreviewOverlay()

    for (const mesh of previewMark.meshes) {
      options.scene.add(mesh)
    }

    scenePosition = next.scenePosition
    player = next.player.position
    bounds = gameBoundsOf(next.meshes, next.scenePosition)
  }

  /**
   * Takes the level out of the scene again.
   *
   * @remarks
   * The geometry and the material belong to the store: this only removes the wrappers of this widget, so the level
   * stays usable for every other view.
   */
  function hide(): void {
    for (const mesh of meshes) {
      options.scene.remove(mesh)
    }

    meshes = []

    if (rooms !== undefined) {
      options.scene.remove(rooms.mesh)
      rooms.dispose()
      rooms = undefined
    }

    if (tint !== undefined) {
      for (const tintMesh of tint.meshes) {
        options.scene.remove(tintMesh)
      }

      tint.dispose()
      tint = undefined
    }

    wireframe?.dispose()
    wireframe = undefined
    portalLines?.dispose()
    portalLines = undefined
    anchorLines?.dispose()
    anchorLines = undefined
    zones?.dispose()
    zones = undefined
    selection?.dispose()
    selection = undefined

    if (previewMark !== undefined) {
      for (const mesh of previewMark.meshes) {
        options.scene.remove(mesh)
      }

      previewMark.dispose()
      previewMark = undefined
    }

    lightMarks = []
    entityMarks = []
    fogMarks = []
    map = undefined
    player = undefined
    bounds = undefined
    scenePosition = undefined
  }

  return {
    player: (): ArxVector3 | undefined => {
      return player
    },
    bounds: (): CameraBounds | undefined => {
      return bounds
    },
    meshes: (): readonly Mesh[] => {
      return meshes
    },
    scenePosition: (): ArxVector3 | undefined => {
      return scenePosition
    },
    lightMarks: (): readonly LightMark[] => {
      return lightMarks
    },
    entityMarks: (): readonly EntityMark[] => {
      return entityMarks
    },
    fogMarks: (): readonly FogMark[] => {
      return fogMarks
    },
    refreshMarks,
    show,
    hide,
    setMeshVisible,
    setWireframeVisible: (visible: boolean): void => {
      wireframe?.setVisible(visible)
    },
    setWireframeGrid: (exportGrid: boolean): void => {
      if (map === undefined || wireframe === undefined) {
        return
      }

      wireframe.setGeometry(map.wireframeGeometryFor(exportGrid))
    },
    setPortals: (next: ArxMap): void => {
      portalLines?.setPortals(next.fts.portals, arxVector3toVector3(next.scenePosition))
    },
    setZonesVisible: (visible: boolean): void => {
      zones?.setVisible(visible)
    },
    setAnchors: (state: AnchorGraphState | undefined): void => {
      if (anchorLines === undefined || map === undefined) {
        return
      }

      if (state?.map !== map) {
        anchorLines.setAnchors([], arxVector3toVector3(map.scenePosition))

        return
      }

      anchorLines.setAnchors(state.anchors, arxVector3toVector3(map.scenePosition))
    },
    setAnchorsVisible: (visible: boolean): void => {
      anchorLines?.setVisible(visible)
    },
    setAnchorTicksVisible: (visible: boolean): void => {
      anchorLines?.setTicksVisible(visible)
    },
    setRoomHighlight: (hover: ReadonlySet<number>, active: ReadonlySet<number>, rename: number | undefined): void => {
      // the tint follows the inspector hover, which is not the room of the crosshair, and it paints while the map is off
      // (TODO 380)
      tint?.setRooms({ active, hover: options.inspectorHoverRooms(), rename })

      if (!options.isRoomColorsVisible()) {
        return
      }

      rooms?.setHighlight(hover)
      rooms?.setActive(active)
      rooms?.setRenaming(rename)
    },
    setSelection: (polygons: readonly ArxPolygon[], inGroup: (polygon: ArxPolygon) => boolean): void => {
      selection?.setHighlight(polygons, undefined, inGroup)
    },
    setScriptPreview: (): void => {
      if (previewMark === undefined || scenePosition === undefined) {
        return
      }

      previewMark.setVisible(isScriptPreviewOn.value)
      previewMark.setPolygons(scriptPreview.value.polygons, arxVector3toVector3(scenePosition))
    },
    repaintRooms,
    dispose: (): void => {
      hide()
    },
  }
}
