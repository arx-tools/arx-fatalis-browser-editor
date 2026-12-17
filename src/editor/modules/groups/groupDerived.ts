import type { ArxInteractiveObject, ArxLight, ArxPolygon } from 'arx-convert/types'
import { type ComputedRef, computed } from 'vue'
import type { ArxMap } from '../../../generator/ArxMap.ts'
import { levelStore } from '../level/edit/levelStore.ts'
import { repaintLevelView } from '../level/edit/levelTextures.ts'
import { writeBakedColors } from '../level/edit/levelTextures/bakedColors.ts'
import { MAP_GROUP_PREFIXES, mapEntryOf, mapGroups as mapEntries } from '../level/source/maps.ts'
import { selectionStore } from '../selection/selectionStore.ts'
import { activeFaceGroups, presentEntities, presentLights, presentPolygons, storedGroups } from './groupState.ts'
import type { FaceGroup, FaceGroupRow, PresentGroupMembers } from './groupTypes.ts'

/**
 * The polygons the hidden groups of the level take out of the mesh.
 *
 * @param groups The groups of the level.
 *
 * @returns The polygons no visible group leaves in the view; a group that holds a face of another hidden group takes it
 * out once.
 */
function hiddenPolygonsOf(groups: readonly FaceGroup[]): Set<ArxPolygon> {
  const hidden = new Set<ArxPolygon>()

  for (const group of groups) {
    if (group.visible) {
      continue
    }

    for (const member of group.faces) {
      hidden.add(member)
    }
  }

  return hidden
}

/**
 * The groups of a level, with every member in the first group that holds it.
 *
 * @remarks
 * The groups were not a partition before 2026-11-18: an older storage, or the undo of a step, can hand over two groups
 * that hold the same face. The first group (by the order of the list) keeps it, and the same is the rule of the lights,
 * the entities and the spawn. A group whose every present member went that way is dropped, but a group that only lost
 * its members to a **delete** stays: it holds the objects the undo brings back.
 *
 * @param groups The groups of the level.
 * @param present The members of the level, so a member that is not there is not claimed.
 *
 * @returns The groups, without the overlaps.
 */
export function withoutOverlapsOf(groups: readonly FaceGroup[], present: PresentGroupMembers): FaceGroup[] {
  const claimedFaces = new Set<ArxPolygon>()
  const claimedLights = new Set<ArxLight>()
  const claimedEntities = new Set<ArxInteractiveObject>()
  let claimedSpawn = false
  const kept: FaceGroup[] = []

  for (const group of groups) {
    const faces = new Set<ArxPolygon>()
    const lights = new Set<ArxLight>()
    const entities = new Set<ArxInteractiveObject>()
    let hadPresent = false
    let hasPresent = false

    for (const member of group.faces) {
      if (!present.faces.has(member)) {
        faces.add(member)

        continue
      }

      hadPresent = true

      if (claimedFaces.has(member)) {
        continue
      }

      claimedFaces.add(member)
      faces.add(member)
      hasPresent = true
    }

    for (const member of group.lights) {
      if (!present.lights.has(member)) {
        lights.add(member)

        continue
      }

      hadPresent = true

      if (claimedLights.has(member)) {
        continue
      }

      claimedLights.add(member)
      lights.add(member)
      hasPresent = true
    }

    for (const member of group.entities) {
      if (!present.entities.has(member)) {
        entities.add(member)

        continue
      }

      hadPresent = true

      if (claimedEntities.has(member)) {
        continue
      }

      claimedEntities.add(member)
      entities.add(member)
      hasPresent = true
    }

    let { spawn } = group

    if (group.spawn && present.spawn) {
      hadPresent = true

      if (claimedSpawn) {
        spawn = false
      } else {
        claimedSpawn = true
        hasPresent = true
      }
    }

    if (hadPresent && !hasPresent) {
      continue
    }

    if (
      faces.size === group.faces.size &&
      lights.size === group.lights.size &&
      entities.size === group.entities.size &&
      spawn === group.spawn
    ) {
      kept.push(group)

      continue
    }

    kept.push({ ...group, entities, faces, lights, spawn })
  }

  return kept
}

/**
 * The name the widget shows for a group: the one the author gave it, or the default of its id.
 *
 * @param group The group to name.
 *
 * @returns The label of its row.
 */
function displayNameOf(group: FaceGroup): string {
  if (group.name === '') {
    return `group ${group.id.toString()}`
  }

  return group.name
}

/**
 * The name of a level, the way the header writes it: `Arx: Level 8`, `Blank: Flat Plane`.
 *
 * @remarks
 * The level of the screen is named from the list of the maps, so a rename of the list shows here too; a level that is not
 * in the list any more (the zip of a previous session) keeps the title the storage wrote down.
 *
 * @param id The value of the map.
 *
 * @returns The title of the section of that level.
 */
