import type { ArxInteractiveObject, ArxLight, ArxPolygon } from 'arx-convert/types'
import { computed, type ComputedRef } from 'vue'
import { levelRevision } from '../level/edit/editing.ts'
import { levelStore } from '../level/edit/levelStore.ts'
import { selectionModeOf, selectionStore, type SelectionModifiers } from '../selection/selectionStore.ts'
import { presentMembers } from './groupDerived.ts'
import { hoveredViewGroup } from './groupHighlight.ts'
import {
  faceGroupOfEntity,
  faceGroupOfLight,
  faceGroupOfSpawn,
  groupMemberIndicesOf,
  groupOfSelection,
  selectionItemsOfGroup,
  type GroupMemberIndices,
} from './groupQueries.ts'
import { activeFaceGroups } from './groupState.ts'

/**
 * The groups of the open level that hold a selected member.
 *
 * @remarks
 * The pick of the list is not a state of its own: it is the selection read back, the way the room inspector does it. A
 * group lights when any of its present members is selected (a face, a light, an entity or the spawn), and a group whose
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

  const selectedFaces = new Set<ArxPolygon>()

  for (const index of selection.faces.value) {
    const polygon = map.polygons[index]

    if (polygon !== undefined && present.faces.has(polygon)) {
      selectedFaces.add(polygon)
    }
  }

  const selectedLights = new Set<ArxLight>()

  for (const index of selection.lights.value) {
    const light = map.lights[index]

    if (light !== undefined && present.lights.has(light)) {
      selectedLights.add(light)
    }
  }

  const selectedEntities = new Set<ArxInteractiveObject>()

  for (const index of selection.entities.value) {
    const entity = map.entities[index]

    if (entity !== undefined && present.entities.has(entity)) {
      selectedEntities.add(entity)
    }
  }

  const selectedSpawn = selection.spawn.value

  for (const group of activeFaceGroups.value) {
    for (const member of group.faces) {
      if (selectedFaces.has(member)) {
        ids.add(group.id)

        break
      }
    }

    if (ids.has(group.id)) {
      continue
    }

    for (const member of group.lights) {
      if (selectedLights.has(member)) {
        ids.add(group.id)

        break
      }
    }

    if (ids.has(group.id)) {
      continue
    }

    for (const member of group.entities) {
      if (selectedEntities.has(member)) {
        ids.add(group.id)

        break
      }
    }

    if (selectedSpawn && group.spawn) {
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
 * Whether the selected spawn belongs to a group: its outline reads red instead of the yellow of a free pick.
 */
export const selectedGroupSpawn: ComputedRef<boolean> = computed(() => {
  return selectionStore.spawn.value && faceGroupOfSpawn() !== undefined
})

/**
 * The members of the group the crosshair of the walkable view is on, when it is on one.
 */
export const hoveredViewGroupMembers: ComputedRef<GroupMemberIndices | undefined> = computed(() => {
  // the lists of the level are not reactive: the revision says that a member went or came
  if (levelRevision.value < 0) {
    return undefined
  }

  const id = hoveredViewGroup.value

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
