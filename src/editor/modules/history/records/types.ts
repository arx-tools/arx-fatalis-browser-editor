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
import type { CsgOperation } from '../../../../generator/csg/csg.ts'
import type { FaceUv } from '../../../../generator/arxMap/uvs.ts'
import type { PolygonInsertion } from '../../../../generator/arxMap/removal.ts'
import type { PolygonTurn } from '../../../../generator/arxMap/transforms.ts'
import type { FoldMark } from '../../editorText/foldBlocks.ts'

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
 * The step that takes faces out of the level.
 */
export type DeleteFacesRecord = {
  readonly version: number
  readonly kind: 'deleteFaces'
  /**
   * The faces the step takes out, by their index in the level.
   *
   * @remarks
   * The indices are the ones of the moment the step was made, and a replay walks the steps in the same order from
   * the same level, so it finds the same faces: that is why the polygons themselves are not in the record (a level
   * of 70 000 polygons would be megabytes, a list of indices is a few hundred bytes).
   */
  readonly faces: readonly number[]
}

/**
 * The step that replaces two closed volumes of the level with the result of a CSG operation.
 *
 * @remarks
 * The step takes the source faces out and appends the result at the end of the level, the way a paste or an import
 * does. The polygons and colors of the result travel in the record, because they are new: the CSG library builds
 * them when the step is made, and no index of the level names them before they are appended. The operation is kept for
 * the caption of the step, and the source faces are the ones the step removes.
 */
export type CsgFacesRecord = {
  readonly version: number
  readonly kind: 'csgFaces'
  /**
   * The operation that made the result.
   */
  readonly operation: CsgOperation
  /**
   * The faces of the two volumes that the step takes out, by their index in the level.
   */
  readonly faces: readonly number[]
  /**
   * The faces the operation appends to the end of the level.
   */
  readonly polygons: readonly ArxPolygon[]
  /**
   * The colors of the corners of the new faces, three or four per face.
   */
  readonly colors: readonly ArxColor[]
}

/**
 * The step that pastes the faces of the clipboard into the level.
 */
export type PasteFacesRecord = {
  readonly version: number
  readonly kind: 'pasteFaces'
  /**
   * The faces to put at the end of the level, as the clipboard holds them.
   *
   * @remarks
   * The polygons are in the record, unlike the delete, which writes only the indices: the clipboard may hold faces of
   * another level, and then no index of this level names them. The command copies them again before it puts them in,
   * so a later edit of the pasted faces does not reach the record (or the clipboard).
   */
  readonly polygons: readonly ArxPolygon[]
  /**
   * The colors of the corners, in the order of the polygons: three or four per face.
   *
   * @remarks
   * The pasted faces get their own colors (a block appended to the palette), so a light rebake can move them with the
   * faces. The field is optional: a record written before the colors existed reads its colors from the palette of the
   * level, at the indices the polygons name.
   */
  readonly colors?: readonly ArxColor[]
  /**
   * The lights the paste puts at the end of the LLF, as the clipboard holds them.
   *
   * @remarks
   * The clipboard is one for the whole editor: a copy takes the faces, the lights and the entities of the selection, and
   * a paste puts all of them in, in **one** step, so a `Ctrl+V` is one undo (TODO 372). The field is optional: a record
   * written before the lights travelled in it holds no light.
   */
  readonly lights?: readonly ArxLight[]
  /**
   * The entities the paste puts at the end of the DLF list, in the order of the clipboard.
   */
  readonly entities?: readonly ArxInteractiveObject[]
  /**
   * The texture containers the paste adds to the level.
   *
   * @remarks
   * A cross-level paste maps the textures of the clipboard by name: the ones the level has are used by their own id, and
   * the missing ones are added with a new id. The polygons already name those ids; this list holds the containers to
   * add, so the undo can take them out and the redo can put them back. A same-level paste holds none.
   */
  readonly textures?: readonly TextureReference[]
  /**
   * The files the paste adds to the assets of the level.
   *
   * @remarks
   * A copied entity brings its model, its main and instance scripts and the textures of its model when they are not in
   * the target level (TODO 463). The record holds their bytes in base64, so the undo can take them out and a reload can
   * replay the step with the files again.
   */
  readonly assets?: readonly PasteAsset[]
}

