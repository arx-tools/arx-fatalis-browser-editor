/**
 * The input of the walkable view: the pick of the crosshair, and the selection the pointer makes.
 *
 * @remarks
 * The pointer is **locked** in this view, so the mouse does not move a cursor over the level: a press sweeps the faces
 * under the crosshair while the camera turns, and the modifiers of the press decide what the sweep does (a new
 * selection, an add, a take away). The double click takes the area the view shows around the face: the welded area of
 * one texture while the level is textured, and the area (the room) of the face while the room map is on.
 *
 * The frame loop (`frameLoop.ts`) is what calls {@link SelectionDrag.pickUnderCrosshair} on the frames it draws and
 * {@link SelectionDrag.updateDrag} while a sweep runs; this module is the gesture and the model it writes, with the
 * view, the level and the overlay handed in as callbacks.
 */

import type { ArxPolygon, ArxVector3 } from 'arx-convert/types'
import { Raycaster, Vector2, type Group, type PerspectiveCamera, type Mesh } from 'three'
import type { ArxMap } from '../../../../generator/ArxMap.ts'
import { usedVerticesOf } from '../../../../generator/polygons.ts'
import { crosshairStore } from '../../../modules/crosshair/crosshairStore.ts'
import {
  faceGroupOfEntity,
  faceGroupOfFace,
  faceGroupOfLight,
  faceIndicesOfGroup,
  faceIndicesWithGroupsOf,
  selectionItemsWithGroupsOf,
} from '../../../modules/groups/groupQueries.ts'
import { groupPreviewPolygons, hoveredFaceGroup, hoveredViewGroup } from '../../../modules/groups/groupHighlight.ts'
import { inGroupOf, selectedGroupFaceOutlines, selectedGroupPolygons } from '../../../modules/groups/groupSelection.ts'
import { isEditableTarget } from '../../../modules/keyboard/functions.ts'
import { isKeyDown } from '../../../modules/keyboard/keyboard.ts'
import { fillAreaOf, type SelectionFill } from '../../../modules/selection/fillArea.ts'
import { entityHoverStore } from '../../../modules/selection/entityHoverStore.ts'
import { isPlayerHovered, isPlayerViewHovered } from '../../../modules/level/entities/playerSpawn.ts'
import { lightHoverStore } from '../../../modules/selection/lightHoverStore.ts'
import {
  heldModeOf,
  SPAWN_ITEM,
  selectionModeOf,
  selectionStore,
  type SelectionMode,
} from '../../../modules/selection/selectionStore.ts'
import { openEntityScriptsOf, openPlayerScripts } from '../../../modules/entities/entityScriptDialog.ts'
import { entityModelHitAt } from '../../../modules/level/entities/entityModels.ts'
import {
  isEntitiesVisible,
  isExportGridVisible,
  isLevelPickable,
  isLightsVisible,
  isRoomColorsVisible,
} from '../shared/levelDisplay.ts'
import type { ViewScene } from '../shared/viewScene.ts'
import { lightMarkerHitAt } from '../shared/lightMarkers.ts'
import { worldPositionToGame } from '../camera/cameraPose.ts'
import type { CameraControls } from './cameraControls.ts'
import { nearestPickOf, type ObjectPick } from './objectPick.ts'
import {
  faceToSweep,
  pickPolygon,
  pickPolygons,
  pickSurface,
  type PolygonSelectionOverlay,
  type SurfaceHit,
  type SweepResult,
} from './polygonSelection.ts'

/**
 * How many faces a drag reads from the ray: enough to find the one that touches the selection under a face that does
 * not.
 */
const CONNECT_CANDIDATES = 24

/**
 * The present polygons of a group of the level.
 *
 * @param level The level the group belongs to.
 * @param groupId The group whose faces the crosshair shows.
 *
 * @returns The faces of the group, in the order of the level.
 */
function facePolygonsOfGroup(level: ArxMap, groupId: number): ArxPolygon[] {
  const polygons: ArxPolygon[] = []

  for (const index of faceIndicesOfGroup(groupId)) {
    const polygon = level.polygons[index]

    if (polygon !== undefined) {
      polygons.push(polygon)
    }
  }

  return polygons
}

