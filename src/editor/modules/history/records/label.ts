import type {
  HistoryRecord,
  ImportMeshRecord,
  RotateFacesRecord,
  ScaleFacesRecord,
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
 * @returns `Move the spawn`, or `Turn the spawn` when the feet stayed where they were.
 */
function spawnLabelOf(record: SetSpawnRecord): string {
  const moved =
    record.before.position.x !== record.after.position.x ||
    record.before.position.y !== record.after.position.y ||
    record.before.position.z !== record.after.position.z

  if (!moved) {
    return 'Turn the spawn'
  }

  return 'Move the spawn'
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
    return `Move entity ${record.indices[0]}`
  }

  return `Move ${record.indices.length} entities`
}

/**
 * The caption of a move and a turn of an entity.
 *
 * @param record The record of the step.
 *
 * @returns `Move entity 12` when the drag moved it, `Turn entity 12` when it only turned, and the plural of them.
 */
function entityTransformLabelOf(record: SetEntityTransformRecord): string {
  const moved = record.before.some((before, at) => {
    const after = record.after[at]

    return (
      before.position.x !== after?.position.x ||
      before.position.y !== after?.position.y ||
      before.position.z !== after?.position.z
    )
  })
  let verb = 'Turn'

  if (moved) {
    verb = 'Move'
  }

  if (record.indices.length === 1) {
    return `${verb} entity ${record.indices[0]}`
  }

  return `${verb} ${record.indices.length} entities`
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
    return 'Import a face'
  }

  return `Import ${record.polygons.length} faces`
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
 * The kinds of the steps the gizmo makes: the three the history spells with a verb of their own.
 */
const FACE_STEP_KINDS = new Set<HistoryRecord['kind']>(['translateFaces', 'rotateFaces', 'scaleFaces'])

/**
 * The steps the gizmo makes, which the history names with a verb and the count of the faces.
 */
type FaceStepRecord = TranslateFacesRecord | RotateFacesRecord | ScaleFacesRecord

/**
 * Tells whether the gizmo made the step on the stack.
 *
 * @param record The entry of the history, with its kind.
 *
 * @returns True when the entry moved, turned or scaled faces.
 */
function isFaceStep(record: HistoryRecord): record is FaceStepRecord {
  return FACE_STEP_KINDS.has(record.kind)
}

/**
 * The caption of a step, from its record.
 *
 * @param record The record of the step.
 *
 * @returns What the step does, like `Delete 3 face(s)` or `Set texture on 4 face(s)`.
 */
export function labelOf(record: HistoryRecord): string {
  if (record.kind === 'setTexture') {
    return `Set texture on ${record.faces.length} face(s)`
  }

  if (record.kind === 'setRoom') {
    if (record.to === -1) {
      return `Take ${record.faces.length} face(s) out of their room`
    }

    return `Move ${record.faces.length} face(s) to room ${record.to}`
  }

  if (record.kind === 'deleteRooms') {
    return `Delete ${new Set(record.from).size} room(s)`
  }

  if (record.kind === 'setRoomName') {
    return `Rename room ${record.room}`
  }

  if (record.kind === 'createFaceGroup') {
    return 'Make a group'
  }

  if (record.kind === 'renameFaceGroup') {
    return `Rename group ${record.groupId}`
  }

  if (record.kind === 'deleteFaceGroups') {
    return `Delete ${record.groups.length} group(s)`
  }

  if (record.kind === 'setLight') {
    if (record.indices.length === 1) {
      return `Edit light ${record.indices[0]}`
    }

    return `Edit ${record.indices.length} lights`
  }

  if (record.kind === 'setSpawn') {
    return spawnLabelOf(record)
  }

  if (record.kind === 'setEntityPosition') {
    return entityPositionLabelOf(record)
  }

  if (record.kind === 'setEntityTransform') {
    return entityTransformLabelOf(record)
  }

  if (record.kind === 'importMesh') {
    return importLabelOf(record)
  }

  if (record.kind === 'setUv') {
    if (record.faces.length === 1) {
      return `Move the uv of face ${record.faces[0]}`
    }

    return `Move the uv of ${record.faces.length} face(s)`
  }

  if (isFaceStep(record)) {
    return `${FACE_STEP_VERBS[record.kind]} ${record.faces.length} face(s)`
  }

  if (record.kind === 'pasteFaces') {
    return `Paste ${record.polygons.length} face(s)`
  }

  return `Delete ${record.faces.length} face(s)`
}
