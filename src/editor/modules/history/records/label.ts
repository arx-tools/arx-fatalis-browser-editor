import { t as tr } from '../../i18n/i18n.ts'
import type {
  CompositeRecord,
  CsgFacesRecord,
  DeleteEntitiesRecord,
  DeleteFacesRecord,
  DeleteLightsRecord,
  HistoryRecord,
  ImportMeshRecord,
  PasteFacesRecord,
  RotateFacesRecord,
  ScaleFacesRecord,
  SetEntityAndSpawnTransformRecord,
  SetEntityPositionRecord,
  SetEntityTransformRecord,
  SetSpawnRecord,
  TranslateFacesRecord,
} from './types.ts'

/**
 * The caption of a move of the spawn.
 *
 * @param record The record of the step.
 *
 * @returns `Move the player`, or `Turn the player` when the feet stayed where they were.
 */
function spawnLabelOf(record: SetSpawnRecord): string {
  const moved =
    record.before.position.x !== record.after.position.x ||
    record.before.position.y !== record.after.position.y ||
    record.before.position.z !== record.after.position.z

  if (!moved) {
    return tr('ui.modules.history.records.label.turnThePlayer')
  }

  return tr('ui.modules.history.records.label.moveThePlayer')
}

/**
 * The caption of a move and a turn of entities and the spawn together.
 *
 * @remarks
 * A drag that changed an entity angle or the yaw of the spawn is a turn; a drag that kept every angle is a move. The
 * entity count is the count of the entities beside the spawn, and the caption names both.
 *
 * @param record The record of the step.
 *
 * @returns `Move entity 12 and the player`, `Turn 2 entities and the player`, and the plural of them.
 */
function entityAndSpawnLabelOf(record: SetEntityAndSpawnTransformRecord): string {
  const turned =
    record.before.some((before, at) => {
      const after = record.after[at]

      return (
        before.orientation.a !== after?.orientation.a ||
        before.orientation.b !== after?.orientation.b ||
        before.orientation.g !== after?.orientation.g
      )
    }) || record.spawnBefore.yaw !== record.spawnAfter.yaw
  let verb = 'Move'

  if (turned) {
    verb = 'Turn'
  }

  if (record.indices.length === 1) {
    return tr('ui.modules.history.records.label.p0EntityP1AndThePlayer', { p0: verb, p1: record.indices[0] })
  }

  return tr('ui.modules.history.records.label.p0P1EntitiesAndThePlayer', { p0: verb, p1: record.indices.length })
}

/**
 * The caption of a move of an entity.
 *
 * @param record The record of the step.
 *
 * @returns `Move entity 12`, or `Move 3 entities` when the step moves more than one.
 */
function entityPositionLabelOf(record: SetEntityPositionRecord): string {
  if (record.indices.length === 1) {
    return tr('ui.modules.history.records.label.moveEntityP0', { p0: record.indices[0] })
  }

  return tr('ui.modules.history.records.label.moveP0Entities', { p0: record.indices.length })
}

/**
 * The caption of a move and a turn of an entity.
 *
 * @remarks
 * A drag that changed an angle is a turn, even when the places of the entities moved with it: a turn of a group around
 * its center carries the places of the entities around the pivot, while a move keeps every angle.
 *
 * @param record The record of the step.
 *
 * @returns `Move entity 12` when the drag only moved it, `Turn entity 12` when it turned, and the plural of them.
 */
function entityTransformLabelOf(record: SetEntityTransformRecord): string {
  const turned = record.before.some((before, at) => {
    const after = record.after[at]

    return (
      before.orientation.a !== after?.orientation.a ||
      before.orientation.b !== after?.orientation.b ||
      before.orientation.g !== after?.orientation.g
    )
  })
  let verb = 'Move'

  if (turned) {
    verb = 'Turn'
  }

  if (record.indices.length === 1) {
    return tr('ui.modules.history.records.label.p0EntityP1', { p0: verb, p1: record.indices[0] })
  }

  return tr('ui.modules.history.records.label.p0P1Entities', { p0: verb, p1: record.indices.length })
}

