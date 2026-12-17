import type { ArxInteractiveObject, ArxLight, ArxPolygon } from 'arx-convert/types'

/**
 * A group of the current level: faces, lights, entities and the spawn of the player.
 *
 * @remarks
 * The faces are the **polygons** of the level, not their indices: a step that takes faces out (or puts them back) moves
 * the indices, and a group has to go with the faces it was made of. The lights and the entities are the **objects** of
 * their lists for the same reason (their edits and their undo keep the objects, see the delete commands and
 * `ArxMap.setLights`). The indices are the form of the storage, so a group is resolved into objects when the level opens
 * and written back as indices when it is saved.
 *
 * A thing is in **one** group at most (the room is the same kind of lock). A group that lost a member is still a group:
 * the member stays here (an undo of the delete brings the same object back), and the count the widget shows is the
 * members that are still in the level.
 */
export type FaceGroup = {
  /**
   * The id of the group inside its level.
   */
  readonly id: number
  /**
   * The name the author gave the group; an empty text means the default of the id.
   */
  readonly name: string
  /**
   * The polygons of the group.
   */
  readonly faces: ReadonlySet<ArxPolygon>
  /**
   * The lights of the group.
   */
  readonly lights: ReadonlySet<ArxLight>
  /**
   * The entities of the group.
   */
  readonly entities: ReadonlySet<ArxInteractiveObject>
  /**
   * Whether the group holds the spawn of the player.
   */
  readonly spawn: boolean
  /**
   * Whether the mesh draws the faces of the group.
   *
   * @remarks
   * A hidden group is a view state, not an edit: its faces stay in the level, and the mesh leaves them out (the picking
   * can not reach them, and the export skips them). The eye of the row toggles it. The lights and the entities of a
   * group stay in the level and in the export: their hiding is a follow-up (TODO 469).
   */
  readonly visible: boolean
}

/**
 * The members of a group that are still in the level.
 */
export type PresentGroupMembers = {
  readonly faces: ReadonlySet<ArxPolygon>
  readonly lights: ReadonlySet<ArxLight>
  readonly entities: ReadonlySet<ArxInteractiveObject>
  readonly spawn: boolean
}

/**
 * One row of the group inspector: a group and how many of its members are in the level.
 */
export type FaceGroupRow = {
  readonly id: number
  readonly name: string
  /**
   * What the row shows: the name of the group, or the default of the id.
   */
  readonly label: string
  /**
   * How many faces of the group are still in the level.
   */
  readonly faceCount: number
  /**
   * How many lights of the group are still in the level.
   */
  readonly lightCount: number
  /**
   * How many entities of the group are still in the level.
   */
  readonly entityCount: number
  /**
   * Whether the spawn of the player is in the level and in the group.
   */
  readonly spawn: boolean
  /**
   * Whether the group is drawn: the eye of the row shows it.
   */
  readonly visible: boolean
}
