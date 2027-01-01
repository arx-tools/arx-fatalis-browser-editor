/**
 * The shared types of the history records and the barrel of the record kinds.
 *
 * @remarks
 * The record shapes of each domain live in the `types/` folder by record family. The `HistoryRecord` union, the
 * composite record and the `MutableLevel` the commands work on stay here.
 */

import type {
  ArxColor,
  ArxInteractiveObject,
  ArxLight,
  ArxPolygon,
  ArxPortal,
  ArxRotation,
  ArxVector3,
} from 'arx-convert/types'
import type { FaceRoom, FaceTexture } from '../../../../generator/ArxMap.ts'
import type { FaceUv } from '../../../../generator/arxMap/uvs.ts'
import type { PolygonInsertion } from '../../../../generator/arxMap/removal.ts'
import type { PolygonTurn } from '../../../../generator/arxMap/transforms.ts'
import type {
  DeleteFacesRecord,
  MergeTrianglesRecord,
  RotateFacesRecord,
  ScaleFacesRecord,
  SetBlendRecord,
  SetFlagsRecord,
  SetUvRecord,
  SubdivideFacesRecord,
  TranslateFacesRecord,
} from './types/faces.ts'
import type { CsgFacesRecord, ImportMeshRecord, PasteFacesRecord, SetTextureRecord } from './types/meshes.ts'
import type {
  CreateFaceGroupRecord,
  DeleteFaceGroupsRecord,
  DeleteRoomsRecord,
  RenameFaceGroupRecord,
  SetRoomNameRecord,
  SetRoomRecord,
} from './types/rooms.ts'
import type {
  DeleteLightsRecord,
  InsertLightsRecord,
  LightChange,
  LightInsertion,
  SetLightRecord,
} from './types/lights.ts'
import type {
  DeleteEntitiesRecord,
  EntityInsertion,
  EntityPositionChange,
  EntityTransformChange,
  SetEntityAndSpawnTransformRecord,
  SetEntityPositionRecord,
  SetEntityTransformRecord,
  SetSpawnRecord,
} from './types/entities.ts'
import type { RoomsSourceRecord } from './types/source.ts'

export type {
  DeleteFacesRecord,
  MergeTrianglesRecord,
  RotateFacesRecord,
  ScaleFacesRecord,
  SetBlendRecord,
  SetFlagsRecord,
  SetUvRecord,
  SubdivideFacesRecord,
  TranslateFacesRecord,
} from './types/faces.ts'

export type {
  CsgFacesRecord,
  ImportMeshRecord,
  PasteFacesRecord,
  PasteModelFace,
  SetTextureRecord,
} from './types/meshes.ts'

export type {
  CreateFaceGroupRecord,
  DeleteFaceGroupsRecord,
  DeleteRoomsRecord,
  RenameFaceGroupRecord,
  SetRoomNameRecord,
  SetRoomRecord,
} from './types/rooms.ts'

export type {
  DeleteLightsRecord,
  InsertLightsRecord,
  LightChange,
  LightInsertion,
  SetLightRecord,
} from './types/lights.ts'

export type {
  DeleteEntitiesRecord,
  EntityInsertion,
  EntityPositionChange,
  EntityTransformChange,
  SetEntityAndSpawnTransformRecord,
  SetEntityPositionRecord,
  SetEntityTransformRecord,
  SetSpawnRecord,
} from './types/entities.ts'

export type { RoomsSourceRecord } from './types/source.ts'

export type { PasteAsset, TextureReference, ImportMeshTexture, FaceTextureChange } from './types/meshes.ts'

export type { NamedRoom, FaceGroupReference } from './types/rooms.ts'

export type { SetLightEdit } from './types/lights.ts'

export type { EntityPositionEdit, EntityTransformSnapshot, SpawnSnapshot } from './types/entities.ts'

/**
 * The version of the shape a stored step has.
 *
 * @remarks
 * A step is written as JSON (the persistence will come), and a build must not guess at a step it does not know: a
 * record of **this** version is the only one it reads, anything else is skipped. The number is bumped when the shape
 * of a record changes in a way an older or a newer build would read wrong.
 */
