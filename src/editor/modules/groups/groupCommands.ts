import type { ArxInteractiveObject, ArxLight, ArxPolygon } from 'arx-convert/types'
import { type HistoryCommand, runMetadataStep } from '../history/history.ts'
import {
  createCreateFaceGroupRecord,
  createDeleteFaceGroupsRecord,
  createRenameFaceGroupRecord,
} from '../history/records/groups.ts'
import { labelOf } from '../history/records/label.ts'
import type { FaceGroupReference, HistoryRecord } from '../history/records/types.ts'
import { levelStore } from '../level/edit/levelStore.ts'
import { selectionStore, SPAWN_ITEM } from '../selection/selectionStore.ts'
import { applyGroupVisibility, presentMembersOf, withoutOverlapsOf } from './groupDerived.ts'
import { hoveredFaceGroup, renamingFaceGroup } from './groupHighlight.ts'
import { saveOpenLevel, soleVersionOf, writeGroupsOf } from './groupPersistence.ts'
import {
  faceGroupOfEntity,
  faceGroupOfFace,
  faceGroupOfLight,
  groupMemberIndicesOf,
  groupOfSelection,
} from './groupQueries.ts'
import { activeFaceGroups, groupState } from './groupState.ts'
import type { FaceGroup, PresentGroupMembers } from './groupTypes.ts'

/**
 * The members of a new group, by their index in the lists of the level.
 */
export type NewGroupMembers = {
  /**
   * The faces of the group, by their index in the level.
   */
  readonly faces?: readonly number[]
  /**
   * The lights of the group, by their index in the LLF.
   */
  readonly lights?: readonly number[]
  /**
   * The entities of the group, by their index in the DLF list.
   */
  readonly entities?: readonly number[]
}

/**
 * Sorts a list of indices and drops the repeats.
 *
 * @param indices The indices of the members of the group.
 *
 * @returns The indices for the record.
 */
function uniqueSortedIndicesOf(indices: readonly number[]): number[] {
  return [...new Set(indices)].toSorted((one, other) => {
    return one - other
  })
}

/**
 * Builds the reference of a group, as a history record writes it down.
 *
 * @param group The group to reference.
 *
 * @returns The reference, with the indices of its present members.
 */
function groupReferenceOf(group: FaceGroup): FaceGroupReference {
  const indices = groupMemberIndicesOf(group)

  return {
    entities: indices.entities,
    faces: indices.faces,
    id: group.id,
    lights: indices.lights,
    name: group.name,
    visible: group.visible,
  }
}

/**
 * Puts groups into the open level, and writes the level down.
 *
 * @remarks
 * The step of a group calls this on its two halves: a group that is there already is not added twice (a redo of a create,
 * or a revert that meets the group it would bring back).
 *
 * @param groups The groups to add.
 */
function addGroups(groups: readonly FaceGroup[]): void {
  const existing = new Set(
    activeFaceGroups.value.map((group) => {
      return group.id
    }),
  )
  const missing = groups.filter((group) => {
    return !existing.has(group.id)
  })

  if (missing.length === 0) {
    return
  }

  const map = levelStore.map.value
  let present: PresentGroupMembers = { entities: new Set(), faces: new Set(), lights: new Set() }

  if (map !== undefined) {
    present = presentMembersOf(map)
  }

  // a step that puts a group back can not take members the level grouped since: the first group keeps them
  activeFaceGroups.value = withoutOverlapsOf([...activeFaceGroups.value, ...missing], present)
  saveOpenLevel()
  applyGroupVisibility()
}

/**
 * Puts groups into the open level from their stored shape, resolving the members against the level.
 *
 * @remarks
 * The record of a metadata step keeps the members as the indices of its moment; the step resolves them when it runs,
 * which is the map the step belongs to (the undo takes the steps after it back first, so the indices are the ones of its
 * moment).
 *
 * @param references The groups, with the indices of their members.
 */
function addGroupsFromReference(references: readonly FaceGroupReference[]): void {
  const map = levelStore.map.value

  if (map === undefined) {
    return
  }

  const groups: FaceGroup[] = []

  for (const reference of references) {
    const faces = new Set<ArxPolygon>()

    for (const index of reference.faces) {
      const polygon = map.polygons[index]

      if (polygon !== undefined) {
        faces.add(polygon)
      }
    }

    const lights = new Set<ArxLight>()

    for (const index of reference.lights ?? []) {
      const light = map.lights[index]

      if (light !== undefined) {
        lights.add(light)
      }
    }

    const entities = new Set<ArxInteractiveObject>()

    for (const index of reference.entities ?? []) {
      const entity = map.entities[index]

      if (entity !== undefined) {
        entities.add(entity)
      }
    }

    groups.push({
      entities,
      faces,
      id: reference.id,
      lights,
      name: reference.name,
      visible: reference.visible ?? true,
    })
  }

  addGroups(groups)
}

/**
 * Takes groups out of the open level, and writes the level down.
 *
 * @param ids The groups to take out, by the id of the group.
 */