/**
 * The caption of an imported mesh.
 *
 * @param record The record of the step.
 *
 * @returns `Import 467 faces`, or `Import a face` when the mesh is one face.
 */
function importLabelOf(record: ImportMeshRecord): string {
  if (record.polygons.length === 1) {
    return tr('ui.modules.history.records.label.importAFace')
  }

  return tr('ui.modules.history.records.label.importP0Faces', { p0: record.polygons.length })
}

/**
 * The word of a step that moves, turns or scales the faces of the selection.
 *
 * @remarks
 * The three steps of the gizmo read the same way in the history (`Move 4 face(s)`), and only the verb tells them apart.
 */
const FACE_STEP_VERBS = {
  translateFaces: 'Move',
  rotateFaces: 'Rotate',
  scaleFaces: 'Scale',
} as const

/**
 * The steps the gizmo makes, which the history names with a verb and the count of the faces.
 */
type FaceStepRecord = TranslateFacesRecord | RotateFacesRecord | ScaleFacesRecord

/**
 * The word of a face step and the count of the faces it changed.
 *
 * @param record The move, turn or scale step.
 *
 * @returns The caption of the step, like `Move 2 face(s)`.
 */
function faceStepLabelOf(record: FaceStepRecord): string {
  return tr('ui.modules.history.records.label.p0P1FaceS', { p0: FACE_STEP_VERBS[record.kind], p1: record.faces.length })
}

/**
 * The word of a count of the clipboard: the number and the noun in the singular or the plural.
 *
 * @param count How many of the thing the paste puts in.
 * @param word The word one of them takes in the singular.
 *
 * @returns The count with the word, like `2 faces` or `1 light`.
 */
function countLabelOf(count: number, word: string): string {
  if (count === 1) {
    return `1 ${word}`
  }

  return `${count} ${word}s`
}

/**
 * The caption of a paste.
 *
 * @remarks
 * The clipboard is one for the whole editor: a paste may put faces, lights and entities in together, in one step, and the
 * caption names every kind it put in (TODO 372).
 *
 * @param record The record of the step.
 *
 * @returns What the step puts in, like `Paste 2 faces and 1 light`.
 */
function pasteLabelOf(record: PasteFacesRecord): string {
  const counts: ReadonlyArray<readonly [number, string]> = [
    [record.polygons.length, 'face'],
    [(record.lights ?? []).length, 'light'],
    [(record.entities ?? []).length, 'entity'],
  ]
  const parts = counts
    .filter(([count]) => {
      return count > 0
    })
    .map(([count, word]) => {
      return countLabelOf(count, word)
    })

  if (parts.length === 0) {
    return tr('ui.modules.history.records.label.pasteNothing')
  }

  const onlyFaces = (record.lights ?? []).length === 0 && (record.entities ?? []).length === 0

  // a paste of one face keeps the caption it had before the clipboard carried more than the faces
  if (onlyFaces && record.polygons.length === 1) {
    return tr('ui.modules.history.records.label.pasteFace')
  }

  if (parts.length === 1) {
    return tr('ui.modules.history.records.label.pasteP0', { p0: parts[0] })
  }

  return tr('ui.modules.history.records.label.pasteP0AndP1', {
    p0: parts.slice(0, -1).join(', '),
    p1: parts.at(-1) ?? '',
  })
}

const DELETE_RECORD_KINDS = new Set<HistoryRecord['kind']>(['deleteFaces', 'deleteLights', 'deleteEntities'])

/**
 * The caption of the four CSG operations.
 */
const CSG_OPERATION_LABELS: Record<CsgFacesRecord['operation'], string> = {
  get union(): string {
    return tr('history.csg.union')
  },
  get subtract(): string {
    return tr('history.csg.subtract')
  },
  get intersect(): string {
    return tr('history.csg.intersect')
  },
  get exclusion(): string {
    return tr('history.csg.exclusion')
  },
}