/**
 * A file the paste adds to the assets of the level.
 */
export type PasteAsset = {
  /**
   * The path of the file inside the data directory, in lower case.
   */
  readonly path: string
  /**
   * The bytes of the file, in base64.
   */
  readonly base64: string
}

/**
 * The texture a face draws with after a step of {@link SetTextureRecord}.
 */
export type TextureReference = {
  readonly id: number
  /**
   * The name of the texture, relative to `graph/obj3d/textures`.
   *
   * @remarks
   * The record carries it, so a replay can add the container with the name the step used: an id alone would say nothing
   * about what the face draws with, and the level a step is replayed on may not have it.
   */
  readonly name: string
}

/**
 * The step that paints faces with a texture.
 */
export type SetTextureRecord = {
  readonly version: number
  readonly kind: 'setTexture'
  /**
   * The faces the step paints, by their index in the level, sorted.
   */
  readonly faces: readonly number[]
  /**
   * The container every face had before the step, in the order of {@link SetTextureRecord.faces}.
   */
  readonly from: readonly number[]
  /**
   * The container the faces take.
   */
  readonly to: TextureReference
  /**
   * Whether the step added the container of {@link SetTextureRecord.to} to the level.
   *
   * @remarks
   * The undo takes it out again, so a texture painted on a level that did not have it leaves nothing behind. A step
   * whose container the level already had does not touch the list.
   */
  readonly added: boolean
}

/**
 * The step that changes the flags of faces.
 */
export type SetFlagsRecord = {
  readonly version: number
  readonly kind: 'setFlags'
  /**
   * The faces the step changes, by their index in the level, sorted.
   */
  readonly faces: readonly number[]
  /**
   * The flags of every face before the step, in the order of {@link SetFlagsRecord.faces}.
   */
  readonly before: readonly number[]
  /**
   * The flags of every face after the step, in the order of {@link SetFlagsRecord.faces}.
   */
  readonly after: readonly number[]
}

/**
 * The step that changes how faces blend with what is behind them.
 *
 * @remarks
 * The blend mode of the game is the `Transparent` bit of the flags and the `transval` of the face together, so the step
 * carries both states of both numbers.
 */
export type SetBlendRecord = {
  readonly version: number
  readonly kind: 'setBlend'
  /**
   * The faces the step changes, by their index in the level, sorted.
   */
  readonly faces: readonly number[]
  /**
   * The flags of every face before the step.
   */
  readonly beforeFlags: readonly number[]
  /**
   * The `transval` of every face before the step.
   */
  readonly beforeTransval: readonly number[]
  /**
   * The flags of every face after the step.
   */
  readonly afterFlags: readonly number[]
  /**
   * The `transval` of every face after the step.
   */
  readonly afterTransval: readonly number[]
}

/**
 * The step that merges two triangles into one quad.
 */
export type MergeTrianglesRecord = {
  readonly version: number
  readonly kind: 'mergeTriangles'
  /**
   * The two triangles, by their index in the level, sorted.
   */
  readonly faces: readonly number[]
  /**
   * The quad that takes their place.
   */
  readonly polygon: ArxPolygon
}

/**
 * The step that moves faces into a room.
 *
 * @remarks
 * The room of a face is an id of the FTS, and the step carries the ids the faces had, so the undo puts every face back
 * where it was. A face that belongs to no room takes `-1`, which is what the file says about it.
 */
