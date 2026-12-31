import type { ArxInteractiveObject, ArxLight, ArxPolygon } from 'arx-convert/types'
import { shallowRef, watch, type ShallowRef } from 'vue'
import type { ArxMap } from '../../../../generator/ArxMap.ts'
import { history, metadataCommandOf, type HistoryCommand } from '../../history/history.ts'
import { historyOfMap, rememberMapHistory, type HistorySnapshot } from '../../history/mapHistory.ts'
import { dropStoredHistory, readStoredHistory } from '../../history/mapHistoryStorage.ts'
import { commandOf } from '../../history/commands.ts'
import { createCompositeRecord } from '../../history/records/composite.ts'
import { createDeleteSelectionRecord } from '../../history/records/deleteSelection.ts'
import { createDeleteEntitiesRecord } from '../../history/records/entities.ts'
import { createDeleteFacesRecord } from '../../history/records/faces.ts'
import { createDeleteLightsRecord } from '../../history/records/lights.ts'
import type {
  CsgFacesRecord,
  HistoryRecord,
  ImportMeshRecord,
  PasteFacesRecord,
  SetLightRecord,
} from '../../history/records/types.ts'
import { onKeyboardAction } from '../../keyboard/keyboard.ts'
import {
  beginRoomsSourceHistoryReset,
  endRoomsSourceHistoryReset,
  isRoomsSourceHistoryBusy,
  prepareRoomsSourceForHistory,
} from '../../roomsDsl/sourceHistory.ts'
import { entityHoverStore } from '../../selection/entityHoverStore.ts'
import { lightHoverStore } from '../../selection/lightHoverStore.ts'
import { selectionStore } from '../../selection/selectionStore.ts'
import { currentMapId } from '../source/maps.ts'
import { refreshLightPalette, refreshLightPaletteOfFaces, type LightPaletteChange } from './lightPalette.ts'
import { bumpLightingCacheVersion } from './lightingCache.ts'
import { touchLights } from './lightEditing.ts'
import { touchEntities } from './entityEditing.ts'
import { requestShadowBake } from './shadowBake.ts'
import { levelStore } from './levelStore.ts'
import { subdivideFacesRecordOfCommandOf } from './modelSplit.ts'

/**
 * How long a history action waits before another one can change the level, in milliseconds.
 */
const HISTORY_ACTION_INTERVAL_IN_MS = 500

/**
 * The time of the last history action that changed the level, in milliseconds since the epoch.
 */
let lastHistoryActionAt = Number.NEGATIVE_INFINITY

/**
 * The kind of a history action.
 */
type HistoryActionKind = 'undo' | 'redo' | 'reset'

/**
 * The action the throttle holds for the end of its interval.
 */
let pendingHistoryAction: HistoryActionKind | undefined

/**
 * The timer that runs the pending history action.
 */
let pendingHistoryActionTimer: ReturnType<typeof setTimeout> | undefined

/**
 * Takes the pending history action away.
 *
 * @remarks
 * A level switch or a source reset changes what the steps point at: the action the throttle still waits on belonged to
 * the level that is going.
 */
export function cancelPendingHistoryAction(): void {
  if (pendingHistoryActionTimer !== undefined) {
    clearTimeout(pendingHistoryActionTimer)
    pendingHistoryActionTimer = undefined
  }

  pendingHistoryAction = undefined
}

/**
 * How many times the level has been edited.
 *
 * @remarks
 * The map is a plain object and the edits change it in place, so the views that draw it have nothing reactive
 * to follow: this counter is that signal. An edit bumps it, and the views that hold something *derived* from
 * the polygons (the wireframe, the statistics) read it and build theirs again.
 */
export const levelRevision: ShallowRef<number> = shallowRef(0)

/**
 * How many times the **paint** of the level went stale.
 *
 * @remarks
 * The paint of the level (`levelTextures`) holds the materials of the containers and the **groups** of the geometry: a
 * step that paints faces needs a new material, and a step that takes faces out (or puts them back) needs the groups
 * again — a cut geometry carries no groups (`refillGeometry` drops them, they are the roots of the BVH otherwise), so a
 * delete without a paint would draw the whole level with one material.
 *
 * A step that only moves the uv of a face (`setUv`) changes neither: the triangles, their order and their materials are
 * the same, so the paint is not stale. That is the whole point of the counter: the paint of a big level is the expensive
 * half of an edit (it rebuilds the groups of 45 000 faces), and the drag of a uv corner writes the model on every frame.
 *
 * Every view follows the level itself ({@link levelRevision}); this counter is for the paint.
 */
