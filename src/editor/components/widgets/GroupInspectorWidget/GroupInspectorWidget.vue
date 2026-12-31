<script setup lang="ts">
import { ChevronDown, Pencil, Plus, Power, ScanSearch, Trash2 } from 'lucide-vue-next'
import { computed, onBeforeUnmount, shallowRef, useTemplateRef, watch } from 'vue'
import {
  createGroupFromSelection,
  deleteFaceGroups,
  renameFaceGroup,
  setFaceGroupVisibility,
} from '../../../modules/groups/groupCommands.ts'
import { faceGroupRows } from '../../../modules/groups/groupDerived.ts'
import { hoveredFaceGroup, renamingFaceGroup } from '../../../modules/groups/groupHighlight.ts'
import { groupMemberIndicesOf, selectionItemsOfGroup } from '../../../modules/groups/groupQueries.ts'
import { pickFaceGroup, selectedGroups } from '../../../modules/groups/groupSelection.ts'
import { activeFaceGroups, groupsOnAnotherVersion } from '../../../modules/groups/groupState.ts'
import type { FaceGroupRow } from '../../../modules/groups/groupTypes.ts'
import { levelStore } from '../../../modules/level/edit/levelStore.ts'
import { t } from '../../../modules/i18n/i18n.ts'
import { currentMapId } from '../../../modules/level/source/maps.ts'
import { selectionStore } from '../../../modules/selection/selectionStore.ts'
import IconButton from '../../IconButton.vue'
import RowActionButton from '../../RowActionButton.vue'
import WidgetHeading from '../../WidgetHeading.vue'
import { cameraStore } from '../camera/cameraStore.ts'
import InlineNameInput from '../shared/InlineNameInput.vue'
import { useDelayedRowClick } from '../shared/useDelayedClick.ts'
import { useInlineRename } from '../shared/useInlineRename.ts'
import {
  faceGroupJumpPoseOf,
  groupCountLabelOf,
  groupExtentOf,
  groupMemberPartsOf,
  type GroupMemberPart,
} from './groupInspector.ts'

const props = defineProps<{
  readonly label: string
}>()

/**
 * The groups of the level on the screen.
 */
const rows = computed<readonly FaceGroupRow[]>(() => {
  return faceGroupRows.value
})

/**
 * How many items are selected: the input of the button that makes a group.
 */
const selected = computed<number>(() => {
  return selectionStore.count.value
})

/**
 * Whether the selection holds a face, a light or an entity, the kinds a group can hold.
 */
const hasGroupableItem = computed<boolean>(() => {
  return (
    selectionStore.faces.value.size > 0 ||
    selectionStore.lights.value.size > 0 ||
    selectionStore.entities.value.size > 0
  )
})

/**
 * Whether the selection holds a member of a group: a group is a lock, so the add button can not make a new one of it.
 */
const hasLockedSelection = computed<boolean>(() => {
  return selectedGroups.value.size > 0
})

/**
 * Whether the add button can make a group of the selection.
 */
const canCreateGroup = computed<boolean>(() => {
  return hasGroupableItem.value && !hasLockedSelection.value
})

/**
 * The tooltip of the add button: what the next click does, and why it can do nothing.
 *
 * @remarks
 * A button with no selection has no group to make, so its tooltip says why it is off; a selection names the key that
 * makes the group without the pointer (2026-12-17, the owner). A selection that holds a group is locked, and the spawn
 * is not a member of a group.
 */
const groupAddTooltip = computed<string>(() => {
  if (selected.value === 0) {
    return t('groups.addTooltipNothing')
  }

  if (hasLockedSelection.value) {
    return t('groups.addTooltipLocked')
  }

  if (!hasGroupableItem.value) {
    return t('groups.addTooltipNoGroupable')
  }

  return t('groups.addTooltipReady')
})

/**
 * What the line above the list says about the selection.
 */
const selectionLabel = computed<string>(() => {
  if (selected.value === 0) {
    return t('groups.noSelection')
  }

  return t('groups.selected', { count: selected.value })
})

