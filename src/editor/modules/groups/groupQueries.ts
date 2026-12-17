import type { ArxInteractiveObject, ArxLight, ArxPolygon } from 'arx-convert/types'
import type { ArxMap } from '../../../generator/ArxMap.ts'
import { levelStore } from '../level/edit/levelStore.ts'
import { selectionStore, type SelectionItem } from '../selection/selectionStore.ts'
import { indexMapOf, presentMembers } from './groupDerived.ts'
import { activeFaceGroups } from './groupState.ts'
import type { FaceGroup } from './groupTypes.ts'

/**
 * The members of a group, by their index in the lists of the level.
 */
export type GroupMemberIndices = {
  readonly faces: readonly number[]
  readonly lights: readonly number[]
  readonly entities: readonly number[]
  readonly spawn: boolean
}

/**
 * The index of every object of a list of the level, by the object.
 *
 * @param items The objects of the list.
 *
 * @returns The indices by the objects.
 */
function indicesOfObjectsOf<T>(items: readonly T[]): Map<T, number> {
  const indices = new Map<T, number>()

  for (const [index, item] of items.entries()) {
    indices.set(item, index)
  }

  return indices
}

/**
 * The indices of the objects of a level, by their kind.
 */
type MemberIndices = {
  readonly faces: ReadonlyMap<ArxPolygon, number>
  readonly lights: ReadonlyMap<ArxLight, number>
  readonly entities: ReadonlyMap<ArxInteractiveObject, number>
}

/**
 * The index of every member of a level, by its object.
 *
 * @param map The level to read.
 *
 * @returns The index maps of the faces, the lights and the entities.
 */
function memberIndicesOf(map: ArxMap): MemberIndices {
  return {
    entities: indicesOfObjectsOf(map.entities),
    faces: indexMapOf(map),
    lights: indicesOfObjectsOf(map.lights),
  }
}

/**
 * The indices of the members of a group that are still in the level.
 *
 * @param group The group to read.
 * @param indices The index maps of the level.
 *
 * @returns The indices of the present members, sorted by their place in the level.
 */
function presentMemberIndicesOfGroup(group: FaceGroup, indices: MemberIndices): GroupMemberIndices {
  const faces: number[] = []
  const lights: number[] = []
  const entities: number[] = []

  for (const member of group.faces) {
    const index = indices.faces.get(member)

    if (index !== undefined) {
      faces.push(index)
    }
  }

  for (const member of group.lights) {
    const index = indices.lights.get(member)

    if (index !== undefined) {
      lights.push(index)
    }
  }

  for (const member of group.entities) {
    const index = indices.entities.get(member)

    if (index !== undefined) {
      entities.push(index)
    }
  }

  return {
    entities: entities.toSorted((one, other) => {
      return one - other
    }),
    faces: faces.toSorted((one, other) => {
      return one - other
    }),
    lights: lights.toSorted((one, other) => {
      return one - other
    }),
    spawn: group.spawn,
  }
}

/**
 * The group the face of the open level belongs to.
 *
 * @remarks
 * A face is in one group at most (the groups are a partition of the faces the author locked, see
 * {@link createGroupFromSelection} and the load): the first group that holds it is the one. The faces of the level are
 * polygons in memory, so the search is a walk of the groups and a set lookup in each.
 *
 * @param index The face, by its index in the level.
 *
 * @returns The group, or `undefined` when the face is free (or the level is not open).
 */
export function faceGroupOfFace(index: number): FaceGroup | undefined {
  const map = levelStore.map.value

  if (map === undefined) {
    return undefined
  }

  const polygon = map.polygons[index]

  if (polygon === undefined) {
    return undefined
  }

  return activeFaceGroups.value.find((group) => {
    return group.faces.has(polygon)
  })
}

/**
 * The group the light of the open level belongs to.
 *
 * @param index The light, by its index in the level.
 *
 * @returns The group, or `undefined` when the light is free (or the level is not open).
 */
export function faceGroupOfLight(index: number): FaceGroup | undefined {
  const map = levelStore.map.value

  if (map === undefined) {
    return undefined
  }

  const light = map.lights[index]

  if (light === undefined) {
    return undefined
  }

  return activeFaceGroups.value.find((group) => {
    return group.lights.has(light)
  })
}

/**
 * The group the entity of the open level belongs to.
 *
 * @param index The entity, by its index in the level.
 *
 * @returns The group, or `undefined` when the entity is free (or the level is not open).
 */
export function faceGroupOfEntity(index: number): FaceGroup | undefined {
  const map = levelStore.map.value

  if (map === undefined) {
    return undefined
  }

  const entity = map.entities[index]

  if (entity === undefined) {
    return undefined
  }

  return activeFaceGroups.value.find((group) => {
    return group.entities.has(entity)
  })
}