export const textureRevision: ShallowRef<number> = shallowRef(0)

/**
 * Tells the views that the level changed under them.
 *
 * @remarks
 * The map is a plain object and the edits change it in place, so the views that draw something derived from it have
 * nothing reactive to follow: this is the signal, and a step and its undo both bump it. A module that changes the model
 * while a gesture runs (a uv dragged on the texture) bumps it on its own frames.
 */
export function bumpLevelRevision(): void {
  levelRevision.value = levelRevision.value + 1
}

/**
 * Tells the paint of the level that its groups are stale.
 *
 * @remarks
 * A change that takes faces out or puts them in drops the groups of the geometry (`refillGeometry`: a group is a root of
 * the BVH), so the paint has to build them again, or the solid mesh draws nothing. The steps do it themselves
 * (`withRevision`), and a change that is not a step of the history — an insert of a level, the models — calls this.
 */
export function bumpTextureRevision(): void {
  textureRevision.value = textureRevision.value + 1
}

/**
 * Bakes the light of the faces that moved, with the profile of the level.
 *
 * @param faces The indices of the faces that moved.
 */
function refreshLightPaletteOfFacesOf(faces: readonly number[]): void {
  const map = levelStore.map.value

  if (map !== undefined) {
    refreshLightPaletteOfFaces(map, faces)
  }
}

/**
 * Bakes the palette of the level again where a light edit changed the light of its corners.
 *
 * @remarks
 * The step carries the two states of every light it touched, and those are the spheres the partial bake needs: the
 * palette follows the light on the undo and the redo, which do not run the live write of the widget.
 *
 * @param record The record of the step.
 */
function refreshLightPaletteOf(record: SetLightRecord): void {
  const map = levelStore.map.value

  if (map === undefined) {
    return
  }

  const changed: LightPaletteChange[] = []

  for (const at of record.indices.keys()) {
    const before = record.before[at]
    const after = record.after[at]

    if (before !== undefined && after !== undefined) {
      changed.push({ before, after })
    }
  }

  refreshLightPalette(map, changed)
}

/**
 * Bakes the palette of the level again where the lights of a step reach, when the step has one state of them.
 *
 * @remarks
 * A light that comes or goes has one state of the same light for the bake: the sphere it covers is the one of its fields,
 * and the palette of those corners is written from the list of the lights the level has **after** the step. That is what
 * makes the undo of a delete put the light of the removed lamp back and a paste lighten the place it lands on.
 *
 * @param lights The lights the step put in or took out.
 */
function refreshLightPaletteOfLights(lights: readonly ArxLight[]): void {
  const map = levelStore.map.value

  if (map === undefined) {
    return
  }

  refreshLightPalette(
    map,
    lights.map((light) => {
      return { before: light, after: light }
    }),
  )
}

/**
 * Bakes the light of the faces a step put at the end of the level.
 *
 * @remarks
 * A pasted or an imported face owns corners the palette does not have a color for yet, so they are baked when they go
 * in: the step that takes them back out does not bake them again. A level that is not on the store has nothing to bake.
 *
 * @param polygons The polygons the step put at the end of the level.
 */
function refreshAppendedFaces(polygons: readonly ArxPolygon[]): void {
  const map = levelStore.map.value

  if (map === undefined) {
    return
  }

  const count = polygons.length

  refreshLightPaletteOfFaces(
    map,
    Array.from({ length: count }, (_, position) => {
      return map.polygons.length - count + position
    }),
  )
}

/**
 * The steps that leave the paint of the level alone.
 *
 * @remarks
 * A uv edit keeps the triangles, their order and their materials; an entity step does not touch the mesh at all; and the
 * delete of lights or of entities changes neither (TODO 372). The paint of a big level is the expensive half of a step (it
 * rebuilds the groups of 45 000 faces), so these do not ask for it.
 */