/**
 * The groups whose element breakdown is open.
 *
 * @remarks
 * The fold is a view state of the list, not a part of the level: a map switch closes every row. Every group folds, the
 * count line of the row shows the total and the fold lists the kinds one by one (2026-12-17, the owner).
 */
const expanded = shallowRef<ReadonlySet<number>>(new Set())

/**
 * Tells whether the breakdown of a row is open.
 *
 * @param row The row to read.
 *
 * @returns True when the row folds its elements out.
 */
function isExpandedOf(row: FaceGroupRow): boolean {
  return expanded.value.has(row.id)
}

/**
 * Folds or unfolds the element breakdown of a row.
 *
 * @param row The row to toggle.
 */
function toggleExpandedOf(row: FaceGroupRow): void {
  const next = new Set(expanded.value)

  if (next.has(row.id)) {
    next.delete(row.id)
  } else {
    next.add(row.id)
  }

  expanded.value = next
}

/**
 * The elements of a row, as the fold lists them.
 *
 * @param row The row to read.
 *
 * @returns The present kinds, one line each.
 */
function memberPartsOf(row: FaceGroupRow): readonly GroupMemberPart[] {
  return groupMemberPartsOf(row)
}

watch(currentMapId, () => {
  expanded.value = new Set()
})

/**
 * The rename of a group in its row.
 *
 * @remarks
 * The ids are the ids of the level on the screen, which is the only level the widget lists. The view paints the group
 * while the name is typed (TODO 376), and the row keeps its label when the field closes without a new name.
 */
const { renaming, draft, startRename, commitRename, cancelRename } = useInlineRename({
  valueOf: (id) => {
    return (
      rows.value.find((row) => {
        return row.id === id
      })?.label ?? ''
    )
  },
  highlightOf: (id) => {
    renamingFaceGroup.value = id
  },
  commitOf: (id, value) => {
    const group = rows.value.find((row) => {
      return row.id === id
    })

    if (group === undefined || value === group.label) {
      return
    }

    renameFaceGroup(currentMapId.value, group.id, value)
  },
})

const rowClick = useDelayedRowClick()

/**
 * The list of the groups, so a click in it can take the focus (the `Delete` of the inspector acts on the picked rows).
 */
const list = useTemplateRef<HTMLUListElement>('groupList')

/**
 * Puts the focus into the list, so the next `Delete` belongs to the groups.
 */
function focusList(): void {
  list.value?.focus()
}

/**
 * Makes a group of the selected faces.
 */
function createGroup(): void {
  createGroupFromSelection()
}

/**
 * Picks a group: its faces arrive in the selection, with the modifiers of the click.
 *
 * @param row The group of the row.
 * @param event The click.
 */
function pick(row: FaceGroupRow, event: MouseEvent): void {
  pickFaceGroup(row.id, event)
}

/**
 * Waits a little before picking, so the double click that opens the rename does not pick the group.
 *
 * @param row The group of the row.
 * @param event The click of the row, with the modifiers of the selection.
 */
function pickAfterClick(row: FaceGroupRow, event: MouseEvent): void {
  if (event.detail > 1) {
    return
  }

  rowClick.schedule(row.id, () => {
    pick(row, event)
  })
}

/**
 * Opens the name field and drops a pending click of the row.
 *
 * @param id The group to rename.
 */
function startRenameFromRow(id: number): void {
  rowClick.cancel(id)
  startRename(id)
}

/**
 * Previews the group of a row in the view, or clears the preview of the list.
 *
 * @param id The id of the group under the pointer, or `undefined` when the pointer left the list.
 */
function hoverFaceGroup(id: number | undefined): void {
  hoveredFaceGroup.value = id
}

onBeforeUnmount(() => {
  // a widget that goes takes its previews with it: a stale hover would paint a group no row points at
  hoveredFaceGroup.value = undefined
  renamingFaceGroup.value = undefined
})

/**
 * Goes to a group: the camera steps back from its box, and the faces arrive in the selection.
 *
 * @remarks
 * The jump is the way to find a group the author can not see on the views: the distance follows the size of the box
 * (a few faces are looked at from close), and the selection marks what the camera went to. The light selection goes,
 * the way a pick of the faces takes it away.
 *
 * @param row The group to go to.
 */