export function titleOfMap(id: string): string {
  const entry = mapEntryOf(id, mapEntries.value)

  if (entry !== undefined) {
    return `${MAP_GROUP_PREFIXES[entry.group]}: ${entry.label}`
  }

  return storedGroups.value[id]?.title ?? id
}

/**
 * The members of the level on the screen, as sets, so a member is counted without a search of its list.
 *
 * @remarks
 * The spawn is always in a level: the DLF header carries it, so a group that holds it has it.
 */
export const presentMembers: ComputedRef<PresentGroupMembers> = computed(() => {
  return {
    entities: presentEntities.value,
    faces: presentPolygons.value,
    lights: presentLights.value,
    spawn: levelStore.map.value !== undefined,
  }
})

/**
 * Reads the members of the level on the screen into the present sets of the group state.
 */
export function refreshPresentMembers(): void {
  const map = levelStore.map.value

  if (map === undefined) {
    presentPolygons.value = new Set()
    presentLights.value = new Set()
    presentEntities.value = new Set()

    return
  }

  presentPolygons.value = new Set(map.polygons)
  presentLights.value = new Set(map.lights)
  presentEntities.value = new Set(map.entities)
}

/**
 * The members of a level, as sets, so a command can resolve overlaps against it.
 *
 * @param map The level to read.
 *
 * @returns The faces, the lights, the entities and the spawn of the level.
 */
export function presentMembersOf(map: ArxMap): PresentGroupMembers {
  return {
    entities: new Set(map.entities),
    faces: new Set(map.polygons),
    lights: new Set(map.lights),
    spawn: true,
  }
}

/**
 * The rows of the group inspector: the groups of the level on the screen, in the order they were made.
 *
 * @remarks
 * Only the level on the screen has rows: the groups of the other levels are the storage of those levels, and the author
 * has nothing to do with them from here (a visit to that level finds them). The counts of a row are the members of the
 * group that are still in the level.
 */
export const faceGroupRows: ComputedRef<readonly FaceGroupRow[]> = computed(() => {
  const present = presentMembers.value

  return activeFaceGroups.value.map((group) => {
    let faceCount = 0
    let lightCount = 0
    let entityCount = 0

    for (const member of group.faces) {
      if (present.faces.has(member)) {
        faceCount = faceCount + 1
      }
    }

    for (const member of group.lights) {
      if (present.lights.has(member)) {
        lightCount = lightCount + 1
      }
    }

    for (const member of group.entities) {
      if (present.entities.has(member)) {
        entityCount = entityCount + 1
      }
    }

    return {
      entityCount,
      faceCount,
      id: group.id,
      label: displayNameOf(group),
      lightCount,
      name: group.name,
      spawn: group.spawn && present.spawn,
      visible: group.visible,
    }
  })
})

/**
 * The index of every object of a list of the level, by the object.
 *
 * @param items The objects of the list.
 *
 * @returns The indices by the objects.
 */
export function objectIndexMapOf<T>(items: readonly T[]): Map<T, number> {
  const indexOf = new Map<T, number>()

  for (const [index, item] of items.entries()) {
    indexOf.set(item, index)
  }

  return indexOf
}

/**
 * The index of every polygon of the level.
 *
 * @param map The level to read.
 *
 * @returns The indices by the polygons.
 */
export function indexMapOf(map: ArxMap): Map<ArxPolygon, number> {
  const indexOf = new Map<ArxPolygon, number>()

  for (const [index, polygon] of map.polygons.entries()) {
    indexOf.set(polygon, index)
  }

  return indexOf
}

/**
 * Takes the faces of the hidden groups out of the mesh of the level on the screen, or puts them back.
 *
 * @remarks
 * The hidden state is a view of the level, not a step: the level keeps the faces, the mesh leaves them out, and the
 * export skips them. The faces a group just hid leave the selection too (a hidden face could not be picked, and the
 * gizmo would move it unseen), and the paint of the level runs again, because the geometry under it is new.
 */
export function applyHiddenPolygons(): void {
  const map = levelStore.map.value

  if (map === undefined) {
    return
  }

  const hidden = hiddenPolygonsOf(activeFaceGroups.value)

  if (!map.setHiddenPolygons(hidden)) {
    return
  }

  // a hidden face can not be picked, so it leaves the selection: the gizmo would move a face that is not on the screen
  if (hidden.size > 0 && selectionStore.faces.value.size > 0) {
    const indexOf = indexMapOf(map)
    const taken: number[] = []

    for (const polygon of hidden) {
      const index = indexOf.get(polygon)

      if (index !== undefined) {
        taken.push(index)
      }
    }

    if (taken.length > 0) {
      selectionStore.selectFaces(taken, 'remove')
    }
  }

  // the index of the mesh is the visible faces now: the renderer needs the groups of the runs again, and a level that
  // was not painted yet gets the colors of the palette anyway
  repaintLevelView()

  if (map.solidMeshes[0]?.geometry.getAttribute('color') === undefined) {
    writeBakedColors(map)
  }
}