function removeGroups(ids: ReadonlySet<number>): void {
  activeFaceGroups.value = activeFaceGroups.value.filter((group) => {
    return !ids.has(group.id)
  })
  saveOpenLevel()
  // a group that goes takes its hiding with it: the faces it hid come back to the mesh
  applyGroupVisibility()
}

/**
 * Names a group of the open level, and writes the level down.
 *
 * @param groupId The group to name.
 * @param name The name the author typed, trimmed.
 */
function setGroupName(groupId: number, name: string): void {
  activeFaceGroups.value = activeFaceGroups.value.map((group) => {
    if (group.id !== groupId) {
      return group
    }

    return { ...group, name }
  })
  saveOpenLevel()
}

/**
 * Builds the step of a stored group record: a new group, a rename or a delete.
 *
 * @param record The stored record.
 *
 * @returns The step, or `undefined` when the record is not a group step.
 */
export function faceGroupCommandOf(record: HistoryRecord): HistoryCommand | undefined {
  if (record.kind === 'createFaceGroup') {
    return {
      label: labelOf(record),
      record,
      metadata: true,
      apply: (): void => {
        addGroupsFromReference([record.group])
      },
      revert: (): void => {
        removeGroups(new Set([record.group.id]))
      },
    }
  }

  if (record.kind === 'renameFaceGroup') {
    return {
      label: labelOf(record),
      record,
      metadata: true,
      apply: (): void => {
        setGroupName(record.groupId, record.to)
      },
      revert: (): void => {
        setGroupName(record.groupId, record.from)
      },
    }
  }

  if (record.kind === 'deleteFaceGroups') {
    return {
      label: labelOf(record),
      record,
      metadata: true,
      apply: (): void => {
        removeGroups(
          new Set(
            record.groups.map((group) => {
              return group.id
            }),
          ),
        )
      },
      revert: (): void => {
        addGroupsFromReference(record.groups)
      },
    }
  }

  return undefined
}

/**
 * Makes a group of the given members of the level.
 *
 * @remarks
 * The group takes the id after the last one of the level, and the name it is given: an empty text is the default of the
 * id, so a new group reads `group 3` without the author naming it. A member of a group is locked: a set that holds one is
 * not grouped (the owner's rule, 2026-11-18), and the copy of a group comes through here with the members the paste put
 * in, which no group holds yet (TODO 379).
 *
 * @param members The members of the group, by their index in the level.
 * @param name The name of the group, or an empty text for the default.
 *
 * @returns The id of the new group, or `undefined` when it holds no member of the level or one of them is locked.
 */
export function createGroupOf(members: NewGroupMembers, name: string): number | undefined {
  const map = levelStore.map.value

  if (map === undefined || !groupState.isLoaded) {
    return undefined
  }

  const faces = new Set<ArxPolygon>()
  const faceIndices: number[] = []

  for (const index of members.faces ?? []) {
    const polygon = map.polygons[index]

    if (polygon === undefined) {
      continue
    }

    if (faceGroupOfFace(index) !== undefined) {
      return undefined
    }

    faces.add(polygon)
    faceIndices.push(index)
  }

  const lights = new Set<ArxLight>()
  const lightIndices: number[] = []

  for (const index of members.lights ?? []) {
    const light = map.lights[index]

    if (light === undefined) {
      continue
    }

    if (faceGroupOfLight(index) !== undefined) {
      return undefined
    }

    lights.add(light)
    lightIndices.push(index)
  }

  const entities = new Set<ArxInteractiveObject>()
  const entityIndices: number[] = []

  for (const index of members.entities ?? []) {
    const entity = map.entities[index]

    if (entity === undefined) {
      continue
    }

    if (faceGroupOfEntity(index) !== undefined) {
      return undefined
    }

    entities.add(entity)
    entityIndices.push(index)
  }

  if (faces.size === 0 && lights.size === 0 && entities.size === 0) {
    return undefined
  }

  const id = groupState.nextGroupId
  groupState.nextGroupId = groupState.nextGroupId + 1

  const record = createCreateFaceGroupRecord({
    entities: uniqueSortedIndicesOf(entityIndices),
    faces: uniqueSortedIndicesOf(faceIndices),
    id,
    lights: uniqueSortedIndicesOf(lightIndices),
    name,
  })
  const command = faceGroupCommandOf(record)

  if (command !== undefined) {
    runMetadataStep(command)
  }

  return id
}

/**
 * Makes a group of the selection, with the default name.
 *
 * @remarks
 * The spawn of the player is not a member of a group. A selection that holds the spawn and other items groups the rest and
 * takes the spawn out of the selection; a selection of the spawn alone makes no group and leaves the spawn selected
 * (2026-12-17, the owner).
 *
 * @returns The id of the new group, or `undefined` when nothing of the selection can be grouped, or a member of it is
 * locked.
 */
export function createGroupFromSelection(): number | undefined {
  const id = createGroupOf(
    {
      entities: [...selectionStore.entities.value],
      faces: [...selectionStore.faces.value],
      lights: [...selectionStore.lights.value],
    },
    '',
  )

  if (id === undefined) {
    return undefined
  }

  if (selectionStore.spawn.value) {
    selectionStore.selectMany([SPAWN_ITEM], 'remove')
  }

  return id
}