/**
 * Reads the baked faces that the model face of a clicked tile covers.
 *
 * @remarks
 * The model view shows the large faces of the source; a click on a tile of one takes the whole face, the same way the
 * phantom cursor outlines it. Once the face is split (or the export grid is on), the tile is its own face and the
 * click stays on it. A point on a boundary of two model faces goes to the face of the first tile.
 *
 * @param level The level of the view.
 * @param index The baked face the pick met.
 *
 * @returns The face indices of the model face, or `undefined` when the click stays on the baked face.
 */
function modelFaceIndicesOf(level: ArxMap, index: number): readonly number[] | undefined {
  if (isExportGridVisible.value) {
    return undefined
  }

  const tile = level.polygons[index]

  if (tile === undefined) {
    return undefined
  }

  const model = level.modelFaceOf(tile)

  if (model === undefined || model === tile) {
    return undefined
  }

  const indices: number[] = []

  for (const member of level.bakedPolygonsOfModelFaceOf(model)) {
    const memberIndex = level.polygons.indexOf(member)

    if (memberIndex !== -1) {
      indices.push(memberIndex)
    }
  }

  if (indices.length === 0) {
    return undefined
  }

  return indices
}

/**
 * Clears the hover stores of the crosshair targets.
 *
 * @remarks
 * The light and the entity hover are written by {@link hoverTargetOf} after the pick: clearing them here and writing
 * the same target back on the next line would wake the inspectors on every frame the crosshair rests on a marker.
 */
function clearCrosshairTargetsOf(): void {
  isPlayerHovered.value = false
  hoveredViewGroup.value = undefined
}

/**
 * Applies the pick of the crosshair to the target stores.
 *
 * @param pick The nearest object of the view, when there is one.
 *
 * @returns The group of the picked object, or `undefined` when it has no group.
 */
function hoverTargetOf(pick: ObjectPick | undefined): number | undefined {
  isPlayerViewHovered.value = pick?.kind === 'player'

  if (pick?.kind === 'light') {
    lightHoverStore.set(pick.index)
    entityHoverStore.set(undefined)

    return faceGroupOfLight(pick.index)?.id
  }

  lightHoverStore.set(undefined)

  if (pick?.kind === 'entity') {
    entityHoverStore.set(pick.index)

    return faceGroupOfEntity(pick.index)?.id
  }

  entityHoverStore.set(undefined)

  if (pick?.kind === 'player') {
    isPlayerHovered.value = true
  }

  return undefined
}

/**
 * Puts the face under the crosshair into the store and the overlay.
 *
 * @param level The level on the screen.
 * @param hit The face under the crosshair and the point the ray met, or `undefined` when the ray met none.
 * @param mode The selection mode of the gesture.
 * @param paint The overlay that draws the fill of the view.
 */
function faceCursorOf(
  level: ArxMap,
  hit: SurfaceHit | undefined,
  mode: SelectionMode,
  paint: PolygonSelectionOverlay,
): void {
  const index = hit?.polygon

  if (index !== undefined) {
    const group = faceGroupOfFace(index)

    if (group !== undefined) {
      hoveredViewGroup.value = group.id
      paint.setCursor(facePolygonsOfGroup(level, group.id), mode)

      return
    }
  }

  let polygon: ArxPolygon | undefined

  if (index !== undefined) {
    polygon = level.polygons[index]
  }

  if (hit === undefined) {
    crosshairStore.set(undefined)
  } else {
    const point = worldPositionToGame(hit.point, level.scenePosition)

    crosshairStore.set(hit.polygon, point)

    // the model preview shows the large faces of the source: the phantom outlines the face the author sees, not the
    // baked tile under the point. The grid view keeps the tile of the level.
    if (polygon !== undefined && !isExportGridVisible.value) {
      polygon = level.modelPolygonOf(polygon, point) ?? polygon
    }
  }

  let cursor: ArxPolygon[] = []

  if (polygon !== undefined) {
    cursor = [polygon]
  }

  paint.setCursor(cursor, mode)
}

/**
 * What the selection gesture reads from the view.
 */