export type SetRoomRecord = {
  readonly version: number
  readonly kind: 'setRoom'
  /**
   * The faces the step moves, by their index in the level, sorted.
   */
  readonly faces: readonly number[]
  /**
   * The room every face had before the step, in the order of {@link SetRoomRecord.faces}.
   */
  readonly from: readonly number[]
  /**
   * The room the faces take, or `-1` to take them out of their room.
   */
  readonly to: number
}

/**
 * The step that takes rooms out of the level.
 *
 * @remarks
 * A room is the faces that name it, so the step writes `-1` into them: the faces stay in the level, and only their room
 * goes. The portals of the room go with it (the game walks the rooms through them), and the record keeps their indices, so
 * the undo puts the rooms and the portals back together.
 */
export type DeleteRoomsRecord = {
  readonly version: number
  readonly kind: 'deleteRooms'
  /**
   * The faces of the rooms, by their index in the level, sorted.
   */
  readonly faces: readonly number[]
  /**
   * The room every face had before the step, in the order of {@link DeleteRoomsRecord.faces}.
   */
  readonly from: readonly number[]
  /**
   * The portals of the rooms, by their index in the level, sorted.
   */
  readonly portals: readonly number[]
  /**
   * The names the rooms had before the step.
   *
   * @remarks
   * A name is metadata, but the undo of a room delete has to bring it back with the room: the record carries the names
   * the step forgets, and the command writes them again on the way back.
   */
  readonly names: readonly NamedRoom[]
}

/**
 * A room and the name the author gave it.
 */
export type NamedRoom = {
  readonly room: number
  readonly name: string
}

/**
 * A group of faces, the way a metadata step writes it down.
 *
 * @remarks
 * The faces are the indices of the level the step was made on. The records of the metadata steps are not replayed on the
 * level (their store is written down on its own), so the indices are here for the note of the step and a reader, not for
 * a replay.
 */
export type FaceGroupReference = {
  /**
   * The id of the group inside its level.
   */
  readonly id: number
  /**
   * The name the author gave the group; an empty text means the default of the id.
   */
  readonly name: string
  readonly faces: readonly number[]
  /**
   * The indices of the lights of the group in the LLF, sorted.
   */
  readonly lights?: readonly number[]
  /**
   * The indices of the entities of the group in the DLF list, sorted.
   */
  readonly entities?: readonly number[]
  /**
   * Whether the group was drawn; `false` is a hidden group, and a missing value is a record of an older build.
   *
   * @remarks
   * The undo of a delete puts the group back the way it was: a hidden group comes back hidden, with its faces out of the
   * mesh again.
   */
  readonly visible?: boolean
}

/**
 * The step that renames a room.
 */
export type SetRoomNameRecord = {
  readonly version: number
  readonly kind: 'setRoomName'
  readonly room: number
  /**
   * The name the room had before the step.
   */
  readonly from: string
  /**
   * The name the room takes.
   */
  readonly to: string
}

/**
 * The step that makes a group of faces.
 */
export type CreateFaceGroupRecord = {
  readonly version: number
  readonly kind: 'createFaceGroup'
  /**
   * The group the step makes.
   */
  readonly group: FaceGroupReference
}

/**
 * The step that renames a group.
 */
export type RenameFaceGroupRecord = {
  readonly version: number
  readonly kind: 'renameFaceGroup'
  /**
   * The id of the group inside its level.
   */
  readonly groupId: number
  /**
   * The name the group had before the step.
   */
  readonly from: string
  /**
   * The name the group takes.
   */
  readonly to: string
}

/**
 * The step that takes groups out of a level.
 */
export type DeleteFaceGroupsRecord = {
  readonly version: number
  readonly kind: 'deleteFaceGroups'
  /**
   * The groups the step takes out.
   */
  readonly groups: readonly FaceGroupReference[]
}

/**
 * The step that moves the corners of faces on their texture.
 *
 * @remarks
 * A selection of faces that **share** their texture and their uv is edited together (the uv mapper allows it), so the
 * step is a list of faces and one set of corners: the corners of every face are the ones of the record, before and
 * after. A step of one face is the same shape with one index.
 */