function jumpTo(row: FaceGroupRow): void {
  const pose = cameraStore.pose.value
  const map = levelStore.map.value

  if (pose === undefined || map === undefined) {
    return
  }

  const group = activeFaceGroups.value.find((candidate) => {
    return candidate.id === row.id
  })

  if (group === undefined) {
    return
  }

  const extent = groupExtentOf(map, groupMemberIndicesOf(group))

  if (extent === undefined) {
    return
  }

  selectionStore.selectMany(selectionItemsOfGroup(row.id), 'replace')
  cameraStore.moveCamera(faceGroupJumpPoseOf(pose, extent))
}

/**
 * Shows or hides the faces of a group.
 *
 * @param row The group to show or hide.
 */
function toggleVisibility(row: FaceGroupRow): void {
  setFaceGroupVisibility(currentMapId.value, row.id, !row.visible)
}

/**
 * The text of the tooltip of the visibility of a group.
 *
 * @remarks
 * A hidden group is not only out of the view: the export writes the level without its faces, so the switch is a power
 * and the tooltip says what the archive carries (2026-11-27, the owner: the switch of an export setting is the power).
 *
 * @param row The group the switch stands on.
 *
 * @returns What the next click does, and what the export carries.
 */
function visibilityTooltip(row: FaceGroupRow): string {
  if (row.visible) {
    return t('groups.visibilityHide')
  }

  return t('groups.visibilityShow')
}

/**
 * Takes a group out of its level.
 *
 * @param row The group to take out.
 */
function removeGroup(row: FaceGroupRow): void {
  deleteFaceGroups(currentMapId.value, [row.id])
}

/**
 * The tooltip of the trash of a row: the delete, and the key that ungroups the same group.
 *
 * @param row The group of the row.
 *
 * @returns What the next click does, and the other way to take the group apart.
 */
function deleteTooltipOf(row: FaceGroupRow): string {
  return t('groups.deleteTooltip', { name: row.label })
}
</script>

<template>
  <div class="GroupInspectorWidget">
    <WidgetHeading :label="props.label">
      <template #actions>
        <span class="total">{{ t('groups.total', { count: rows.length }) }}</span>
        <IconButton
          class="group-add"
          :label="t('groups.add')"
          :tooltip="groupAddTooltip"
          :disabled="!canCreateGroup"
          @click="createGroup"
        >
          <Plus :size="14" />
        </IconButton>
      </template>
    </WidgetHeading>
    <p class="selection">{{ selectionLabel }}</p>
    <p v-if="groupsOnAnotherVersion" class="version-note" role="status">
      {{ t('groups.otherVersion') }}
    </p>
    <ul ref="groupList" class="groups" tabindex="0" @pointerdown="focusList">
      <li
        v-for="row in rows"
        :key="row.id"
        class="group"
        :class="{ 'is-selected': selectedGroups.has(row.id), 'is-open': isExpandedOf(row) }"
        @mouseenter="hoverFaceGroup(row.id)"
        @mouseleave="hoverFaceGroup(undefined)"
      >
        <div class="line" @click="pickAfterClick(row, $event)" @dblclick="startRenameFromRow(row.id)">
          <RowActionButton
            :label="row.visible ? t('groups.hide', { name: row.label }) : t('groups.show', { name: row.label })"
            :tooltip="visibilityTooltip(row)"
            :pressed="row.visible"
            @click.stop="toggleVisibility(row)"
            @dblclick.stop
          >
            <Power :size="14" />
          </RowActionButton>
          <RowActionButton
            class="group-expand"
            :label="
              isExpandedOf(row)
                ? t('groups.hideElementsOf', { name: row.label })
                : t('groups.showElementsOf', { name: row.label })
            "
            :aria-expanded="isExpandedOf(row)"
            @click.stop="toggleExpandedOf(row)"
            @dblclick.stop
          >
            <ChevronDown :size="14" class="chevron" :class="{ 'is-open': isExpandedOf(row) }" />
          </RowActionButton>
          <InlineNameInput
            v-if="renaming === row.id"
            v-model="draft"
            :placeholder="row.label"
            :label="t('groups.nameOf', { name: row.label })"
            @commit="commitRename"
            @cancel="cancelRename"
          />
          <span v-else class="name" v-tooltip="row.label">{{ row.label }}</span>
          <span class="count">{{ groupCountLabelOf(row) }}</span>
          <RowActionButton
            :label="t('groups.jumpTo', { name: row.label })"
            muted
            @click.stop="jumpTo(row)"
            @dblclick.stop
          >
            <ScanSearch :size="14" />
          </RowActionButton>
          <RowActionButton
            :label="t('groups.renameOf', { name: row.label })"
            muted
            @click.stop="startRenameFromRow(row.id)"
            @dblclick.stop
          >
            <Pencil :size="14" />
          </RowActionButton>
          <RowActionButton
            :label="t('groups.deleteOf', { name: row.label })"
            :tooltip="deleteTooltipOf(row)"
            muted
            danger
            @click.stop="removeGroup(row)"
          >
            <Trash2 :size="14" />
          </RowActionButton>
        </div>
        <ul v-if="isExpandedOf(row)" class="member-list">
          <li v-for="part in memberPartsOf(row)" :key="part.kind">{{ part.label }}</li>
        </ul>
      </li>
    </ul>
  </div>