const PAINT_KEEPING_STEPS = new Set<HistoryRecord['kind']>([
  'setUv',
  'setEntityPosition',
  'deleteEntities',
  'deleteLights',
  'insertLights',
])

/**
 * Tells whether a step leaves the paint of the level alone.
 *
 * @param record The record of the step.
 *
 * @returns True when the step leaves the paint of the level as it is.
 */
function keepsThePaint(record: HistoryRecord): boolean {
  if (record.kind === 'composite') {
    return record.records.every((part) => {
      return keepsThePaint(part)
    })
  }

  return PAINT_KEEPING_STEPS.has(record.kind)
}

/**
 * Tells whether a step puts faces of its own at the end of the level.
 *
 * @param record The record of the step.
 *
 * @returns True when the step appends the faces it holds.
 */
function appendsFaces(record: HistoryRecord): record is CsgFacesRecord | ImportMeshRecord | PasteFacesRecord {
  return ['csgFaces', 'importMesh', 'pasteFaces'].includes(record.kind)
}

/**
 * The steps that change what the light of the level falls on.
 *
 * @remarks
 * The **shape** of the level is the one the shadows are cast by: a face added, moved, turned, scaled or taken out, and a
 * group that hides a few of them. A light, a texture, a uv, a room, an entity or the spawn changes no shadow.
 */
const OCCLUDER_STEPS = new Set<HistoryRecord['kind']>([
  'createFaceGroup',
  'csgFaces',
  'deleteFaceGroups',
  'deleteFaces',
  'deleteRooms',
  'importMesh',
  'pasteFaces',
  'rotateFaces',
  'scaleFaces',
  'translateFaces',
])

/**
 * Tells whether a step changes what the light of the level falls on.
 *
 * @param record The record of the step.
 *
 * @returns True when the bake of the palette has to run again for the shadows.
 */
function changesOccluders(record: HistoryRecord): boolean {
  if (record.kind === 'composite') {
    return record.records.some((part) => {
      return changesOccluders(part)
    })
  }

  return OCCLUDER_STEPS.has(record.kind)
}

/**
 * Covers the steps that keep the light of their faces.
 *
 * @remarks
 * These steps touch what the corners draw with, not the light they read: a group that hides a few faces, a room, a
 * texture, a uv, an import (whose faces are baked on the apply) or the spawn. A bake of the whole palette is about half a
 * second on a big level, so a step that asks for nothing does not pay it.
 */
const LIGHT_KEEPING_STEPS = new Set<HistoryRecord['kind']>([
  'createFaceGroup',
  'csgFaces',
  'deleteFaceGroups',
  'deleteFaces',
  'deleteRooms',
  'importMesh',
  'mergeTriangles',
  'renameFaceGroup',
  'setBlend',
  'setFlags',
  'setRoom',
  'setRoomName',
  'setSpawn',
  'setTexture',
  'setUv',
])

/**
 * Moves the stores of the lights and of the entities a paste put in.
 *
 * @remarks
 * The faces of a paste are baked by the step itself; a light of the paste lights the corners of its sphere, and an entity
 * of it takes a marker and a row of the list, the way the undo of a delete does (TODO 372).
 *
 * @param record The record of the paste.
 */
function bakePastedObjectsOf(record: PasteFacesRecord): void {
  const lights = record.lights ?? []

  if (lights.length > 0) {
    touchLights()
    refreshLightPaletteOfLights(lights)
  }

  if ((record.entities?.length ?? 0) > 0) {
    touchEntities()
  }
}

/**
 * Bakes the light a step of the level asks for, by the kind of the step.
 *
 * @remarks
 * A step changes the level in place, and the palette (the bake of the light of the corners) has to follow the part of
 * the level it touched: a light, the faces a step moved, the faces a paste or an import put in, the portals of a tunnel.
 * The steps that keep the colors of their faces (a group, a room, a texture, a uv, an entity, the spawn) ask for
 * nothing: a bake of the whole palette is about half a second on a big level.
 *
 * @param record The record of the step.
 */