/**
 * The group the spawn of the open level belongs to.
 *
 * @returns The group, or `undefined` when the spawn is free (or the level is not open).
 */
export function faceGroupOfSpawn(): FaceGroup | undefined {
  if (levelStore.map.value === undefined) {
    return undefined
  }

  return activeFaceGroups.value.find((group) => {
    return group.spawn
  })
}

/**
 * The group a selection item belongs to.
 *
 * @param item The item to read.
 *
 * @returns The group, or `undefined` when the item is free.
 */
function groupOfItem(item: SelectionItem): FaceGroup | undefined {
  if (item.kind === 'face') {
    return faceGroupOfFace(item.index)
  }

  if (item.kind === 'light') {
    return faceGroupOfLight(item.index)
  }

  if (item.kind === 'entity') {
    return faceGroupOfEntity(item.index)
  }

  return faceGroupOfSpawn()
}

/**
 * The group the selection is exactly, when it is one.
 *
 * @remarks
 * The lock of the groups: a selection that is a whole group (every member of it that is in the level, and nothing else)
 * is the group. The faces are polygons in memory, the lights and the entities are objects of their lists, so the check
 * builds the selected objects of every kind and compares them with the present members of every group.
 *
 * @returns The group the selection is, or `undefined`.
 */
export function groupOfSelection(): FaceGroup | undefined {
  const map = levelStore.map.value
  const selection = selectionStore

  if (map === undefined || selection.count.value === 0) {
    return undefined
  }

  const selectedFaces = new Set<ArxPolygon>()

  for (const index of selection.faces.value) {
    const polygon = map.polygons[index]

    if (polygon === undefined) {
      return undefined
    }

    selectedFaces.add(polygon)
  }

  const selectedLights = new Set<ArxLight>()

  for (const index of selection.lights.value) {
    const light = map.lights[index]

    if (light === undefined) {
      return undefined
    }

    selectedLights.add(light)
  }

  const selectedEntities = new Set<ArxInteractiveObject>()

  for (const index of selection.entities.value) {
    const entity = map.entities[index]

    if (entity === undefined) {
      return undefined
    }

    selectedEntities.add(entity)
  }

  const present = presentMembers.value
  const selectedSpawn = selection.spawn.value

  return activeFaceGroups.value.find((group) => {
    let presentFaces = 0
    let presentLights = 0
    let presentEntities = 0

    for (const member of group.faces) {
      if (!present.faces.has(member)) {
        continue
      }

      if (!selectedFaces.has(member)) {
        return false
      }

      presentFaces = presentFaces + 1
    }

    for (const member of group.lights) {
      if (!present.lights.has(member)) {
        continue
      }

      if (!selectedLights.has(member)) {
        return false
      }

      presentLights = presentLights + 1
    }

    for (const member of group.entities) {
      if (!present.entities.has(member)) {
        continue
      }

      if (!selectedEntities.has(member)) {
        return false
      }

      presentEntities = presentEntities + 1
    }

    if (presentFaces !== selectedFaces.size) {
      return false
    }

    if (presentLights !== selectedLights.size) {
      return false
    }

    if (presentEntities !== selectedEntities.size) {
      return false
    }

    return (group.spawn && present.spawn) === selectedSpawn
  })
}

/**
 * The faces of a set, with the faces of the groups they belong to.
 *
 * @remarks
 * A group is a unit: a gesture that touches one of its faces touches the whole group. The pick of a click, the pencil of
 * the walkable view and the fill of a double click all go through this, so a locked face never arrives alone in the
 * selection.
 *
 * @param indices The faces of the gesture.
 *
 * @returns The faces and their groups, in the order of the level, without repeats.
 */
export function faceIndicesWithGroupsOf(indices: Iterable<number>): number[] {
  const map = levelStore.map.value
  const faces = new Set<number>()
  let indexOf: Map<ArxPolygon, number> | undefined

  if (map !== undefined) {
    indexOf = indexMapOf(map)
  }

  for (const index of indices) {
    faces.add(index)

    const group = faceGroupOfFace(index)

    if (group === undefined || indexOf === undefined) {
      continue
    }

    for (const member of group.faces) {
      const memberIndex = indexOf.get(member)

      if (memberIndex !== undefined) {
        faces.add(memberIndex)
      }
    }
  }

  return [...faces].toSorted((one, other) => {
    return one - other
  })
}

/**
 * The indices of the members of a group of the open level.
 *
 * @param group The group to read.
 *
 * @returns The present indices of its members, or empty lists when the level is gone.
 */
export function groupMemberIndicesOf(group: FaceGroup): GroupMemberIndices {
  const map = levelStore.map.value

  if (map === undefined) {
    return { entities: [], faces: [], lights: [], spawn: false }
  }

  return presentMemberIndicesOfGroup(group, memberIndicesOf(map))
}