</template>

<style scoped lang="scss">
@use '../../../palette' as *;

// The groups of the faces, under the name of the level they belong to: the open level first, the levels of the storage
// after it. The list is the part that scrolls, the selection line and the heading stay where they are.
.GroupInspectorWidget {
  display: flex;
  flex-direction: column;
  gap: 6px;

  height: 100%;
  padding: 0 8px 8px;
  font-size: 13px;
}

// the button of the heading: the frame and the size of the eye of the room inspector
// the note of a level whose groups belong to another version of its file: the list under it is empty, and the note says
// where the groups went
.version-note {
  margin: 0;
  padding: 0 6px;
  color: $text-muted;
  font-size: 12px;
  line-height: 1.35;
}

// what the selection is: the input of the button above
.selection {
  margin: 0;
  padding: 0 6px;
  overflow: hidden;
  color: $text-muted;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.groups {
  flex: 1;
  min-height: 0;
  margin: 0;
  padding: 0 10px 0 0;
  overflow-y: auto;
  list-style: none;

  // the rows are a list to click, not text to copy; the focus of the list is what the Delete of the inspector reads, and
  // a mouse click does not need a ring for it
  user-select: none;

  &:focus-visible {
    outline: 1px solid $interactive;
    outline-offset: 2px;
  }
}

// the header of a section: the name of the level, the way the header of the editor writes it (`Blank: Flat Plane`), so
// the two read the same and the author knows which level the groups under it belong to
.group {
  display: flex;
  flex-direction: column;
  color: $text-muted;

  &.is-selected {
    color: $text;
  }
}

// the line of a row: the stripe of the even rows, the wash of the pointer and the accent of the picked group, the way the
// other inspectors paint their rows
.line {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 3px 6px;
  cursor: pointer;
}

.group:nth-child(even) > .line {
  background: rgba($text-strong, 0.03);
}

// an unselected row takes the wash of the pointer on its header; an open row keeps it there while the fold is open,
// even when the pointer stands on the breakdown. The breakdown itself stays clear
.group:not(.is-selected) > .line:hover,
.group.is-open:not(.is-selected) > .line {
  background: $surface-panel;
}

.group.is-selected > .line {
  background: rgba($accent, 0.15);
}

.chevron {
  transition: transform 120ms ease;

  &.is-open {
    transform: rotate(180deg);
  }
}

// the breakdown of a group of more kinds: the kinds under the name, one line each
.member-list {
  margin: 0;
  padding: 0 6px 4px 62px;
  color: $text-subtle;
  font-size: 12px;
  line-height: 1.4;
  list-style: none;
}

// the eye of the row: orange while the group is drawn, a crossed eye while its faces are out of the mesh
.name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.count {
  color: $text-subtle;
  font-size: 12px;
  white-space: nowrap;
}

// the pencil of a row: a rename without the double click, quiet until the row is under the pointer
// the trash of a row: quiet until the row is under the pointer, then the color of a delete
</style>