function bakeLightsOf(record: HistoryRecord): void {
  if (record.kind === 'composite') {
    for (const part of record.records) {
      bakeLightsOf(part)
    }

    return
  }

  if (LIGHT_KEEPING_STEPS.has(record.kind)) {
    return
  }

  // the kinds the set above covers are not listed here: the switch says what each of the rest does
  // eslint-disable-next-line @typescript-eslint/switch-exhaustiveness-check -- the guard of the keeping steps covers the rest of the union
  switch (record.kind) {
    // a light edit moves the markers and their shapes with the fields of the light, and the palette of the level with
    // the light itself (the undo and the redo take the palette back the same way the live edit moved it)
    case 'setLight': {
      touchLights()
      refreshLightPaletteOf(record)
      break
    }

    // an entity that moves takes its marker and its row in the list with it (the undo puts them back the same way)
    case 'setEntityPosition':
    case 'setEntityTransform':
    case 'setEntityAndSpawnTransform': {
      touchEntities()
      break
    }

    // a light that comes back (the undo of a delete) lights the corners of its sphere again, and the palette of the
    // level follows it: the markers and the rows of the list as well
    case 'deleteLights': {
      touchLights()
      refreshLightPaletteOfLights(record.lights)
      break
    }

    // a light that comes in lights the corners of its sphere, and the markers and the rows of the list follow it
    case 'insertLights': {
      touchLights()
      refreshLightPaletteOfLights(record.lights)
      break
    }

    // an entity that comes back to the list (the undo of a delete) takes its marker and its row with it
    case 'deleteEntities': {
      touchEntities()
      break
    }

    // a face that moves takes the light of its new place: the corners it owns are baked again, so a pasted or a
    // dragged face does not keep the color of the place it came from
    case 'rotateFaces':
    case 'scaleFaces':
    case 'translateFaces': {
      refreshLightPaletteOfFacesOf(record.faces)
      break
    }

    // the lights and the entities of a paste move their own stores (the faces are baked by the step itself, on the
    // apply; TODO 372)
    case 'pasteFaces': {
      bakePastedObjectsOf(record)
      break
    }
  }
}

/**
 * Wraps a step, so the views follow what it does.
 *
 * @remarks
 * The map is a plain object, so the views that draw something *derived* from it (the wireframe, the statistics, the
 * inspector) have nothing reactive to follow: {@link levelRevision} is that signal, and it is bumped here, in the one
 * place a step and its undo both pass through. It is the only reason a step is wrapped: the command itself knows
 * nothing about the views.
 *
 * @param command The step to wrap.
 *
 * @returns The same step, with the revision bumped on both halves.
 */
function withRevision(command: HistoryCommand): HistoryCommand {
  /**
   * Tells the views, and the paint when the step touched a material.
   *
   * @param step The step that ran.
   * @param applied Whether the step ran forward: the colors of a paste are baked on the apply, not on the undo.
   */
  function bump(step: HistoryCommand, applied: boolean): void {
    bumpLevelRevision()
    bumpLightingCacheVersion()

    // the paint follows a step that changed something of what it draws: a moved corner of a face, a texture, a group
    if (!keepsThePaint(step.record)) {
      textureRevision.value = textureRevision.value + 1
    }

    // the faces a step puts at the end of the level (a paste, an import) get the light of the place they land on: the
    // bake happens on the apply, not on the undo
    if (applied && appendsFaces(step.record)) {
      refreshAppendedFaces(step.record.polygons)
    }

    bakeLightsOf(step.record)

    // a step that adds, moves or takes away what the light of the level falls on changes where the shadows are: the
    // bake of the palette runs again (only the Realistic profile casts them, the bake decides)
    if (changesOccluders(step.record)) {
      requestShadowBake()
    }
  }

  return {
    label: command.label,
    record: command.record,
    apply: (): void => {
      command.apply()
      bump(command, true)
    },
    revert: (): void => {
      command.revert()
      bump(command, false)
    },
  }
}

/**
 * Runs a step of an edit, so the views follow what it does.
 *
 * @remarks
 * Every edit of the editor goes through the history ({@link history}); this is the door of a module outside this file
 * (a widget that paints faces with a texture), so the revision is bumped on both halves of the step the same way.
 *
 * @param command The step to run.
 */
