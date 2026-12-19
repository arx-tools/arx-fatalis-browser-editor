/**
 * The record types of the room and face group steps.
 */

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