/**
 * Tells whether a record of a composite takes objects out of the level.
 *
 * @param record The record to test.
 *
 * @returns True when the record is a delete.
 */
function isDeleteRecordOf(record: HistoryRecord): boolean {
  return DELETE_RECORD_KINDS.has(record.kind)
}

/**
 * The kinds the last read of {@link labelOf} names by what they touch.
 */
type ContentRecord =
  CompositeRecord | CsgFacesRecord | DeleteEntitiesRecord | DeleteFacesRecord | DeleteLightsRecord | PasteFacesRecord

/**
 * The caption of a step that takes objects out of the level, or puts them in.
 *
 * @remarks
 * The kinds left after the earlier reads are the deletes of faces, of lights and of entities, and the paste: the ones
 * that name what they touch by the count of it (TODO 372).
 *
 * @param record The record of the step.
 *
 * @returns What the step does, like `Delete 3 lights` or `Paste 2 faces and 1 entity`.
 */
function contentLabelOf(record: ContentRecord): string {
  if (record.kind === 'composite') {
    if (record.records.length > 0 && record.records.every(isDeleteRecordOf)) {
      return tr('ui.modules.history.records.label.deleteTheSelection')
    }

    const first = record.records[0]

    if (first?.kind === 'subdivideFaces' && record.records.length > 1) {
      const edit = record.records.at(-1)

      if (edit !== undefined) {
        // eslint-disable-next-line no-use-before-define -- the dispatcher reads the label of the edit that the split joined
        return labelOf(edit)
      }
    }

    return tr('ui.modules.history.records.label.transformTheSelection')
  }

  if (record.kind === 'csgFaces') {
    return CSG_OPERATION_LABELS[record.operation]
  }

  if (record.kind === 'deleteLights') {
    if (record.indices.length === 1) {
      return tr('ui.modules.history.records.label.deleteLightP0', { p0: record.indices[0] })
    }

    return tr('ui.modules.history.records.label.deleteP0Lights', { p0: record.indices.length })
  }

  if (record.kind === 'deleteEntities') {
    if (record.indices.length === 1) {
      return tr('ui.modules.history.records.label.deleteEntityP0', { p0: record.indices[0] })
    }

    return tr('ui.modules.history.records.label.deleteP0Entities', { p0: record.indices.length })
  }

  if (record.kind === 'pasteFaces') {
    return pasteLabelOf(record)
  }

  return tr('ui.modules.history.records.label.deleteP0FaceS', { p0: record.faces.length })
}

/**
 * The caption of an edit of lights.
 *
 * @param record The record of the step.
 *
 * @returns `Edit light 3`, or `Edit 2 lights` when the step edits more than one.
 */
function lightLabelOf(record: Extract<HistoryRecord, { readonly kind: 'setLight' }>): string {
  if (record.indices.length === 1) {
    return tr('ui.modules.history.records.label.editLightP0', { p0: record.indices[0] })
  }

  return tr('ui.modules.history.records.label.editP0Lights', { p0: record.indices.length })
}

/**
 * The caption of an insertion of lights.
 *
 * @param record The record of the step.
 *
 * @returns `Add light 3`, or `Add 2 lights` when the step adds more than one.
 */
function insertedLightLabelOf(record: Extract<HistoryRecord, { readonly kind: 'insertLights' }>): string {
  if (record.indices.length === 1) {
    return tr('ui.modules.history.records.label.addLightP0', { p0: record.indices[0] })
  }

  return tr('ui.modules.history.records.label.addP0Lights', { p0: record.indices.length })
}

/**
 * The caption of a move of faces into a room.
 *
 * @param record The record of the step.
 *
 * @returns `Move 2 face(s) to room 3`, or `Take 2 face(s) out of their room`.
 */