export type SelectionDragContext = {
  /**
   * The scene of the view, when it is built: the pick ray comes from its camera.
   *
   * @returns The scene, or `undefined` before the widget made it.
   */
  readonly view: () => ViewScene<PerspectiveCamera> | undefined
  /**
   * The level on the screen.
   *
   * @returns The map, or `undefined` while there is no level.
   */
  readonly map: () => ArxMap | undefined
  /**
   * The meshes of the level in the scene, in the order the pick walks them.
   *
   * @returns The meshes, without a copy.
   */
  readonly meshes: () => readonly Mesh[]
  /**
   * The meshes of the model of the player in the scene: the spawn is a target of the view.
   *
   * @returns The meshes that are on the screen, without a copy.
   */
  readonly playerMeshes: () => readonly Mesh[]
  /**
   * The overlay that draws the crosshair outline and the fill of the selection.
   *
   * @returns The overlay, or `undefined` while there is no level.
   */
  readonly overlay: () => PolygonSelectionOverlay | undefined
  /**
   * The models of the entities of the level: the pick reads the model under the crosshair.
   *
   * @returns The group of the models, or `undefined` while there is no level, or the data directory has no model.
   */
  readonly entityModels: () => Group | undefined
  /**
   * The markers of the lights of the level.
   *
   * @returns The group of the markers, or `undefined` while there is no level.
   */
  readonly lightMarkers: () => Group | undefined
  /**
   * The camera controls of the view: the gesture only runs under the pointer lock.
   *
   * @returns The controls, or `undefined` before the level arrived.
   */
  readonly controls: () => CameraControls | undefined
  /**
   * The color of the room of a face, on the room map.
   *
   * @param polygon The face to read.
   *
   * @returns The color the room map paints the room of the face with, or `undefined` for a face without a room.
   */
  readonly roomColorOf: (polygon: ArxPolygon) => string | undefined
}

/**
 * The handlers the widget binds.
 */
export type SelectionDrag = {
  /**
   * Starts a gesture of the locked view: the faces under the crosshair from here on are selected.
   *
   * @param event The mouse event of the press.
   */
  readonly onMouseDown: (event: MouseEvent) => void
  /**
   * Ends the gesture: the next press starts a new one.
   *
   * @param event The mouse event of the release.
   */
  readonly onMouseUp: (event: MouseEvent) => void
  /**
   * Takes the whole welded area of the texture under the crosshair: the double click of the walkable view.
   *
   * @param event The mouse event of the double click.
   */
  readonly onDoubleClick: (event: MouseEvent) => void
  /**
   * Reads the face under the crosshair and tells the outline and the inspector about it.
   *
   * @remarks
   * The loop decides when this runs: at most every {@link PICK_INTERVAL_MS} while the pointer is locked.
   */
  readonly pickUnderCrosshair: () => void
  /**
   * Sweeps the faces under the crosshair into the selection while the button is held.
   */
  readonly updateDrag: () => void
  /**
   * Shows the selection: the fill of the selected polygons.
   */
  readonly updateHighlight: () => void
}

/**
 * The middle of the canvas, in the space the pick reads a screen point in.
 */
const CROSSHAIR_POINT = new Vector2(0, 0)

/**
 * Reads how far the model of the player is under the crosshair, when it is in front of the level.
 *
 * @remarks
 * The model of the spawn stands in the scene like the markers: a ray through the middle of the screen hits it, and it
 * is the target of the click **when it is nearer than the level**. A model behind a wall is not: the wall is what the
 * author looks at. A view without a model (a level of a data directory without it) has nothing to pick. The distance is
 * what the pick of the view compares the model with the entities and the markers of the lights (TODO 373).
 *
 * @param camera The camera of the view.
 * @param level The meshes of the level.
 * @param player The meshes of the model of the player that are on the screen.
 *
 * @returns The distance of the model, or `undefined` when it is not the nearest thing under the crosshair.
 */
export function playerPickDistanceAt(
  camera: PerspectiveCamera,
  level: readonly Mesh[],
  player: readonly Mesh[],
): number | undefined {
  if (player.length === 0) {
    return undefined
  }

  camera.updateMatrixWorld()

  const raycaster = new Raycaster()
  raycaster.near = camera.near
  raycaster.far = camera.far
  raycaster.setFromCamera(CROSSHAIR_POINT, camera)

  const levelHit = raycaster.intersectObjects([...level], false)[0]
  const playerHit = raycaster.intersectObjects([...player], false)[0]

  if (playerHit === undefined) {
    return undefined
  }

  // the wall in front of the model is what the author looks at
  if (levelHit !== undefined && playerHit.distance >= levelHit.distance) {
    return undefined
  }

  return playerHit.distance
}