export type SetUvRecord = {
  readonly version: number
  readonly kind: 'setUv'
  /**
   * The faces, by their index in the level.
   */
  readonly faces: readonly number[]
  /**
   * The uv of the corners before the step, in the order of the polygon.
   */
  readonly from: readonly FaceUv[]
  /**
   * The uv of the corners after it.
   */
  readonly to: readonly FaceUv[]
}

/**
 * The step that moves the corners of faces by an offset.
 *
 * @remarks
 * The delta is in the coordinates of the level (the game's), so the step replays on the polygons and the meshes follow
 * their own mirrored buffers. The drag writes the model while it runs; the step goes on the stack when the pointer is
 * let go, with the whole offset of the drag (the command applies it once, and the undo takes it back).
 */
export type TranslateFacesRecord = {
  readonly version: number
  readonly kind: 'translateFaces'
  /**
   * The faces the step moves, by their index in the level, sorted.
   */
  readonly faces: readonly number[]
  /**
   * The offset the corners take, in the coordinates of the level.
   */
  readonly delta: ArxVector3
}

/**
 * A step that turns faces around a point.
 *
 * @remarks
 * The turn is stored as the axis and the angle of it, the way the game writes a rotation: the step applies it, and the
 * undo applies the same axis with the opposite angle. A turn of more than half a circle is stored as the shorter way
 * around (a quaternion has no memory of the other one), which is what a dragged ring gives anyway.
 */
export type RotateFacesRecord = {
  readonly version: number
  readonly kind: 'rotateFaces'
  /**
   * The faces the step turns, by their index in the level, sorted.
   */
  readonly faces: readonly number[]
  /**
   * The point they turn around, in the coordinates of the level.
   */
  readonly pivot: ArxVector3
  /**
   * The axis of the turn, in the coordinates of the level (a unit vector).
   */
  readonly axis: ArxVector3
  /**
   * The angle of the turn, in radians, in the 0..π range of the shortest way of the axis.
   */
  readonly angle: number
}

/**
 * A step that scales faces around a point.
 *
 * @remarks
 * The factors of the scale are stored with the point it scales around: the step applies them, and the undo applies their
 * inverse (a factor is never zero, see `MIN_SCALE_FACTOR` of `ArxMap`), so the record needs no second state.
 */
export type ScaleFacesRecord = {
  readonly version: number
  readonly kind: 'scaleFaces'
  /**
   * The faces the step scales, by their index in the level, sorted.
   */
  readonly faces: readonly number[]
  /**
   * The point they scale around, in the coordinates of the level.
   */
  readonly pivot: ArxVector3
  /**
   * How far the corners move along the three axes, around 1.
   */
  readonly scale: ArxVector3
}

/**
 * One light of a step: the light before the edit and the light after it.
 *
 * @remarks
 * The light editor writes the fields of a light on the draft as the author drags, so the step that goes on the stack
 * holds the two **snapshots** of the light, not the movement: the same shape replays on the load, and the undo puts the
 * file's light back. A light is a plain object of numbers and three vectors, so the two are JSON.
 */
export type SetLightEdit = {
  /**
   * The light, by its index in the LLF.
   */
  readonly index: number
  /**
   * The light before the step.
   */
  readonly before: ArxLight
  /**
   * The light after it.
   */
  readonly after: ArxLight
}

/**
 * The step that writes one or more lights of the level.
 *
 * @remarks
 * The selection of the light editor may hold more than one light, and they are edited together in one step (only when
 * every editable field matches, see `lightSelectionOf`). The three lists are aligned: the index, the light before it and
 * the light after it at the same place. The fields are the whole light, so the step does not have to know which of them
 * the author touched.
 */