export function runStep(command: HistoryCommand): void {
  const map = levelStore.map.value
  let step = command

  if (map !== undefined) {
    const splitRecord = subdivideFacesRecordOfCommandOf(map, command.record)

    if (splitRecord !== undefined) {
      const compositeRecord = createCompositeRecord([splitRecord, command.record])
      const compositeCommand = commandOf(compositeRecord, map)

      if (compositeCommand !== undefined) {
        step = compositeCommand
      }
    }
  }

  history.run(withRevision(step))
}

/**
 * Takes the selected polygons out of the level, through the history.
 *
 * @remarks
 * The selection is the input and it is dropped at the end: the polygons after a removal are numbered differently, so
 * keeping the old indices would point at other faces.
 */
export function deleteSelectedPolygons(): void {
  const map = levelStore.map.value
  const indices = [...selectionStore.faces.value].toSorted((one, other) => {
    return one - other
  })

  if (map === undefined || indices.length === 0) {
    return
  }

  const command = commandOf(createDeleteFacesRecord(indices), map)

  if (command === undefined) {
    return
  }

  runStep(command)
  selectionStore.clearFaces()
}

/**
 * Takes the selected entities out of the level, through the history.
 *
 * @remarks
 * The delete is one step for the whole selection, and the record keeps the entities, so the undo puts them back at the
 * indices they had. The selection is dropped at the end: the entities after the removal are numbered differently, so
 * keeping the old indices would point at other entities. The player of the level is not an entity of the list, so the
 * spawn has nothing to do with this step.
 */
export function deleteSelectedEntities(): void {
  const map = levelStore.map.value
  const indices = [...selectionStore.entities.value].toSorted((one, other) => {
    return one - other
  })

  if (map === undefined || indices.length === 0) {
    return
  }

  const removals: Array<{ readonly index: number; readonly entity: ArxInteractiveObject }> = []

  for (const index of indices) {
    const entity = map.entities[index]

    if (entity !== undefined) {
      removals.push({ index, entity })
    }
  }

  const command = commandOf(createDeleteEntitiesRecord(removals), map)

  if (command === undefined) {
    return
  }

  runStep(command)
  selectionStore.clearEntities()
  entityHoverStore.set(undefined)
}

/**
 * Takes the selected lights out of the level, through the history.
 *
 * @remarks
 * The delete is one step for the whole selection, and the record keeps the lights, so the undo puts them back at the
 * indices they had, with the light of the corners they reach. The selection is dropped at the end: the lights after the
 * removal are numbered differently, so keeping the old indices would point at other lights.
 */
export function deleteSelectedLights(): void {
  const map = levelStore.map.value
  const indices = [...selectionStore.lights.value].toSorted((one, other) => {
    return one - other
  })

  if (map === undefined || indices.length === 0) {
    return
  }

  const removals: Array<{ readonly index: number; readonly light: ArxLight }> = []

  for (const index of indices) {
    const light = map.lights[index]

    if (light !== undefined) {
      removals.push({ index, light })
    }
  }

  const command = commandOf(createDeleteLightsRecord(removals), map)

  if (command === undefined) {
    return
  }

  runStep(command)
  selectionStore.clearLights()
  lightHoverStore.set(undefined)
}

/**
 * Takes every kind of the selection out of the level, except the player spawn, in one step of the history.
 *
 * @remarks
 * The faces, the lights and the entities are separate lists, and the Delete key takes all of the selected kinds
 * together (TODO 254). A mixed selection becomes one composite record, so one undo puts every kind back; a selection of
 * one kind keeps its own record and label. The player spawn is not deleted, but it is dropped from the selection with
 * the step; the whole selection is emptied, so a spawn that was beside the deleted items is not selected any more.
 *
 * A selection that holds only the spawn has no step and still loses its selection: the key took what it could, and
 * nothing of the level changed.
 */
export function deleteSelectedItems(): void {
  const map = levelStore.map.value

  if (map === undefined) {
    return
  }

  const selected = {
    entities: [...selectionStore.entities.value],
    faces: [...selectionStore.faces.value],
    lights: [...selectionStore.lights.value],
  }
  const record = createDeleteSelectionRecord(map, selected)

  if (record === undefined) {
    selectionStore.clear()

    return
  }

  const command = commandOf(record, map)

  if (command === undefined) {
    return
  }

  runStep(command)
  selectionStore.clear()

  if (selected.entities.length > 0) {
    entityHoverStore.set(undefined)
  }

  if (selected.lights.length > 0) {
    lightHoverStore.set(undefined)
  }
}