/**
 * Tells whether the model of the player is the nearest thing under the crosshair.
 *
 * @param camera The camera of the view.
 * @param level The meshes of the level, the thing that hides the model.
 * @param player The meshes of the model of the player.
 *
 * @returns True when the model is under the crosshair and in front of the level.
 */
export function playerIsNearest(camera: PerspectiveCamera, level: readonly Mesh[], player: readonly Mesh[]): boolean {
  return playerPickDistanceAt(camera, level, player) !== undefined
}

/**
 * Builds the selection gesture of the walkable view.
 *
 * @param context What the gesture reads from the view.
 *
 * @returns The handlers the widget binds.
 */
export function useSelectionDrag(context: SelectionDragContext): SelectionDrag {
  const { view, map, meshes, playerMeshes, overlay, entityModels, lightMarkers, controls } = context

  /**
   * What a running drag does with the faces it sweeps over.
   *
   * @remarks
   * A press starts it, a release ends it, and every frame in between looks at the face under the crosshair -- the
   * pointer is locked, so the drag is the camera turning, not a rectangle on the screen. The mode is fixed at the
   * press: the modifiers of that moment decide it, the way a click does.
   */
  let dragMode: SelectionMode | undefined

  /**
   * Whether the first face of the running gesture replaces the selection.
   *
   * @remarks
   * A `replace` gesture replaces the faces with its **first pick**, in one write of the store: a press that emptied the
   * selection first would leave the list of the inspector empty for a frame, and the widget would build it again (the
   * whole `ul` of the textures, 2026-11-26, the owner).
   */
  let replacePending = false

  /**
   * The vertices of the faces the drag has taken into the selection: the connection test of the next face.
   *
   * @remarks
   * A face only joins when one of its vertices is close to one of these. Without that rule a drag would paint every
   * face it sweeps over, however far from the start it lies (the archived editor's `isConnectedToSelection`).
   */
  let dragVertices: ArxVector3[] = []

  /**
   * Reads the mode of the click from the modifiers that are held down.
   *
   * @remarks
   * The keys are tracked by the keyboard module, not by the mouse events: under a pointer lock the browser does not
   * send a move for every key change, and the outline has to color itself as the modifier changes. The focus goes with
   * them: a field that types takes the keys of the view away (`heldModeOf`).
   *
   * @returns The mode the next click would have.
   */
  function selectionModeOfKeys(): SelectionMode {
    // the gesture is read without a page too (the tests of the module stand the view up without a document)
    const typing = typeof document !== 'undefined' && isEditableTarget(document.activeElement)

    return heldModeOf(typing, {
      ctrl: isKeyDown('ControlLeft') || isKeyDown('ControlRight'),
      meta: isKeyDown('MetaLeft') || isKeyDown('MetaRight'),
      shift: isKeyDown('ShiftLeft') || isKeyDown('ShiftRight'),
    })
  }

  /**
   * Reads the face a running drag should take.
   *
   * @returns What the walk over the faces of the ray found, or `undefined` when nothing decides the gesture.
   */
  function pickConnectedPolygon(): SweepResult | undefined {
    const scene = view()
    const level = map()

    if (scene === undefined || level === undefined || dragMode === undefined) {
      return undefined
    }

    const candidates = pickPolygons(scene.camera, meshes(), level.triangleToPolygon, CONNECT_CANDIDATES)

    return faceToSweep({
      candidates,
      polygons: level.polygons,
      selected: selectionStore.faces.value,
      vertices: dragVertices,
      mode: dragMode,
    })
  }

  /**
   * Selects the face under the crosshair for the running gesture.
   *
   * @remarks
   * A `replace` gesture already dropped the old selection at the press, so every mode is an add here. A face joins only
   * when it touches the ones this drag has selected so far, so a fast drag does not jump over the gaps of the mesh and a
   * face from the other side of the level does not come along. `Ctrl` takes faces away, and there the connection does
   * not matter.
   *
   * A face the selection already holds takes nothing: the walk stops on it, because it hides what is behind it. The
   * drag does not stop with it — its vertices go into `dragVertices`, so the next face on the other side joins the way
   * it would when a pencil crosses an earlier line on a squared paper.
   */
  function selectUnderCrosshair(): void {
    const level = map()

    // a level the view does not draw has nothing to pick: the mesh stays in the scene while it is hidden, and a ray
    // through it would take a face the author does not see (2026-12-01, the owner)
    if (level === undefined || dragMode === undefined || view() === undefined || !isLevelPickable()) {
      return
    }

    const sweep = pickConnectedPolygon()

    if (sweep === undefined) {
      // a press that found no face is a click on the void: it drops the selection, the way it did when the press cleared
      if (replacePending) {
        replacePending = false
        selectionStore.clear()
      }

      return
    }

    const polygon = level.polygons[sweep.index]

    if (polygon === undefined) {
      return
    }

    // a face of a group is locked: the pencil takes the whole group in, or takes it out, in one piece; the model view
    // takes the whole model face of the tile, the way the phantom of the crosshair outlines it
    const picked = modelFaceIndicesOf(level, sweep.index) ?? [sweep.index]
    const faces = faceIndicesWithGroupsOf(picked)
    const polygons = faces.flatMap((face) => {
      const member = level.polygons[face]

      if (member === undefined) {
        return []
      }

      return [member]
    })
    const vertices = polygons.flatMap((member) => {
      return usedVerticesOf(member)
    })

    if (replacePending) {
      replacePending = false
      selectionStore.selectMany(
        selectionItemsWithGroupsOf(
          faces.map((index) => {
            return { index, kind: 'face' as const }
          }),
        ),
        'replace',
      )
      dragVertices = [...dragVertices, ...vertices]

      return
    }

    if (dragMode === 'remove') {
      selectionStore.selectMany(
        selectionItemsWithGroupsOf(
          faces.map((index) => {
            return { index, kind: 'face' as const }
          }),
        ),
        'remove',
      )

      return
    }

    // the pencil ran into faces the gesture already holds: nothing changes, but the drawing goes on from here
    const holds = faces.every((face) => {
      return selectionStore.faces.value.has(face)
    })

    if (holds || sweep.kind === 'cross') {
      dragVertices = [...dragVertices, ...vertices]

      return
    }

    selectionStore.selectMany(
      selectionItemsWithGroupsOf(
        faces.map((index) => {
          return { index, kind: 'face' as const }
        }),
      ),
      'add',
    )
    dragVertices = [...dragVertices, ...vertices]
  }

  /**
   * The selected polygons of the loaded map.
   *
   * @returns The polygons, in the order of the set.
   */
  function selectedPolygons(): ArxPolygon[] {
    const polygons: ArxPolygon[] = []
    const level = map()

    if (level === undefined) {
      return polygons
    }

    for (const index of selectionStore.faces.value) {
      const polygon = level.polygons[index]

      if (polygon !== undefined) {
        polygons.push(polygon)
      }
    }

    return polygons
  }

  /**
   * Reads the light whose marker the crosshair of the view points at.
   *
   * @remarks
   * The markers are a target only while the Lights switch shows them: with the switch off the author looks at the
   * level, and a light in the way must not take the crosshair from the face under it.
   *
   * @returns The light and the distance of its marker, or `undefined` when no marker is under the crosshair.
   */
  function lightUnderCrosshair(): { readonly distance: number; readonly index: number } | undefined {
    const scene = view()
    const markers = lightMarkers()

    if (scene === undefined || markers === undefined || !isLightsVisible.value) {
      return undefined
    }

    return lightMarkerHitAt(scene.camera, markers)
  }

  /**
   * Reads the entity whose model the crosshair points at.
   *
   * @returns The entity and the distance of its model, or `undefined` when no model is under the crosshair.
   */
  function entityUnderCrosshair(): { readonly distance: number; readonly index: number } | undefined {
    const scene = view()
    const models = entityModels()

    if (scene === undefined || models === undefined || !isEntitiesVisible.value) {
      return undefined
    }

    // the model behind the level is not the target of the crosshair: the wall is what the author looks at
    return entityModelHitAt(scene.camera, models, meshes())
  }

  /**
   * Tells how far the model of the player is under the crosshair, in front of the level.
   *
   * @returns The distance of the model, or `undefined` when it is not under the crosshair.
   */
  function playerUnderCrosshair(): number | undefined {
    const scene = view()

    if (scene === undefined) {
      return undefined
    }

    return playerPickDistanceAt(scene.camera, meshes(), playerMeshes())
  }

  /**
   * Picks the thing under the crosshair of the view: the nearest of the lights, the entities and the player.
   *
   * @remarks
   * The three targets are measured on the same ray, and the nearest one wins (TODO 373, the owner: a light ate the entity
   * it stood on). A marker and a model within {@link PICK_TIE_DISTANCE} of each other are a tie, and the model wins it,
   * the way a thing the author sees beats the marker drawn over it.
   *
   * @returns The target that the press takes, or `undefined` when none is under the crosshair.
   */
  function objectPickUnderCrosshair(): ObjectPick | undefined {
    const scene = view()

    if (scene === undefined) {
      return undefined
    }

    const picks: ObjectPick[] = []
    const light = lightUnderCrosshair()

    if (light !== undefined) {
      picks.push({ distance: light.distance, index: light.index, kind: 'light' })
    }

    const entity = entityUnderCrosshair()

    if (entity !== undefined) {
      picks.push({ distance: entity.distance, index: entity.index, kind: 'entity' })
    }

    const playerDistance = playerUnderCrosshair()

    if (playerDistance !== undefined) {
      picks.push({ distance: playerDistance, kind: 'player' })
    }

    return nearestPickOf(picks)
  }

  return {
    onMouseDown: (event): void => {
      if (controls()?.isLocked !== true) {
        return
      }

      // only the left button selects: the right one is left alone, and the middle one is not a pick either
      if (event.button !== 0) {
        return
      }

      if (view() === undefined || map() === undefined) {
        return
      }

      // the nearest of the three targets of the view wins: a light, an entity or the player (TODO 373)
      const pick = objectPickUnderCrosshair()

      if (pick?.kind === 'light') {
        selectionStore.selectMany(
          selectionItemsWithGroupsOf([{ index: pick.index, kind: 'light' }]),
          selectionModeOf(event),
        )

        return
      }

      if (pick?.kind === 'entity') {
        selectionStore.selectMany(
          selectionItemsWithGroupsOf([{ index: pick.index, kind: 'entity' }]),
          selectionModeOf(event),
        )

        return
      }

      // the model of the player: the spawn is a target like the markers, and the modifiers add it to the selection or
      // take it out of it (2026-12-16, the owner)
      if (pick?.kind === 'player') {
        selectionStore.selectMany(selectionItemsWithGroupsOf([SPAWN_ITEM]), selectionModeOf(event))

        return
      }

      dragMode = selectionModeOf(event)
      dragVertices = []

      if (dragMode === 'replace') {
        replacePending = true
      }

      selectUnderCrosshair()
    },
    onMouseUp: (event): void => {
      if (event.button !== 0) {
        return
      }

      dragMode = undefined
      dragVertices = []
      replacePending = false
    },
    onDoubleClick: (event): void => {
      const scene = view()
      const level = map()
      const paint = overlay()

      if (scene === undefined || level === undefined || paint === undefined || controls()?.isLocked !== true) {
        return
      }

      // the nearest target under the crosshair, the way the press takes it: a light takes the double click (the light
      // is not a face, and the fill area of the face behind it is not what the author aimed at, 2026-11-18), the model
      // of an entity opens its scripts, and the model of the player the script of the player (2026-12-06, the owner)
      const pick = objectPickUnderCrosshair()

      if (pick?.kind === 'entity') {
        openEntityScriptsOf(pick.index)

        return
      }

      if (pick?.kind === 'player') {
        openPlayerScripts()

        return
      }

      if (pick !== undefined) {
        return
      }

      // the area of a face is a read of the level it draws: a hidden level has nothing to take (2026-12-01, the owner)
      if (!isLevelPickable()) {
        return
      }

      const index = pickPolygon(scene.camera, meshes(), level.triangleToPolygon)

      if (index === undefined) {
        return
      }

      // what the view shows decides the area: the room map takes the area of the face, the textures take the welded
      // area of one texture (an area with no room is the piece of faces that still has to be assigned one)
      let fill: SelectionFill = 'textures'

      if (isRoomColorsVisible.value) {
        fill = 'rooms'
      }

      const area = fillAreaOf(fill, level.polygons, level.vertexToPolygons, index)
      const mode = selectionModeOf(event)

      // the fill brings the group of every face it reaches, of every kind
      selectionStore.selectMany(
        selectionItemsWithGroupsOf(
          faceIndicesWithGroupsOf(area).map((face) => {
            return { index: face, kind: 'face' as const }
          }),
        ),
        mode,
      )
    },
    pickUnderCrosshair: (): void => {
      const scene = view()
      const level = map()
      const paint = overlay()

      if (scene === undefined || level === undefined || paint === undefined) {
        isPlayerHovered.value = false
        isPlayerViewHovered.value = false
        hoveredViewGroup.value = undefined

        return
      }

      // the nearest of the three targets of the view is what the click would take: its store takes the hover, and the
      // face behind it is not the face the author means, so the phantom outline of the crosshair goes (TODO 373). The
      // hover stays when the pointer is let go, the way it did: a crosshair that points at a light or an entity is a read
      // of the view, locked or not (2026-11-24, the owner: the phantom outline came back on the entity after the lock was
      // left)
      const mode = dragMode ?? selectionModeOfKeys()

      clearCrosshairTargetsOf()

      // the row of the group inspector under the pointer outlines the faces of the group, the way the crosshair does
      // for a group it is on. The list hover has a ref of its own, and the frame loop reads it on every frame, so the
      // outline stays while the pointer rests on the row (2026-12-17, the owner)
      const listGroup = hoveredFaceGroup.value

      if (listGroup !== undefined) {
        lightHoverStore.set(undefined)
        entityHoverStore.set(undefined)
        isPlayerViewHovered.value = false
        paint.setCursor(facePolygonsOfGroup(level, listGroup), mode)

        return
      }

      const pick = objectPickUnderCrosshair()
      const groupId = hoverTargetOf(pick)

      if (pick !== undefined) {
        // the green outline and the white ring of the face under the crosshair go while a target of the view is aimed at:
        // the mark of the pick is the target itself (2026-11-18, 2026-11-24, the owners). A member of a group names the
        // whole group: the faces of the group read green around it too (TODO 379)
        crosshairStore.set(undefined)

        if (groupId === undefined) {
          paint.setCursor([], mode)
        } else {
          hoveredViewGroup.value = groupId
          paint.setCursor(facePolygonsOfGroup(level, groupId), mode)
        }

        return
      }

      // a level the view does not draw is not a target: the face under the crosshair goes with the mesh (2026-12-01,
      // the owner)
      if (!isLevelPickable()) {
        crosshairStore.set(undefined)
        paint.setCursor([], mode)

        return
      }

      const hit = pickSurface(scene.camera, meshes(), level.triangleToPolygon)

      faceCursorOf(level, hit, mode, paint)
    },
    updateDrag: (): void => {
      if (dragMode === undefined) {
        return
      }

      // the pointer is locked, so the mouse does not move the crosshair: the camera turns under it, and the face
      // under the middle of the canvas changes with the frames. This is the drag of the archived editor.
      selectUnderCrosshair()
    },
    updateHighlight: (): void => {
      const paint = overlay()

      if (paint === undefined) {
        return
      }

      // the base and the hint of the room color belong to the room map: it paints every face with the color of its
      // room, so the fill needs a gray base to keep that color out of the yellow, and a face keeps a hint of its room
      // under the mark (three selected rooms read as one patch of yellow without it). On the level the yellow is a tint
      // over the art, and the room color has no meaning there.
      let tintOf: ((polygon: ArxPolygon) => string | undefined) | undefined

      if (isRoomColorsVisible.value) {
        tintOf = context.roomColorOf
      }

      paint.setBackdrop(isRoomColorsVisible.value)

      // the faces of a group are the red ones, the free faces keep the yellow, and the group the list points at or
      // renames joins the fill with its own red (TODO 376, 377)
      const previews = groupPreviewPolygons.value
      const polygons = selectedPolygons()

      for (const polygon of previews.keys()) {
        if (!polygons.includes(polygon)) {
          polygons.push(polygon)
        }
      }

      paint.setHighlight(polygons, tintOf, inGroupOf(selectedGroupPolygons.value), (polygon) => {
        return previews.get(polygon)
      })
      paint.setGroupOutline([...selectedGroupFaceOutlines.value])
    },
  }
}