export const HISTORY_RECORD_VERSION = 1

/**
 * One gesture of the selection as one step: the records of the kinds it moved, turned or scaled.
 *
 * @remarks
 * A drag of the common gizmo can move faces, lights, entities and the spawn together, and the author expects one undo
 * for the whole drag. The wrapper keeps the records of each kind as they are, so the replay and the labels of the parts
 * stay the same: the command applies them in order and reverts them in the reverse order.
 */
export type CompositeRecord = {
  readonly version: number
  readonly kind: 'composite'
  /**
   * The records of the gesture, in the order they are applied.
   */
  readonly records: readonly HistoryRecord[]
}

/**
 * A step the way a JSON can hold it.
 *
 * @remarks
 * The command of the editor is a pair of closures (`apply`/`revert`), and a closure can not be written to a file. A
 * record is the **description** of the same step: the plain data it needs, without the code. Every command carries
 * one (see `HistoryCommand.record` in `../history.ts`), so what can be undone is exactly what can be stored — the two can not
 * drift apart.
 *
 * The union grows with the kinds of the steps: `deleteFaces` and `setTexture` today, `moveVertex`, `moveLight` and the
 * rest as they arrive.
 */
export type HistoryRecord =
  | CsgFacesRecord
  | CompositeRecord
  | CreateFaceGroupRecord
  | DeleteEntitiesRecord
  | DeleteFaceGroupsRecord
  | DeleteFacesRecord
  | DeleteLightsRecord
  | DeleteRoomsRecord
  | ImportMeshRecord
  | InsertLightsRecord
  | MergeTrianglesRecord
  | SubdivideFacesRecord
  | PasteFacesRecord
  | RenameFaceGroupRecord
  | RoomsSourceRecord
  | RotateFacesRecord
  | ScaleFacesRecord
  | SetEntityAndSpawnTransformRecord
  | SetEntityPositionRecord
  | SetEntityTransformRecord
  | SetBlendRecord
  | SetFlagsRecord
  | SetLightRecord
  | SetRoomNameRecord
  | SetSpawnRecord
  | SetRoomRecord
  | SetTextureRecord
  | SetUvRecord
  | TranslateFacesRecord

/**
 * The polygon list of a level, as a step changes it.
 *
 * @remarks
 * The steps take faces out, put them back or move them, and every one of those is a method of the list of the level
 * (`map.polygons`, see {@link Polygons}). The history reads only this much of it, so a test can stand a list of its own.
 */
export type MutablePolygons = {
  /**
   * The polygon at an index of the list.
   */
  readonly [index: number]: ArxPolygon | undefined
  readonly length: number
  /**
   * Takes polygons out, by identity.
   *
   * @param polygons The polygons to take out.
   */
  remove(polygons: readonly ArxPolygon[]): void
  /**
   * Puts polygons back at the indices they were taken from.
   *
   * @param insertions The polygons and their places.
   */
  insert(insertions: readonly PolygonInsertion[]): void
  translate(faces: readonly number[], delta: ArxVector3): void
  rotate(faces: readonly number[], turn: PolygonTurn): void
  scale(faces: readonly number[], pivot: ArxVector3, scale: ArxVector3): void
}

/**
 * The part of the level a step may touch.
 *
 * @remarks
 * A step works on the level, but only on the side of it a command is allowed to change. Naming that side here keeps
 * the commands (and their tests) away from the whole `ArxMap` — a fake with three polygons is enough to prove that a
 * step goes out and comes back.
 */
