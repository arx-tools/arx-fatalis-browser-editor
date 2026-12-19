import type { ArxPolygon } from 'arx-convert/types'
import { computed, type ComputedRef } from 'vue'
import { levelRevision } from '../level/edit/editing.ts'
import { levelStore } from '../level/edit/levelStore.ts'
import { selectionModeOf, selectionStore, type SelectionModifiers } from '../selection/selectionStore.ts'
import { presentMembers } from './groupDerived.ts'
import { hoveredFaceGroup, hoveredViewGroup } from './groupHighlight.ts'
import {
  faceGroupOfEntity,
  faceGroupOfLight,
  groupMemberIndicesOf,
  groupOfSelection,
  selectionItemsOfGroup,
  type GroupMemberIndices,
} from './groupQueries.ts'
import { activeFaceGroups } from './groupState.ts'

/**
 * Reads the selected members of a level that are still present in it.
 *
 * @param indices The numbers of the selected objects.
 * @param items The members of the level.
 * @param present The members that are still in the level.
 *
 * @returns The selected members that are present.
 */
function selectedMembersOf<T>(indices: ReadonlySet<number>, items: readonly T[], present: ReadonlySet<T>): Set<T> {
  const selected = new Set<T>()

  for (const index of indices) {
    const item = items[index]

    if (item !== undefined && present.has(item)) {
      selected.add(item)
    }
  }

  return selected
}

/**
 * Tells whether a group holds a selected member.
 *
 * @param members The members of the group.
 * @param selected The selected members.
 *
 * @returns True when the group has at least one selected member.
 */
function hasSelectedMemberOf<T>(members: ReadonlySet<T>, selected: ReadonlySet<T>): boolean {
  for (const member of members) {
    if (selected.has(member)) {
      return true
    }
  }

  return false
}

/**
 * The groups of the open level that hold a selected member.
 *
 * @remarks
 * The pick of the list is not a state of its own: it is the selection read back, the way the room inspector does it. A
 * group lights when any of its present members is selected (a face, a light or an entity), and a group whose
 * every member is gone lights only when its members are selected, which is never.
 */
export const selectedGroups: ComputedRef<ReadonlySet<number>> = computed(() => {
  const map = levelStore.map.value
  const selection = selectionStore
  const present = presentMembers.value
  const ids = new Set<number>()

  if (map === undefined || selection.count.value === 0) {
    return ids
  }

  const selectedFaces = selectedMembersOf(selection.faces.value, map.polygons, present.faces)
  const selectedLights = selectedMembersOf(selection.lights.value, map.lights, present.lights)
  const selectedEntities = selectedMembersOf(selection.entities.value, map.entities, present.entities)

  for (const group of activeFaceGroups.value) {
    if (
      hasSelectedMemberOf(group.faces, selectedFaces) ||
      hasSelectedMemberOf(group.lights, selectedLights) ||
      hasSelectedMemberOf(group.entities, selectedEntities)
    ) {
      ids.add(group.id)
    }
  }

  return ids
})

/**
 * The selected lights that belong to a group: the ring of the group reads red instead of the yellow of a free pick.
 */
export const selectedGroupLights: ComputedRef<ReadonlySet<number>> = computed(() => {
  // the lists of the level are not reactive: the revision says that a light went or came
  if (levelRevision.value < 0) {
    return new Set<number>()
  }

  const ids = new Set<number>()

  for (const index of selectionStore.lights.value) {
    if (faceGroupOfLight(index) !== undefined) {
      ids.add(index)
    }
  }

  return ids
})

/**
 * The selected entities that belong to a group: the outline of the group reads red instead of the yellow of a free pick.
 */
export const selectedGroupEntities: ComputedRef<ReadonlySet<number>> = computed(() => {
  // the lists of the level are not reactive: the revision says that an entity went or came
  if (levelRevision.value < 0) {
    return new Set<number>()
  }

  const ids = new Set<number>()

  for (const index of selectionStore.entities.value) {
    if (faceGroupOfEntity(index) !== undefined) {
      ids.add(index)
    }
  }

  return ids
})

