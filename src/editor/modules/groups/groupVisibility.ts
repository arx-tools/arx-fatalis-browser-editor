import type { ArxInteractiveObject, ArxLight, ArxPolygon } from 'arx-convert/types'
import { shallowRef, type ShallowRef } from 'vue'
import type { FaceGroup } from './groupTypes.ts'

/**
 * The polygons the hidden groups of the level take out of the mesh.
 *
 * @param groups The groups of the level.
 *
 * @returns The polygons no visible group leaves in the view; a group that holds a face of another hidden group takes it
 * out once.
 */
export function hiddenPolygonsOf(groups: readonly FaceGroup[]): Set<ArxPolygon> {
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
 * The lights the hidden groups of the level take out of the view and the export.
 *
 * @param groups The groups of the level.
 *
 * @returns The lights of the hidden groups, once.
 */
export function hiddenLightsOf(groups: readonly FaceGroup[]): Set<ArxLight> {
  const hidden = new Set<ArxLight>()

  for (const group of groups) {
    if (group.visible) {
      continue
    }

    for (const member of group.lights) {
      hidden.add(member)
    }
  }

  return hidden
}

/**
 * The entities the hidden groups of the level take out of the view and the export.
 *
 * @param groups The groups of the level.
 *
 * @returns The entities of the hidden groups, once.
 */
export function hiddenEntitiesOf(groups: readonly FaceGroup[]): Set<ArxInteractiveObject> {
  const hidden = new Set<ArxInteractiveObject>()

  for (const group of groups) {
    if (group.visible) {
      continue
    }

    for (const member of group.entities) {
      hidden.add(member)
    }
  }

  return hidden
}

/**
 * The number of the change of the hidden lights.
 *
 * @remarks
 * The lights are objects of the level and the map keeps the hidden set, not a reactive value: the views and the dynamic
 * light layer watch this number to follow a group that is shown or hidden.
 */
export const hiddenLightsRevision: ShallowRef<number> = shallowRef(0)

/**
 * The number of the change of the hidden entities.
 */
export const hiddenEntitiesRevision: ShallowRef<number> = shallowRef(0)