function roomLabelOf(record: Extract<HistoryRecord, { readonly kind: 'setRoom' }>): string {
  if (record.to === -1) {
    return tr('ui.modules.history.records.label.takeP0FaceSOutOfTheirRoom', { p0: record.faces.length })
  }

  return tr('ui.modules.history.records.label.moveP0FaceSToRoomP1', { p0: record.faces.length, p1: record.to })
}

/**
 * The caption of a move of the uv of faces.
 *
 * @param record The record of the step.
 *
 * @returns `Move the uv of face 3`, or `Move the uv of 2 face(s)`.
 */
function uvLabelOf(record: Extract<HistoryRecord, { readonly kind: 'setUv' }>): string {
  if (record.faces.length === 1) {
    return tr('ui.modules.history.records.label.moveTheUvOfFaceP0', { p0: record.faces[0] })
  }

  return tr('ui.modules.history.records.label.moveTheUvOfP0FaceS', { p0: record.faces.length })
}

/**
 * A labeler that a record kind may use.
 */
type LabelerOf<Kind extends HistoryRecord['kind']> = (record: Extract<HistoryRecord, { readonly kind: Kind }>) => string

/**
 * The labelers of the record kinds that have a caption of their own.
 *
 * @remarks
 * The content kinds (the deletes, the paste, the CSG and the composite) are named in
 * {@link contentLabelOf}, which reads the counts and the parts they touch. The rest are here, by kind, so a new kind
 * only adds its own entry.
 */
const LABELERS: { [Kind in HistoryRecord['kind']]?: LabelerOf<Kind> } = {
  createFaceGroup: () => {
    return tr('ui.modules.history.records.label.makeAGroup')
  },
  deleteFaceGroups: (record) => {
    return tr('ui.modules.history.records.label.deleteP0GroupS', { p0: record.groups.length })
  },
  deleteRooms: (record) => {
    return tr('ui.modules.history.records.label.deleteP0RoomS', { p0: new Set(record.from).size })
  },
  importMesh: importLabelOf,
  insertLights: insertedLightLabelOf,
  mergeTriangles: () => {
    return tr('ui.modules.history.records.label.mergeTwoTrianglesIntoAQuad')
  },
  renameFaceGroup: (record) => {
    return tr('ui.modules.history.records.label.renameGroupP0', { p0: record.groupId })
  },
  roomsSource: () => {
    return tr('ui.modules.history.records.label.editTheRoomsSource')
  },
  rotateFaces: faceStepLabelOf,
  scaleFaces: faceStepLabelOf,
  setEntityAndSpawnTransform: entityAndSpawnLabelOf,
  setEntityPosition: entityPositionLabelOf,
  setEntityTransform: entityTransformLabelOf,
  setBlend: (record) => {
    return tr('ui.modules.history.records.label.setTheBlendOfP0FaceS', { p0: record.faces.length })
  },
  setFlags: (record) => {
    return tr('ui.modules.history.records.label.changeTheFlagsOfP0FaceS', { p0: record.faces.length })
  },
  setLight: lightLabelOf,
  setRoomName: (record) => {
    return tr('ui.modules.history.records.label.renameRoomP0', { p0: record.room })
  },
  setSpawn: spawnLabelOf,
  setRoom: roomLabelOf,
  setTexture: (record) => {
    return tr('ui.modules.history.records.label.setTextureOnP0FaceS', { p0: record.faces.length })
  },
  setUv: uvLabelOf,
  subdivideFaces: (record) => {
    return tr('history.subdivideFaces', { p0: record.faces.length })
  },
  translateFaces: faceStepLabelOf,
}

/**
 * The caption of a step, from its record.
 *
 * @param record The record of the step.
 *
 * @returns What the step does, like `Delete 3 face(s)` or `Set texture on 4 face(s)`.
 */
export function labelOf(record: HistoryRecord): string {
  const labeler = LABELERS[record.kind] as ((record: HistoryRecord) => string) | undefined

  if (labeler !== undefined) {
    return labeler(record)
  }

  return contentLabelOf(record as ContentRecord)
}