/**
 * Drops the selections a step moved the indices of.
 *
 * @remarks
 * A step that takes faces, lights or entities out (or puts them in) numbers the lists differently, so the indices a
 * selection holds would point at other things. Only the kinds a step really touched are dropped: a paste of faces leaves
 * a picked light where it is, but the lights and the entities of a paste go with the step that put them in (TODO 372).
 *
 * @param record The record of the step.
 */
function dropSelectionsOf(record: HistoryRecord): void {
  if (record.kind === 'composite') {
    for (const part of record.records) {
      dropSelectionsOf(part)
    }

    return
  }

  if (['csgFaces', 'deleteFaces', 'importMesh', 'mergeTriangles'].includes(record.kind)) {
    selectionStore.clearFaces()

    return
  }

  if (record.kind === 'deleteLights' || record.kind === 'insertLights') {
    selectionStore.clearLights()
    lightHoverStore.set(undefined)

    return
  }

  if (record.kind === 'deleteEntities') {
    selectionStore.clearEntities()
    entityHoverStore.set(undefined)

    return
  }

  if (record.kind === 'pasteFaces') {
    selectionStore.clearFaces()

    if ((record.lights?.length ?? 0) > 0) {
      selectionStore.clearLights()
      lightHoverStore.set(undefined)
    }

    if ((record.entities?.length ?? 0) > 0) {
      selectionStore.clearEntities()
      entityHoverStore.set(undefined)
    }
  }
}

/**
 * Takes one step of the history back, without the checks of the user action.
 */
function undoOneStep(): void {
  const step = history.undoStack.value.at(-1)

  history.undo()
  bumpLightingCacheVersion()

  if (step !== undefined) {
    dropSelectionsOf(step.record)
  }
}

/**
 * Makes one step of the history again, without the checks of the user action.
 */
function redoOneStep(): void {
  const step = history.redoStack.value.at(-1)

  history.redo()
  bumpLightingCacheVersion()

  if (step !== undefined) {
    dropSelectionsOf(step.record)
  }
}

/**
 * Runs a history action when the source of the `.rooms` editor is not still being applied.
 *
 * @param action The action to run.
 */
function runHistoryAction(action: HistoryActionKind): void {
  if (isRoomsSourceHistoryBusy()) {
    return
  }

  prepareRoomsSourceForHistory()

  if (action === 'undo') {
    if (!history.canUndo.value) {
      return
    }

    lastHistoryActionAt = Date.now()
    undoOneStep()

    return
  }

  if (action === 'redo') {
    if (!history.canRedo.value) {
      return
    }

    lastHistoryActionAt = Date.now()
    redoOneStep()

    return
  }

  if (!history.canUndo.value) {
    return
  }

  lastHistoryActionAt = Date.now()
  beginRoomsSourceHistoryReset()

  try {
    while (history.canUndo.value) {
      undoOneStep()
    }
  } finally {
    endRoomsSourceHistoryReset()
  }
}

/**
 * Keeps the history actions to the interval of the throttle.
 *
 * @remarks
 * The action that comes when the interval is over runs at once. One that comes inside the interval is kept, and a newer
 * one replaces it: the last action of a press runs when the interval ends, so the level changes at most once in half a
 * second.
 *
 * @param action The action to run or to keep for the end of the interval.
 */
function requestHistoryAction(action: HistoryActionKind): void {
  const wait = lastHistoryActionAt + HISTORY_ACTION_INTERVAL_IN_MS - Date.now()

  if (pendingHistoryActionTimer === undefined && wait <= 0) {
    runHistoryAction(action)

    return
  }

  pendingHistoryAction = action

  if (pendingHistoryActionTimer === undefined) {
    const timer = setTimeout(
      () => {
        pendingHistoryActionTimer = undefined
        const pending = pendingHistoryAction
        pendingHistoryAction = undefined

        if (pending !== undefined) {
          runHistoryAction(pending)
        }
      },
      Math.max(0, wait),
    )

    pendingHistoryActionTimer = timer
  }
}