/**
 * The selection items of a group of the open level.
 *
 * @param groupId The group whose items the selection wants.
 *
 * @returns The members that are in the level, faces first and the spawn last; empty when the group or the level is gone.
 */
export function selectionItemsOfGroup(groupId: number): SelectionItem[] {
  const map = levelStore.map.value
  const group = activeFaceGroups.value.find((candidate) => {
    return candidate.id === groupId
  })

  if (map === undefined || group === undefined) {
    return []
  }

  const indices = presentMemberIndicesOfGroup(group, memberIndicesOf(map))
  const items: SelectionItem[] = [
    ...indices.faces.map((index): SelectionItem => {
      return { index, kind: 'face' }
    }),
    ...indices.lights.map((index): SelectionItem => {
      return { index, kind: 'light' }
    }),
    ...indices.entities.map((index): SelectionItem => {
      return { index, kind: 'entity' }
    }),
  ]

  if (indices.spawn) {
    return [...items, { index: 0, kind: 'spawn' }]
  }

  return items
}

/**
 * The items of a set, with every member of the groups they belong to.
 *
 * @remarks
 * A group is a unit: a pick or a fill that touches one member takes the whole group, of every kind. The result is in the
 * order of the selection store: faces, lights, entities, then the spawn.
 *
 * @param items The items of the gesture.
 *
 * @returns The items and their groups, without repeats.
 */
export function selectionItemsWithGroupsOf(items: readonly SelectionItem[]): SelectionItem[] {
  const map = levelStore.map.value

  if (map === undefined) {
    return [...items]
  }

  const indices = memberIndicesOf(map)
  const faces = new Set<number>()
  const lights = new Set<number>()
  const entities = new Set<number>()
  let spawn = false

  function add(item: SelectionItem): void {
    if (item.kind === 'face') {
      faces.add(item.index)

      return
    }

    if (item.kind === 'light') {
      lights.add(item.index)

      return
    }

    if (item.kind === 'entity') {
      entities.add(item.index)

      return
    }

    spawn = true
  }

  function addGroup(group: FaceGroup | undefined): void {
    if (group === undefined) {
      return
    }

    const members = presentMemberIndicesOfGroup(group, indices)

    for (const index of members.faces) {
      faces.add(index)
    }

    for (const index of members.lights) {
      lights.add(index)
    }

    for (const index of members.entities) {
      entities.add(index)
    }

    if (members.spawn) {
      spawn = true
    }
  }

  for (const item of items) {
    add(item)
    addGroup(groupOfItem(item))
  }

  const result: SelectionItem[] = [
    ...[...faces]
      .toSorted((one, other) => {
        return one - other
      })
      .map((index): SelectionItem => {
        return { index, kind: 'face' }
      }),
    ...[...lights]
      .toSorted((one, other) => {
        return one - other
      })
      .map((index): SelectionItem => {
        return { index, kind: 'light' }
      }),
    ...[...entities]
      .toSorted((one, other) => {
        return one - other
      })
      .map((index): SelectionItem => {
        return { index, kind: 'entity' }
      }),
  ]

  if (spawn) {
    return [...result, { index: 0, kind: 'spawn' }]
  }

  return result
}

/**
 * The indices of the faces of a group of the open level.
 *
 * @param groupId The group whose faces the selection wants.
 *
 * @returns The indices, in the order of the level; an empty list when the group or the level is gone.
 */
export function faceIndicesOfGroup(groupId: number): number[] {
  const group = activeFaceGroups.value.find((candidate) => {
    return candidate.id === groupId
  })

  if (group === undefined) {
    return []
  }

  return [...groupMemberIndicesOf(group).faces]
}

/**
 * The name a copy of a group takes: the name of the source, the word `copy` and the first free number.
 *
 * @remarks
 * The owner's rule (2026-12-04): the copy of a group is named `eredeti nev copy 1`, and the next copy `copy 2`, so the
 * author reads the copies beside the group they came from. A group without a name stays without one: the default of its
 * id is what the list shows.
 *
 * @param name The name of the copied group.
 *
 * @returns The name the new group takes.
 */
export function nextCopyNameOfGroup(name: string): string {
  const prefix = `${name} copy `
  let next = 1

  for (const group of activeFaceGroups.value) {
    if (!group.name.startsWith(prefix)) {
      continue
    }

    const number = group.name.slice(prefix.length)

    // a name that goes on with something else is not a copy of this group: `pillars copies` is its own name
    if (!/^\d+$/u.test(number)) {
      continue
    }

    next = Math.max(next, Number.parseInt(number, 10) + 1)
  }

  return `${prefix}${next}`
}