export type SetLightRecord = {
  readonly version: number
  readonly kind: 'setLight'
  /**
   * The lights, by their index in the LLF, sorted.
   */
  readonly indices: readonly number[]
  /**
   * The lights before the step, in the order of {@link indices}.
   */
  readonly before: readonly ArxLight[]
  /**
   * The lights after it, in the same order.
   */
  readonly after: readonly ArxLight[]
}

/**
 * A change of a light the step writes, as the command and the level speak it.
 */
export type LightChange = {
  /**
   * The light, by its index in the LLF.
   */
  readonly index: number
  /**
   * The light it takes.
   */
  readonly light: ArxLight
}

/**
 * A light the level puts back into the LLF, at the place it was taken from.
 */
export type LightInsertion = {
  /**
   * The index the light takes in the LLF.
   */
  readonly index: number
  /**
   * The light itself, as it was before it was taken out.
   */
  readonly light: ArxLight
}

/**
 * The step that takes lights out of the level.
 *
 * @remarks
 * A light has no identifier of its own, so its place in the LLF is its name: the record keeps the indices together with
 * the **lights themselves**, because the undo has to put the same light back at the same place, and the light after the
 * removal is no longer in the list. The two lists are aligned, and the indices are sorted, so the same selection gives
 * the same record whatever order the store held it in.
 */
export type DeleteLightsRecord = {
  readonly version: number
  readonly kind: 'deleteLights'
  /**
   * The indices of the lights in the LLF, sorted.
   */
  readonly indices: readonly number[]
  /**
   * The lights the step takes out, in the order of {@link indices}.
   */
  readonly lights: readonly ArxLight[]
}

/**
 * An entity the level puts back into the DLF, at the place it was taken from.
 */
export type EntityInsertion = {
  /**
   * The index the entity takes in the DLF list.
   */
  readonly index: number
  /**
   * The entity itself, as it was before it was taken out.
   */
  readonly entity: ArxInteractiveObject
}

/**
 * The step that takes interactive objects out of the level.
 *
 * @remarks
 * An entity has an identifier, but two of them can share it, so its place in the DLF list is what tells them apart: the
 * record keeps the indices together with the **entities themselves**, because the undo has to put the same entity back at
 * the same place, and the list after the removal no longer has it. The two lists are aligned, and the indices are sorted.
 */
export type DeleteEntitiesRecord = {
  readonly version: number
  readonly kind: 'deleteEntities'
  /**
   * The indices of the entities in the DLF list, sorted.
   */
  readonly indices: readonly number[]
  /**
   * The entities the step takes out, in the order of {@link indices}.
   */
  readonly entities: readonly ArxInteractiveObject[]
}

/**
 * One entity of a step: the place before the edit and the place after it.
 *
 * @remarks
 * The entity editor writes the place of the entity on the draft as the author drops it, so the step that goes on the
 * stack holds the two **places**, not the movement: the same shape replays on the load, and the undo puts the place of
 * the file back.
 */
export type EntityPositionEdit = {
  /**
   * The entity, by its index in the DLF.
   */
  readonly index: number
  /**
   * The place before the step.
   */
  readonly before: ArxVector3
  /**
   * The place after it.
   */
  readonly after: ArxVector3
}

/**
 * The step that puts a mesh of the generator into the level.
 *
 * @remarks
 * An imported mesh is a list of polygons of its own (see `modules/level/import/objPolygons.ts`), and the step holds them
 * the way a paste does: the polygons travel in the record, because nothing of the level names them. The texture is the
 * one container the faces draw with (the missing one of the level, unless the level already has it), and the step adds
 * it when it was not there: the undo takes the container, the colors and the faces away together.
 *
 * The `room` of a face is on the polygon itself: an import makes a room of its own (see `ImportObj.vue`), and the export
 * writes it like any other.
 */