/**
 * Takes the last step of the history back.
 *
 * @remarks
 * The selection is dropped only with a step that **moves the indices** of the level: a delete takes faces out and its
 * undo puts them back, so the indices the selection holds would point at other faces. A step that changes a face in
 * place (a texture, a uv) leaves the indices alone, and the selection is what the widget of such a step edits — dropping
 * it would empty the texture list and the uv mapper after every undo.
 *
 * The action is throttled: a level changes at most once in half a second, and a press inside the interval waits for its
 * end. The pending source of the `.rooms` editor goes on the history before the step, so the undo takes the text the
 * author just typed the same way the field's own undo does.
 */
export function undoLastStep(): void {
  requestHistoryAction('undo')
}

/**
 * Makes the last undone step again.
 *
 * @remarks
 * The action is throttled like the undo, and it commits the pending source of the `.rooms` editor first. An edit after
 * an undo is a new branch: the pending text drops the redo of the older branch, and the redo then has nothing to make
 * again.
 */
export function redoLastStep(): void {
  requestHistoryAction('redo')
}

/**
 * Takes one step back without the wait of the throttle and without a pending action.
 *
 * @remarks
 * The manager takes a step of another map while that map is loaded for the answer, and the map goes away at once after
 * it: a debounced action would land on the map that comes back instead. The pending source of the `.rooms` editor is
 * committed first, like the ordinary undo.
 */
export function undoLastStepNow(): void {
  cancelPendingHistoryAction()
  runHistoryAction('undo')
}

/**
 * Makes one step again without the wait of the throttle and without a pending action.
 */
export function redoLastStepNow(): void {
  cancelPendingHistoryAction()
  runHistoryAction('redo')
}

/**
 * Takes every step of the history back, so the level is the one of its files again.
 *
 * @remarks
 * The steps stay in the history: the author can walk them again with the redo, or with the buttons of the help. It is
 * the reset of the level without the loss of the work, and it is the same walk the undo takes one step at a time, so
 * the selection follows it the same way. The `.rooms` source collects the changes of the loop in one batch, and the
 * editor has the pending source on the history before the loop starts.
 *
 * The reset is throttled like the other history actions: a press inside the interval waits for its end, and a newer
 * action of the press replaces it.
 */
export function resetHistorySteps(): void {
  requestHistoryAction('reset')
}

/**
 * The steps of the history as a snapshot: the line of the steps, and how many of them are on the level.
 *
 * @remarks
 * The undone steps are part of the line: a reload may only keep the position, and the steps after it are the redo of
 * the author. A line of steps that is entirely taken back is still a line.
 *
 * The steps of the `.rooms` source are part of the line too: they are metadata (the text of the source comes back from
 * the draft, or from the archive of the export), and their record is the change of the text and not the text, so a
 * hundred of them stay small. A reload that comes back to the level puts them on the stack with the other steps, in the
 * order the author made them (2026-12-12, the owner: the source steps were lost on a reload).
 *
 * @returns The steps of the editor, oldest first, and the length of the applied part.
 */
export function snapshotOfHistory(): HistorySnapshot {
  const applied = history.undoStack.value
  const undone = history.redoStack.value

  return {
    records: [
      ...applied.map((command) => {
        return command.record
      }),
      ...undone.map((command) => {
        return command.record
      }),
    ],
    position: applied.length,
  }
}

/**
 * Writes down the steps of the map that is going away.
 *
 * @remarks
 * The history of the editor is the map's own: the steps of a level are indices and polygons of **that** level, so a
 * switch puts them away by the value of the map in the list (see `mapHistory`), and the map that comes back gets them
 * again ({@link restoreMapHistory}).
 *
 * @param id The value of the map in the list, like `arx:8`.
 */
export function saveMapHistory(id: string): void {
  rememberMapHistory(id, snapshotOfHistory())
}

/**
 * Reads the steps of a map: the ones of the session first, the stored ones after a reload.
 *
 * @remarks
 * The steps of the session are the true ones (they carry the polygons the editor holds), so they win. The stored ones
 * are the same steps written down, and they may only be replayed on the file they were made on: the fingerprint of the
 * map says whether the file is the same, and the steps of another build of the level are dropped, not guessed at. The
 * dropped ones would change other faces than the ones the author picked, which is worse than losing them.
 *
 * @param id The value of the map in the list.
 * @param map The map that was just loaded.
 *
 * @returns The steps of the map and how many of them are on it, or `undefined` when the map has none.
 */
