import type { ArxPolygon } from 'arx-convert/types'
import { computed, shallowRef, type ComputedRef, type ShallowRef } from 'vue'
import { levelStore } from '../level/edit/levelStore.ts'
import { indexMapOf } from './groupDerived.ts'
import { activeFaceGroups } from './groupState.ts'

/**
 * The group the pointer of the author is on, in the list of the groups.
 *
 * @remarks
 * The list is one window onto the level, and the 3D view is the other: a row under the pointer previews its group in the
 * view, with the faint red of the fill (2026-12-04, the owner, TODO 377) and, since 2026-12-17, the green outline of
 * the faces, the lights and the entities. The value is the id of the group, and the module is a singleton for the same
 * reason as the groups: the two widgets are separate Vue apps.
 */
export const hoveredFaceGroup: ShallowRef<number | undefined> = shallowRef(undefined)

/**
 * The group whose name is being typed, while the field of its row is open.
 *
 * @remarks
 * A row being renamed reads in the view the way the picked group does: its faces take the red of the fill while the name
 * is typed, so the author reads the group the name belongs to (TODO 376).
 */
export const renamingFaceGroup: ShallowRef<number | undefined> = shallowRef(undefined)

/**
 * The group the crosshair of the walkable view is on, through any of its members.
 *
 * @remarks
 * The face, the light and the entity under the crosshair all name the group they belong to, so the green outline of
 * the hover goes around the whole group: the faces, the lights and the entities together (the owner, 2026-12-17,
 * TODO 379). The list hover of the group inspector is kept apart in {@link hoveredFaceGroup}: the frame loop of the
 * view writes this ref on every frame it draws, so the list's hover would last one frame only. The group members that
 * read the hover in the view take either ref.
 */
export const hoveredViewGroup: ShallowRef<number | undefined> = shallowRef(undefined)

/**
 * How a group of the list reads on the fill of the views.
 */
export type GroupPreview = 'hover' | 'rename'

/**
 * The faces of the level the list previews, with how each of them reads.
 *
 * @remarks
 * The hover is the faint red, and the rename the red of the picked group; a group that is both hovered and renamed reads
 * as the rename. Only the faces the level still has are in the map: a group keeps the polygons it was made of (the undo
 * of a delete brings them back), and the ones the level does not draw are not painted (TODO 376, 377).
 */
export const groupPreviewPolygons: ComputedRef<ReadonlyMap<ArxPolygon, GroupPreview>> = computed(() => {
  const previews = new Map<ArxPolygon, GroupPreview>()
  const map = levelStore.map.value
  const hovered = hoveredFaceGroup.value
  const renaming = renamingFaceGroup.value

  if (map === undefined || (hovered === undefined && renaming === undefined)) {
    return previews
  }

  const indexOf = indexMapOf(map)

  for (const group of activeFaceGroups.value) {
    let preview: GroupPreview | undefined

    if (group.id === renaming) {
      preview = 'rename'
    } else if (group.id === hovered) {
      preview = 'hover'
    }

    if (preview === undefined) {
      continue
    }

    for (const member of group.faces) {
      if (!indexOf.has(member)) {
        continue
      }

      // the rename is the stronger one of the two: a face in both keeps it
      if (preview === 'rename' || !previews.has(member)) {
        previews.set(member, preview)
      }
    }
  }

  return previews
})