export type ImportMeshRecord = {
  readonly version: number
  readonly kind: 'importMesh'
  /**
   * The faces to put at the end of the level, with their room and their container.
   */
  readonly polygons: readonly ArxPolygon[]
  /**
   * The colors of the corners, in the order of the polygons: three or four per face.
   */
  readonly colors?: readonly ArxColor[]
  /**
   * The container the faces draw with.
   */
  readonly texture: TextureReference
  /**
   * Whether the step adds the container to the level (the level had no container with that name).
   */
  readonly addedTexture: boolean
  /**
   * The containers the materials of the imported file use, when it brought more than one.
   *
   * @remarks
   * The old field of the single container stays for the records written before the MTL import: a record with this list
   * adds every container of it that was not in the level, and takes them away on the undo.
   */
  readonly textures?: readonly ImportMeshTexture[]
}

/**
 * A texture container an import uses.
 */
export type ImportMeshTexture = {
  /**
   * The container the face of the material draws with.
   */
  readonly texture: TextureReference
  /**
   * Whether the step adds the container to the level.
   */
  readonly addedTexture: boolean
}

/**
 * The step that moves entities of the level.
 *
 * @remarks
 * The entity editor writes the place of an entity (today the drop to the floor, later a transform), and the step keeps
 * the two places: the undo puts the one of the press back. The place is the local space of the level, the one the DLF
 * keeps (see `playerSpawn`), and the three lists are aligned the way the ones of {@link SetLightRecord} are: a step of
 * several entities writes them together, the indices sorted.
 */
export type SetEntityPositionRecord = {
  readonly version: number
  readonly kind: 'setEntityPosition'
  /**
   * The entities, by their index in the DLF, sorted.
   */
  readonly indices: readonly number[]
  /**
   * The places before the step, in the order of {@link indices}.
   */
  readonly before: readonly ArxVector3[]
  /**
   * The places after it, in the same order.
   */
  readonly after: readonly ArxVector3[]
}

/**
 * A change of the place of an entity, as the command and the level speak it.
 */
export type EntityPositionChange = {
  /**
   * The entity, by its index in the DLF.
   */
  readonly index: number
  /**
   * The place it takes.
   */
  readonly position: ArxVector3
}

/**
 * The pose of an entity: where it stands, and the angles the game turns its model by.
 */
export type EntityTransformSnapshot = {
  /**
   * The place of the entity, in the game's coordinates.
   */
  readonly position: ArxVector3
  /**
   * The angles of the entity, in degrees.
   */
  readonly orientation: ArxRotation
}

/**
 * The step that moves and turns an entity.
 *
 * @remarks
 * The two halves are two poses: the gizmo writes the level on every frame of a drag, and the step holds the pose of the
 * press and the one of the release, so the undo puts the place and the angles back together (2026-11-30, the owner).
 */
export type SetEntityTransformRecord = {
  readonly version: number
  readonly kind: 'setEntityTransform'
  /**
   * The entities, by their index in the DLF, sorted.
   */
  readonly indices: readonly number[]
  /**
   * The poses before the step, in the order of {@link indices}.
   */
  readonly before: readonly EntityTransformSnapshot[]
  /**
   * The poses after it, in the same order.
   */
  readonly after: readonly EntityTransformSnapshot[]
}

/**
 * A change of the pose of an entity, as the command and the level speak it.
 */
export type EntityTransformChange = {
  /**
   * The entity, by its index in the DLF.
   */
  readonly index: number
  /**
   * The place it takes.
   */
  readonly position: ArxVector3
  /**
   * The angles it takes, in degrees.
   */
  readonly orientation: ArxRotation
}

/**
 * The spawn of a player, the way a step copies it.
 *
 * @remarks
 * It is the shape of the `PlayerSpawn` of the level module: the feet of the player and the yaw it faces, so a step read
 * back from the storage does not have to know the module.
 */
export type SpawnSnapshot = {
  /**
   * Where the feet of the player stand, in the game's coordinates.
   */
  readonly position: ArxVector3
  /**
   * The way the player faces, in degrees, around the Y axis of the game.
   */
  readonly yaw: number
}