function storedSnapshotOf(id: string, map: ArxMap): HistorySnapshot | undefined {
  const memory = historyOfMap(id)

  if (memory !== undefined) {
    return memory
  }

  const stored = readStoredHistory(id)

  if (stored === undefined) {
    return undefined
  }

  if (stored.fingerprint !== map.fingerprint) {
    dropStoredHistory(id)
    console.warn(`[history] the stored steps of ${id} were made on another version of the level, they were dropped.`)

    return undefined
  }

  return { records: stored.records, position: stored.position }
}

/**
 * Puts the steps of a map back on it, after the map was loaded again.
 *
 * @remarks
 * A step is a pair of closures over the map it was made on, so the steps can not be carried from one load to the next:
 * the records are **replayed** onto the new map, in the order they were made. The indices of a record are the ones of
 * its moment, and the replay walks the same steps from the same level, so it finds the same faces (the ground
 * `records.ts` stands on). The selection is dropped with them: the replay moves the indices of the level.
 *
 * The map has to be on the store already: the replay goes through the same key-bound step the editor uses, so the
 * views follow it.
 *
 * @param id The value of the map in the list, like `arx:8`.
 * @param map The map that was just loaded.
 */
export function restoreMapHistory(id: string, map: ArxMap): void {
  const snapshot = storedSnapshotOf(id, map)
  const records = snapshot?.records ?? []
  const position = snapshot?.position ?? 0
  let applied = 0

  for (const record of records.slice(0, position)) {
    // a metadata step is not replayed: its store comes back from the browser or the zip, and applying the step again
    // would repeat the rename. It goes back on the stack, and its halves run when the author undoes or redoes it.
    const metadata = metadataCommandOf(record)

    if (metadata !== undefined) {
      history.restoreApplied(metadata)
      applied = applied + 1

      continue
    }

    const command = commandOf(record, map)

    if (command !== undefined) {
      history.run(withRevision(command))
      applied = applied + 1
    }
  }

  // the steps the author took back before the reload are still theirs to make again: they go on the redo stack, built
  // from the state the replay left behind (the state they were taken back from)
  let undone = 0

  for (const record of records.slice(position)) {
    const metadata = metadataCommandOf(record)

    if (metadata !== undefined) {
      history.restoreUndone(metadata)
      undone = undone + 1

      continue
    }

    const command = commandOf(record, map)

    if (command !== undefined) {
      history.restoreUndone(withRevision(command))
      undone = undone + 1
    }
  }

  const skipped = records.length - applied - undone

  if (skipped > 0) {
    // a step of another build (an unknown kind or version) can not be replayed: the rest is on the level, and the
    // author is told instead of the step being lost silently (the toast of the editor is TODO 66)
    console.warn(`[history] ${skipped} stored steps of ${id} could not be applied.`)
  }

  selectionStore.clear()
}

/**
 * Binds the editing keys of the editor.
 *
 * @remarks
 * `Delete` takes the selection away, `undo` and `redo` walk the history of the level. The history is dropped when
 * another level is loaded: the steps of the previous one are not the steps of this one, and their polygons are not
 * in this map.
 */
export function startLevelEditing(): void {
  // the `Delete` is bound by the selection context (`deleteSelection.ts`): it takes the picked rooms or groups when an
  // inspector holds the keyboard, and every other picked kind otherwise
  onKeyboardAction('undo', undoLastStep)
  onKeyboardAction('redo', redoLastStep)

  watch(
    () => {
      return currentMapId.value
    },
    () => {
      // the steps and the selection are indices of the old map: a new level makes both meaningless. The map object of
      // the **same** level is replaced when its textures are repainted (the data directory of the game, a layout that
      // brings the views back): those steps still stand, so the history is not dropped for them (2026-12-12, the owner)
      cancelPendingHistoryAction()
      history.clear()
      lastHistoryActionAt = Number.NEGATIVE_INFINITY
      selectionStore.clear()
    },
  )
}