export type MutableLevel = {
  /**
   * Every polygon of the level, in the order of the mesh, with the operations that change them.
   */
  readonly polygons: MutablePolygons
  /**
   * The model face list of a `.rooms` source, when the level has one.
   *
   * @remarks
   * The preview of the source shows the large model faces; the edit step commits a split of one of them, and the
   * history command writes the before and after lists here. A level without a source has no model faces.
   */
  readonly modelPolygons?: readonly ArxPolygon[]
  /**
   * Writes the model face list of the level, when it has one.
   *
   * @param polygons The model faces to keep; `undefined` or an empty list leaves no model faces.
   */
  setModelPolygons?: (polygons: readonly ArxPolygon[] | undefined) => void
  /**
   * Maps baked polygons to a model face explicitly, when the geometry alone is not enough.
   *
   * @remarks
   * A pasted model face may stand on the very geometry of the face it was copied from: the geometry lookup then gives
   * the old face the tiles. The paste command maps its own tiles by hand, so the copies keep their own model face.
   *
   * @param polygons The baked polygons to map.
   * @param model The model face they belong to.
   */
  assignModelFaceOf?: (polygons: readonly ArxPolygon[], model: ArxPolygon) => void
  /**
   * The lighting of the level: the palette the faces read their color from.
   */
  readonly llf: { readonly colors: ArxColor[] }
  /**
   * The portals of the level, as the FTS keeps them.
   */
  readonly portals: readonly ArxPortal[]
  setPortals(portals: readonly ArxPortal[]): void
  setFaceTextures(changes: readonly FaceTexture[]): void
  setFaceRooms(changes: readonly FaceRoom[]): void
  addTextureContainer(id: number, filename: string): void
  removeTextureContainer(id: number): void
  addLightingColors(colors: readonly ArxColor[]): void
  removeLightingColors(count: number): void
  setFaceUvs(faceIndex: number, uvs: readonly FaceUv[]): void
  /**
   * The files the level has beside its three level files, by their lower case path in the data directory.
   *
   * @remarks
   * A step that adds the model or the scripts of a copied entity puts their bytes here; the readers of the view and of
   * the script dialog read the files from this map before the zip and the data directory (TODO 463).
   */
  readonly assets: ReadonlyMap<string, ArrayBuffer>
  /**
   * Adds a file to the assets of the level.
   *
   * @param path The path of the file inside the data directory.
   * @param bytes The bytes of the file.
   */
  addAsset(path: string, bytes: ArrayBuffer): void
  /**
   * Takes a file out of the assets of the level.
   *
   * @param path The path of the file inside the data directory.
   */
  removeAsset(path: string): void
  /**
   * The lights of the level, as the LLF holds them.
   */
  readonly lights: readonly ArxLight[]
  setLights(changes: readonly LightChange[]): void
  /**
   * Takes lights out of the LLF, by their index in it.
   *
   * @param indices The indices of the lights.
   */
  removeLights(indices: readonly number[]): void
  /**
   * Puts lights back into the LLF, at the index each of them takes.
   *
   * @param insertions The lights and their places.
   */
  insertLights(insertions: readonly LightInsertion[]): void
  /**
   * The interactive objects of the level, as the DLF holds them.
   *
   * @remarks
   * The step of an entity reads the list to check that the entity it moves is still there (the way a light step checks
   * the LLF), and writes the place of one through {@link setEntityPositions}, or its pose through
   * {@link setEntityTransforms}.
   */
  readonly entities: readonly ArxInteractiveObject[]
  setEntityPositions(changes: readonly EntityPositionChange[]): void
  setEntityTransforms(changes: readonly EntityTransformChange[]): void
  /**
   * Takes entities out of the DLF list, by their index in it.
   *
   * @param indices The indices of the entities.
   */
  removeEntities(indices: readonly number[]): void
  /**
   * Puts entities back into the DLF list, at the index each of them takes.
   *
   * @param insertions The entities and their places.
   */
  insertEntities(insertions: readonly EntityInsertion[]): void
  /**
   * The player of the level: the eye of the spawn, and the way it faces.
   *
   * @remarks
   * It is the `player` of the DLF header (see the `playerSpawn` module), and a step of the spawn writes it.
   */
  readonly player: {
    readonly position: ArxVector3
    readonly orientation: ArxRotation
  }
}