/**
 * Names a group, or puts the default of its id back.
 *
 * @param mapId The level the group lives on.
 * @param groupId The group to name.
 * @param name The name the author typed; an empty text puts the default back.
 */
export function renameFaceGroup(mapId: string, groupId: number, name: string): void {
  const trimmed = name.trim()

  if (mapId === groupState.activeMapId && groupState.isLoaded) {
    const group = activeFaceGroups.value.find((candidate) => {
      return candidate.id === groupId
    })

    if (group === undefined || group.name === trimmed) {
      return
    }

    const record = createRenameFaceGroupRecord(groupId, group.name, trimmed)
    const command = faceGroupCommandOf(record)

    if (command !== undefined) {
      runMetadataStep(command)
    }

    return
  }

  const stored = soleVersionOf(mapId)

  if (stored === undefined) {
    return
  }

  const groups = stored.entry.groups.map((group) => {
    if (group.id !== groupId) {
      return group
    }

    return { ...group, name: trimmed }
  })

  writeGroupsOf(mapId, stored.fingerprint, { ...stored.entry, groups })
}

/**
 * Shows or hides the faces of a group of the level on the screen.
 *
 * @remarks
 * The eye of the row writes this, and it is a **view** of the level, not a step of the history: the faces stay in the
 * level, the mesh leaves them out (the picking can not reach them, the export skips them), and the undo of an edit does
 * not turn the view back. The storage keeps the choice with the group, so the next visit of the level finds it.
 *
 * The lights and the entities of the group follow the switch too: they leave the views and the export, and the lights
 * do not light the palette or the dynamic layer (2026-12-17, the owner).
 * A group of a level that is not open only takes the flag: there is no mesh here to take its faces out of.
 *
 * @param mapId The level the group lives on.
 * @param groupId The group to show or hide.
 * @param visible Whether the mesh draws its faces.
 */
export function setFaceGroupVisibility(mapId: string, groupId: number, visible: boolean): void {
  if (mapId === groupState.activeMapId && groupState.isLoaded) {
    const group = activeFaceGroups.value.find((candidate) => {
      return candidate.id === groupId
    })

    if (group === undefined || group.visible === visible) {
      return
    }

    activeFaceGroups.value = activeFaceGroups.value.map((candidate) => {
      if (candidate.id !== groupId) {
        return candidate
      }

      return { ...candidate, visible }
    })
    saveOpenLevel()
    applyGroupVisibility()

    return
  }

  const stored = soleVersionOf(mapId)

  if (stored === undefined) {
    return
  }

  const groups = stored.entry.groups.map((group) => {
    if (group.id !== groupId) {
      return group
    }

    return { ...group, visible }
  })

  writeGroupsOf(mapId, stored.fingerprint, { ...stored.entry, groups })
}

/**
 * Takes groups out of a level.
 *
 * @remarks
 * Only the groups go: the members they held stay in the level (and in the other groups they are in). The step is
 * metadata, so the undo brings the same groups back (the members are the ones the level holds again), and the groups of
 * a level that is not open are dropped from the storage alone.
 *
 * @param mapId The level the groups live on.
 * @param groupIds The groups to take out.
 */
export function deleteFaceGroups(mapId: string, groupIds: readonly number[]): void {
  const ids = new Set(groupIds)

  if (ids.size === 0) {
    return
  }

  if (mapId === groupState.activeMapId && groupState.isLoaded) {
    const removed = activeFaceGroups.value.filter((group) => {
      return ids.has(group.id)
    })

    if (removed.length === 0) {
      return
    }

    const record = createDeleteFaceGroupsRecord(
      removed.map((group) => {
        return groupReferenceOf(group)
      }),
    )
    const command = faceGroupCommandOf(record)

    if (command !== undefined) {
      runMetadataStep(command)

      // a row that goes under the pointer never gets its mouseleave: the hover and the rename of the removed group go
      // with it, so the view does not keep the deleted id as the list's preview
      for (const group of removed) {
        if (hoveredFaceGroup.value === group.id) {
          hoveredFaceGroup.value = undefined
        }

        if (renamingFaceGroup.value === group.id) {
          renamingFaceGroup.value = undefined
        }
      }
    }

    return
  }

  const stored = soleVersionOf(mapId)

  if (stored === undefined) {
    return
  }

  const groups = stored.entry.groups.filter((group) => {
    return !ids.has(group.id)
  })

  writeGroupsOf(mapId, stored.fingerprint, { ...stored.entry, groups })
}

/**
 * Groups the selection, or ungroups the group the selection is (the `Ctrl+G` of the editor).
 *
 * @remarks
 * The group is a lock: a selection that holds a locked member is not grouped (nothing happens), and a selection that is
 * a whole group takes the lock off (the group goes, the members stay). The rule is the owner's (2026-11-18): the same
 * key puts the selection into a group and takes it out of it.
 */
export function groupOrUngroupTheSelection(): void {
  const group = groupOfSelection()

  if (group !== undefined) {
    if (groupState.activeMapId !== undefined) {
      deleteFaceGroups(groupState.activeMapId, [group.id])
    }

    return
  }

  createGroupFromSelection()
}