/**
 * The members of the group the pointer is on, either through the crosshair of the walkable view or through a row of the
 * group inspector list.
 *
 * @remarks
 * The list hover keeps its own ref ({@link hoveredFaceGroup}) and not the view group ({@link hoveredViewGroup}): the
 * frame loop of the view writes the view group on every frame it draws, and it would wipe out the list hover after one
 * frame. The list hover wins when the crosshair has no group; the two never stand on the same pointer.
 */
export const hoveredViewGroupMembers: ComputedRef<GroupMemberIndices | undefined> = computed(() => {
  // the lists of the level are not reactive: the revision says that a member went or came
  if (levelRevision.value < 0) {
    return undefined
  }

  const id = hoveredViewGroup.value ?? hoveredFaceGroup.value

  if (id === undefined) {
    return undefined
  }

  const group = activeFaceGroups.value.find((candidate) => {
    return candidate.id === id
  })

  if (group === undefined) {
    return undefined
  }

  return groupMemberIndicesOf(group)
})

/**
 * The faces of the groups the selection holds a member of.
 *
 * @remarks
 * The fill of the views paints these red: a group is a lock, and the mark of its faces says it is one unit
 * (2026-11-18, the owner). The walkable view and the fixed views read the same set, so a group reads the same way on the
 * views.
 */
export const selectedGroupPolygons: ComputedRef<ReadonlySet<ArxPolygon>> = computed(() => {
  const members = new Set<ArxPolygon>()

  if (selectedGroups.value.size === 0) {
    return members
  }

  for (const group of activeFaceGroups.value) {
    if (!selectedGroups.value.has(group.id)) {
      continue
    }

    for (const member of group.faces) {
      members.add(member)
    }
  }

  return members
})

/**
 * The selected faces of the enabled groups, which the view outlines in red.
 *
 * @remarks
 * A group has the red outline of the selected lights and entities, but a face of it has no outline while it is only
 * filled: the group outline is the red contour of the selected faces, and it stands only while the group is enabled and
 * not under the pointer. A hovered group already reads green (the crosshair or the row of the list), so its red outline
 * would double the mark. The faces are filtered by the live polygons of the level, and the selected faces of a hidden
 * group stay out: its faces are off the view (2026-12-17, the owner).
 */
export const selectedGroupFaceOutlines: ComputedRef<ReadonlySet<ArxPolygon>> = computed(() => {
  const map = levelStore.map.value
  const outlines = new Set<ArxPolygon>()

  if (map === undefined || selectedGroups.value.size === 0 || selectionStore.faces.value.size === 0) {
    return outlines
  }

  const selectedFaces = new Set<ArxPolygon>()

  for (const index of selectionStore.faces.value) {
    const polygon = map.polygons[index]

    if (polygon !== undefined) {
      selectedFaces.add(polygon)
    }
  }

  const hovered = hoveredViewGroup.value ?? hoveredFaceGroup.value

  for (const group of activeFaceGroups.value) {
    if (!group.visible || group.id === hovered || !selectedGroups.value.has(group.id)) {
      continue
    }

    for (const member of group.faces) {
      if (selectedFaces.has(member)) {
        outlines.add(member)
      }
    }
  }

  return outlines
})

/**
 * Reads the predicate of a fill: is this face in one of the picked groups.
 *
 * @param polygons The faces of the groups the selection holds a member of.
 *
 * @returns A function the view's fill asks for every face it paints.
 */
export function inGroupOf(polygons: ReadonlySet<ArxPolygon>): (polygon: ArxPolygon) => boolean {
  return (polygon: ArxPolygon): boolean => {
    return polygons.has(polygon)
  }
}

/**
 * Picks a group: selects its members, or clears the selection when the picked group is the whole selection.
 *
 * @remarks
 * The three modes are the ones of the walkable view and the room inspector: a plain click replaces the selection, `Shift`
 * adds the members of the group, `Ctrl`/`Meta` takes them away. The pick is the selection, so the rows that light are the
 * groups the selection holds a member of.
 *
 * @param groupId The group to pick.
 * @param event The click, whose modifiers decide what the group does with the selection.
 */
export function pickFaceGroup(groupId: number, event: SelectionModifiers): void {
  const mode = selectionModeOf(event)

  if (mode === 'replace' && groupOfSelection()?.id === groupId) {
    selectionStore.clear()

    return
  }

  selectionStore.selectMany(selectionItemsOfGroup(groupId), mode)
}