/**
 * The step that moves the spawn of the player.
 *
 * @remarks
 * The spawn is the `player` of the DLF header, so the step keeps the whole pose: the undo puts the place and the yaw
 * back together, the way the keep of a light does.
 */
export type SetSpawnRecord = {
  readonly version: number
  readonly kind: 'setSpawn'
  /**
   * The spawn before the step.
   */
  readonly before: SpawnSnapshot
  /**
   * The spawn after it.
   */
  readonly after: SpawnSnapshot
}

/**
 * The step that moves and turns entities and the spawn of the player together.
 *
 * @remarks
 * The spawn is a pick of the same gizmo as the entities when the author added it with Shift, so the step holds both
 * halves: the entities with their two poses, and the spawn with its two snapshots. One undo or redo moves the whole
 * group, the way one drag did (2026-12-16, the owner).
 */
export type SetEntityAndSpawnTransformRecord = {
  readonly version: number
  readonly kind: 'setEntityAndSpawnTransform'
  /**
   * The entities, by their index in the DLF, sorted.
   */
  readonly indices: readonly number[]
  /**
   * The poses of the entities before the step, in the order of {@link indices}.
   */
  readonly before: readonly EntityTransformSnapshot[]
  /**
   * The poses of the entities after it, in the same order.
   */
  readonly after: readonly EntityTransformSnapshot[]
  /**
   * The spawn before the step.
   */
  readonly spawnBefore: SpawnSnapshot
  /**
   * The spawn after it.
   */
  readonly spawnAfter: SpawnSnapshot
}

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
  | MergeTrianglesRecord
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
 * The step that changes the source of the `.rooms` editor.
 *
 * @remarks
 * The step is metadata: the level is rebuilt from the source, and the source is the one the draft of the editor keeps,
 * so the step is not replayed on a load. It **is** written down with the steps of the level, beside them: a load that
 * comes back to a level puts the source steps on the stack again, and the undo and the redo of an author survive it
 * (2026-12-12, the owner: the steps of the source were lost on a reload).
 *
 * The step keeps the **change**, not the two texts: a source of thousands of lines written into every step would fill
 * the storage of the browser in a few edits (the depth of the history is a hundred steps). The change is the piece the
 * two texts differ in, which is a word for a keystroke and the whole page for a paste.
 */
export type RoomsSourceRecord = {
  readonly version: number
  readonly kind: 'roomsSource'
  /**
   * The offset both texts share up to, from the start of the source.
   */
  readonly at: number
  /**
   * The text the step takes out of the source, at {@link RoomsSourceRecord.at}.
   */
  readonly removed: string
  /**
   * The text the step puts into the source, at {@link RoomsSourceRecord.at}.
   */
  readonly inserted: string
  /**
   * The place of the caret in the source after the step, as an offset from the start of the text.
   *
   * @remarks
   * The undo and the redo of the step put the caret on the place of the change, so a large source shows where the edit
   * was (TODO 425). The revert puts it on {@link RoomsSourceRecord.at}, which is the start of the change.
   */
  readonly cursor: number
  /**
   * The folds of the source before the step, when the step recorded them.
   *
   * @remarks
   * The fold is a view state of the source, and the host stores it beside the caret so an undo or a redo of a batch of
   * steps puts back the folds of the step it lands on. A record of an older build has no folds, and then the field
   * keeps the folds it maps through the change.
   */
  readonly foldsBefore?: readonly FoldMark[]
  /**
   * The folds of the source after the step, when the step recorded them.
   */
  readonly foldsAfter?: readonly FoldMark[]
}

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

/**
 * The face and the container it has before a paint, the way a step writes it down.
 */
export type FaceTextureChange = {
  readonly index: number
  /**
   * The id of the container the face draws with now.
   */
  readonly from: number
}
