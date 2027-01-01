<script setup lang="ts">
import { Check, Eye, EyeOff, Pencil, Trash2 } from 'lucide-vue-next'
import { computed, nextTick, onMounted, shallowRef, useTemplateRef, watch } from 'vue'
import { t } from '../../../modules/i18n/i18n.ts'
import { levelRevision } from '../../../modules/level/edit/editing.ts'
import { isExportGridVisible, logicalFacesOf } from '../../../modules/level/edit/modelFaceView.ts'
import { levelStore } from '../../../modules/level/edit/levelStore.ts'
import {
  faceCountLabelOf,
  filteredRoomRows,
  NO_ROOM,
  roomRowsOf,
  type RoomRow,
} from '../../../modules/rooms/roomList.ts'
import { deleteRooms } from '../../../modules/rooms/roomDeletion.ts'
import { createRoomWithSelection, moveSelectionToRoom } from '../../../modules/rooms/roomMapper.ts'
import {
  renameRoomAsStep,
  roomDisplayNameOf,
  roomNameOf,
  roomNamesOnAnotherVersion,
} from '../../../modules/rooms/roomNames.ts'
import { portalRevision } from '../../../modules/rooms/portalSync.ts'
import { fullySelectedRoomsOf, pickRoom, roomsOfFaces } from '../../../modules/rooms/roomSelection.ts'
import {
  clearRoomHover,
  hoveredRoom,
  hoverRoom,
  renamingRoom,
  selectedRooms,
  selectRoom,
} from '../../../modules/rooms/roomStore.ts'
import { currentRoom } from '../../../modules/rooms/roomUnderCrosshair.ts'
import { selectionModeOf, selectionStore } from '../../../modules/selection/selectionStore.ts'
import ColorSwatch from '../../ColorSwatch.vue'
import EmptyMessage from '../../EmptyMessage.vue'
import SearchField from '../../SearchField.vue'
import InspectorRow from '../../InspectorRow.vue'
import RowActionButton from '../../RowActionButton.vue'
import SectionTitle from '../../SectionTitle.vue'
import ToggleButton from '../../ToggleButton.vue'
import WidgetHeading from '../../WidgetHeading.vue'
import { isMeshVisible, isRoomColorsVisible, toggleRoomColors } from '../shared/levelDisplay.ts'
import InlineNameInput from '../shared/InlineNameInput.vue'
import { useDelayedRowClick } from '../shared/useDelayedClick.ts'
import { useInlineRename } from '../shared/useInlineRename.ts'
import { revealRowIn } from '../shared/revealRow.ts'
import { roomProblemsOf, type RoomProblem } from '../../../modules/rooms/roomProblems.ts'

const props = defineProps<{
  readonly label: string
}>()

/**
 * Whether the room map is drawn, which the eye of the title shows.
 *
 * @remarks
 * It is the same switch the key help flips with `R`: the panel does not keep a state of its own, so the two can not
 * disagree about whether the map is on.
 */
const showsRooms = computed(() => {
  return isRoomColorsVisible.value
})

/**
 * What the switch of the title says: the same words the key help uses for the row it stands for, so a reader who
 * learned one of the two reads the other.
 */
const toggleLabel = computed(() => {
  if (!isMeshVisible.value) {
    return t('rooms.meshOff')
  }

  if (showsRooms.value) {
    return t('rooms.hide')
  }

  return t('rooms.show')
})

/**
 * The tooltip of the switch: the next action, with the `R` key that does the same.
 */
const toggleTooltip = computed(() => {
  if (!isMeshVisible.value) {
    return toggleLabel.value
  }

  return t('rooms.toggleTooltip', { label: toggleLabel.value })
})

/**
 * The rooms of the level, with the color the room map paints them with.
 */
const rows = shallowRef<RoomRow[]>([])

/**
 * What the author can not see in the view: the faces without a room, and the level that is one room.
 */
const problems = shallowRef<RoomProblem[]>([])

/**
 * The problems the author has to fix, under the title of the warnings.
 */
const warnings = computed(() => {
  return problems.value.filter((problem) => {
    return problem.kind === 'warning'
  })
})

/**
 * The notes about the level, under the title of the notices.
 */
const notices = computed(() => {
  return problems.value.filter((problem) => {
    return problem.kind === 'info'
  })
})

/**
 * The rooms the selected faces are in, `-1` for a face without a room.
 *
 * @remarks
 * The selection is the input of the three moves of the panel: the label above the list says where it is, and the
 * moves act on it. The rooms are read here, so the move row and the label read the same state.
 */
const selectionRooms = shallowRef<ReadonlySet<number>>(new Set())

/**
 * What the author typed into the search field.
 *
 * @remarks
 * The search came over from the room mapper (2026-11-15, the owner: the list of the inspector is where the rooms are
 * read and renamed, so the filter is worth having there, and the mapper's list is gone with it).
 */
const query = shallowRef('')

/**
 * The list of the rooms, so a click in it can take the focus (the `Delete` of the inspector acts on the picked rows).
 */
const roomsList = useTemplateRef<HTMLUListElement>('roomList')

/**
 * The rooms the search lets through.
 */
const shown = computed(() => {
  return filteredRoomRows(rows.value, query.value)
})

/**
 * The rooms whose every face is selected, so the row can read as selected even when the view selected the room instead
 * of the list picking it.
 */
const fullySelectedRooms = computed(() => {
  const map = levelStore.map.value

  if (map === undefined) {
    return new Set<number>()
  }

  return fullySelectedRoomsOf(map, selectionStore.faces.value, !isExportGridVisible.value)
})

/**
 * The single fully selected room, when the selection fills exactly one room.
 */
const filledRoom = computed(() => {
  if (fullySelectedRooms.value.size !== 1) {
    return undefined
  }

  const [only] = fullySelectedRooms.value

  return only
})

/**
 * The room the list follows: a fully selected room wins over the room under the crosshair.
 */
const followedRoom = computed(() => {
  return filledRoom.value ?? currentRoom.value
})

/**
 * How many faces are selected.
 */
/**
 * How many faces are selected.
 */
const selected = computed(() => {
  const map = levelStore.map.value

  if (map === undefined) {
    return selectionStore.faces.value.size
  }

  const polygons = []

  for (const index of selectionStore.faces.value) {
    const polygon = map.polygons[index]

    if (polygon !== undefined) {
      polygons.push(polygon)
    }
  }

  return logicalFacesOf(map, polygons, !isExportGridVisible.value).length
})

/**
 * The rooms of the selection, without the faces that have none.
 */
const foundRooms = computed(() => {
  return [...selectionRooms.value].filter((room) => {
    return room >= 0
  })
})

/**
 * What the panel says about the rooms of the selection.
 */
const selectionLabel = computed(() => {
  if (selected.value === 0) {
    return t('rooms.noSelection')
  }

  if (foundRooms.value.length === 0) {
    return t('rooms.selectedNoRoom', { faces: selected.value })
  }

  if (foundRooms.value.length === 1) {
    return t('rooms.selectedInRoom', { faces: selected.value, room: foundRooms.value[0] })
  }

  return t('rooms.selectedInRooms', { faces: selected.value, rooms: foundRooms.value.length })
})

/**
 * The room the move writes, from the dropdown of the move row.
 *
 * @remarks
 * The three things the selection can become are one row under the list (2026-11-15, the owner: a mode hid the other
 * two): a new room, the room of the dropdown, or no room at all. The dropdown is the target of the move, so the room
 * can be picked without a mode and the other two moves stay one click away.
 */
const moveTarget = shallowRef<number | undefined>(undefined)

/**
 * What an option of the move dropdown says: the room and the name the author gave it.
 *
 * @param room The id of the room.
 *
 * @returns The text of the option.
 */
function moveLabelOf(room: number): string {
  const name = roomNameOf(room)

  if (name === undefined) {
    return t('rooms.room', { room })
  }

  return t('rooms.roomWithName', { room, name })
}

/**
 * How the list writes a room: the room id, or `no room` for the faces no room holds.
 *
 * @param room The id of the room.
 *
 * @returns The label of its row.
 */
function roomLabelOf(room: number): string {
  if (room === NO_ROOM) {
    return t('rooms.noRoom')
  }

  return t('rooms.room', { room })
}

/**
 * What the title of a row says: the name the author gave the room, or its default `room N`.
 *
 * @param room The id of the room.
 *
 * @returns The title of the row.
 */
function roomTitleOf(room: number): string {
  if (room === NO_ROOM) {
    return t('rooms.noRoom')
  }

  return roomDisplayNameOf(room)
}

/**
 * The rooms the move dropdown offers: the rooms of the level, and not the faces without a room.
 *
 * @remarks
 * The row of the faces outside every room is a pick of the list, not a room to move into: taking a face out of its room
 * is what the last button of the panel does.
 */
const moveTargets = computed(() => {
  return rows.value.filter((row) => {
    return row.room !== NO_ROOM
  })
})

/**
 * Whether the selected faces are in the room of the dropdown already.
 *
 * @remarks
 * The move would be a step of the history that writes the same room on every face, so the check stays off: the dropdown
 * makes the room of the selection a click away, and an undo step of nothing is only noise.
 */
const isAlreadyThere = computed(() => {
  return moveTarget.value !== undefined && selectionRooms.value.size === 1 && selectionRooms.value.has(moveTarget.value)
})

/**
 * Whether the move has where to go: a room in the dropdown, a selection, and not the room the faces are in already.
 */
const canMove = computed(() => {
  return moveTarget.value !== undefined && selected.value > 0 && !isAlreadyThere.value
})

/**
 * Whether the selection has a room to be taken out of.
 *
 * @remarks
 * A face without a room is already out: a selection of only such faces leaves the button off, because the step would
 * write the room the faces have (none) back (2026-11-15, the owner: the whole selection in `no room` is a disabled
 * button, not a step of nothing).
 */
const canUnset = computed(() => {
  return selected.value > 0 && foundRooms.value.length > 0
})

/**
 * What the button of the unset explains about itself.
 */
const unsetTitle = computed(() => {
  if (selected.value === 0) {
    return t('rooms.selectToUnset')
  }

  if (foundRooms.value.length === 0) {
    return t('rooms.alreadyNoRoom')
  }

  return t('rooms.unsetTooltip')
})

/**
 * What the check of the move row explains about itself.
 */
const moveTitle = computed(() => {
  if (selected.value === 0) {
    return t('rooms.selectToMove')
  }

  if (moveTarget.value === undefined) {
    return t('rooms.pickTarget')
  }

  if (isAlreadyThere.value) {
    return t('rooms.alreadyThere')
  }

  return t('rooms.moveTooltip', { room: moveTarget.value })
})

/**
 * Reads the rooms, the problems and the rooms of the selection again.
 *
 * @remarks
 * The level and its revision are the signal: a load replaces the rooms, an edit moves the faces between them. The
 * selection is watched too: the label and the moves follow it.
 */
function rebuild(): void {
  const map = levelStore.map.value

  if (map === undefined) {
    rows.value = []
    problems.value = []
    selectionRooms.value = new Set()
    moveTarget.value = undefined

    return
  }

  rows.value = roomRowsOf(map, !isExportGridVisible.value)
  problems.value = roomProblemsOf(map, !isExportGridVisible.value)
  selectionRooms.value = roomsOfFaces(map, selectionStore.faces.value)

  const picked = moveTarget.value

  if (
    picked !== undefined &&
    rows.value.every((row) => {
      return row.room !== picked
    })
  ) {
    moveTarget.value = undefined
  }
}

watch(
  [
    levelStore.map,
    levelRevision,
    portalRevision,
    (): ReadonlySet<number> => {
      return selectionStore.faces.value
    },
    (): boolean => {
      return isExportGridVisible.value
    },
  ],
  () => {
    rebuild()
  },
  { immediate: true },
)

// another selection is another set of faces: the room of the dropdown was the target of the old one (2026-11-15, the
// owner)
watch(
  () => {
    return selectionStore.faces.value
  },
  () => {
    moveTarget.value = undefined
  },
)

/**
 * Whether the pick is exactly this room.
 *
 * @param room The room the row stands for.
 *
 * @returns True when the room is the only one highlighted.
 */
function isPicked(room: number): boolean {
  return selectedRooms.value.size === 1 && selectedRooms.value.has(room)
}

/**
 * The rename of a room in its row.
 *
 * @remarks
 * A double click on a row opens the field **in the row**, so the list is renamed where it reads: the field under the
 * list is gone (2026-11-15, the owner). The click of the row waits a little; the double click of the rename cancels it,
 * so the rename gesture does not pick the room. The field starts with the name the room **has**,
 * and an unnamed one starts empty: the placeholder says what the room is, but it is not a value, so a click away does
 * not name the room `Unnamed area` (2026-11-15, the owner's catch).
 */
const { renaming, draft, startRename, commitRename, cancelRename } = useInlineRename({
  allowedOf: (room) => {
    return room !== NO_ROOM
  },
  valueOf: (room) => {
    return roomNameOf(room) ?? ''
  },
  highlightOf: (room) => {
    renamingRoom.value = room
  },
  commitOf: (room, value) => {
    if (value !== (roomNameOf(room) ?? '')) {
      renameRoomAsStep(room, value)
    }
  },
})

/**
 * Scrolls the list to the row of the room the inspector follows.
 *
 * @remarks
 * The row of the current room is washed in the list, and a fully selected room reads as selected, but a long list can
 * keep the row out of the box: the author reads the room from the readout of the view or selects it in the view, so the
 * list follows it. The scroll is on the list itself, like the reveal of a picked light and centers the row; a row the
 * search hides is left alone.
 */
async function revealFollowedRoom(): Promise<void> {
  const room = followedRoom.value

  if (room === undefined) {
    return
  }

  await nextTick()

  const list = roomsList.value

  if (list === null) {
    return
  }

  const row =
    [...list.querySelectorAll<HTMLElement>(':scope li.room')].find((candidate) => {
      return candidate.dataset.room === room.toString()
    }) ?? null

  revealRowIn(list, row)
}

watch(currentRoom, () => {
  revealFollowedRoom().catch(() => {
    // the reveal is a scroll of a widget: a box that went away takes it with it
  })
})

// a room selected whole in the view is not a pick of the list: the row still follows its own selection
watch(filledRoom, () => {
  revealFollowedRoom().catch(() => {
    // the reveal is a scroll of a widget: a box that went away takes it with it
  })
})

onMounted(() => {
  // a widget that arrives with the crosshair already in a room shows its row
  requestAnimationFrame(() => {
    revealFollowedRoom().catch(() => {
      // the reveal is a scroll of a widget: a box that went away takes it with it
    })
  })
})

const rowClick = useDelayedRowClick()

// the picked room is an id of a level: another level has other ids, so neither the pick, the hover nor the rename
// survives it (a half step left on the map would name a room of another level)
watch(levelStore.map, () => {
  selectRoom(undefined)
  clearRoomHover()
  renaming.value = undefined
  renamingRoom.value = undefined
})

/**
 * Picks a room, or clears the pick when the picked room is clicked again.
 *
 * @remarks
 * The pick is a face selection (`roomSelection.ts`): its faces arrive selected, so the same gesture that shows the room
 * is the one that makes it the working set. The room map stays as the author left it: a pick writes the selection, not
 * the switch of the map (2026-11-14, the owner overrode the earlier "the map comes on with the pick"), and a second
 * click on the same row clears the pick and the selection with it.
 *
 * `Shift` adds the room to the selection and `Ctrl`/`Meta` takes it away, the modes of the walkable view: a room
 * clicked with `Shift` while another one is picked makes the selection span both, and the rows of both light up.
 *
 * @param room The room the row stands for.
 * @param event The click, whose modifiers decide what the row does with the selection.
 */
function pick(room: number, event: MouseEvent): void {
  const mode = selectionModeOf(event)

  if (mode === 'replace' && isPicked(room) && selectionStore.count.value === selectionStore.faces.value.size) {
    pickRoom(undefined)

    return
  }

  pickRoom(room, mode)
}

/**
 * Waits a little before picking, so the double click that opens the rename does not pick the room.
 *
 * @param room The room of the row.
 * @param event The click of the row, with the modifiers of the selection.
 */
function pickAfterClick(room: number, event: MouseEvent): void {
  if (event.detail > 1) {
    return
  }

  rowClick.schedule(room, () => {
    pick(room, event)
  })
}

/**
 * Opens the name field and drops a pending click of the row.
 *
 * @param room The room to rename.
 */
function startRenameFromRow(room: number): void {
  rowClick.cancel(room)
  startRename(room)
}

/**
 * Moves the selected faces into the room of the dropdown.
 */
function moveToTarget(): void {
  const room = moveTarget.value

  if (room === undefined || !canMove.value) {
    return
  }

  moveSelectionToRoom(room)
  moveTarget.value = undefined
}

/**
 * Takes the selected faces out of their room.
 */
function removeRoom(): void {
  if (!canUnset.value) {
    return
  }

  moveSelectionToRoom(-1)
}

/**
 * Makes a new room of the selected faces.
 */
function newRoom(): void {
  createRoomWithSelection()
}

/**
 * Puts the focus into the list, so the next `Delete` belongs to the rooms.
 */
function focusList(): void {
  roomsList.value?.focus()
}

/**
 * Takes a room out of the level: its faces stay, and become faces without a room.
 *
 * @param room The room the row stands for.
 */
function removeRowRoom(room: number): void {
  deleteRooms([room])
}
</script>

<template>
  <div class="RoomInspectorWidget">
    <WidgetHeading :label="props.label">
      <template #actions>
        <span class="total">{{ t('rooms.total', { count: rows.length }) }}</span>
        <ToggleButton
          class="map-toggle"
          :pressed="showsRooms"
          :label="toggleLabel"
          :tooltip="toggleTooltip"
          :disabled="!isMeshVisible"
          @update:pressed="toggleRoomColors()"
        >
          <component :is="showsRooms ? Eye : EyeOff" :size="14" />
        </ToggleButton>
      </template>
    </WidgetHeading>
    <p class="selection">{{ selectionLabel }}</p>
    <p v-if="roomNamesOnAnotherVersion" class="version-note" role="status">
      {{ t('rooms.otherVersion') }}
    </p>
    <SearchField v-if="rows.length > 0" v-model="query" :placeholder="t('rooms.search')" :label="t('rooms.search')" />
    <ul ref="roomList" class="rooms" tabindex="0" @pointerdown="focusList">
      <InspectorRow
        v-for="row in shown"
        :key="row.room"
        class="room"
        :data-room="row.room"
        :class="{
          'is-selected': selectedRooms.has(row.room) || fullySelectedRooms.has(row.room),
          'is-hovered': row.room === currentRoom || row.room === hoveredRoom,
        }"
        @click="pickAfterClick(row.room, $event)"
        @dblclick="startRenameFromRow(row.room)"
        @mouseenter="hoverRoom(row.room)"
        @mouseleave="hoverRoom(undefined)"
      >
        <ColorSwatch :color="row.color" />
        <span class="name" :class="{ 'is-renaming': renaming === row.room }" v-tooltip="roomTitleOf(row.room)">
          <InlineNameInput
            v-if="renaming === row.room"
            v-model="draft"
            input-id="room-name"
            :placeholder="roomTitleOf(row.room)"
            :label="t('rooms.nameOf', { room: row.room })"
            @commit="commitRename"
            @cancel="cancelRename"
          />
          <template v-else>{{ roomTitleOf(row.room) }}</template>
        </span>
        <span class="count">{{ faceCountLabelOf(row.faceCount) }}</span>
        <RowActionButton
          v-if="row.room !== NO_ROOM"
          :label="t('rooms.renameOf', { room: roomLabelOf(row.room) })"
          muted
          @click.stop="startRenameFromRow(row.room)"
          @dblclick.stop
        >
          <Pencil :size="14" />
        </RowActionButton>
        <RowActionButton
          v-if="row.room !== NO_ROOM"
          :label="t('rooms.deleteOf', { room: roomLabelOf(row.room) })"
          muted
          danger
          @click.stop="removeRowRoom(row.room)"
        >
          <Trash2 :size="14" />
        </RowActionButton>
      </InspectorRow>
    </ul>
    <EmptyMessage v-if="rows.length > 0 && shown.length === 0">{{ t('rooms.emptySearch') }}</EmptyMessage>
    <section class="manage">
      <SectionTitle>{{ t('rooms.manageSelection') }}</SectionTitle>
      <div class="moves">
        <button
          type="button"
          class="move"
          :disabled="selected === 0"
          v-tooltip="t('rooms.newRoomTooltip')"
          @click="newRoom"
        >
          {{ t('rooms.putNewRoom') }}
        </button>
        <span class="or">{{ t('rooms.or') }}</span>
        <div class="move-row">
          <label class="move-label" for="move-target">{{ t('rooms.moveLabel') }}</label>
          <select id="move-target" v-model="moveTarget" class="move-select" :disabled="selected === 0">
            <option :value="undefined">{{ t('rooms.pickRoom') }}</option>
            <option v-for="row in moveTargets" :key="row.room" :value="row.room">{{ moveLabelOf(row.room) }}</option>
          </select>
          <button
            type="button"
            class="apply"
            :disabled="!canMove"
            v-tooltip="moveTitle"
            :aria-label="t('rooms.moveAria')"
            @click="moveToTarget"
          >
            <Check :size="14" />
          </button>
        </div>
        <span class="or">{{ t('rooms.or') }}</span>
        <button type="button" class="move" :disabled="!canUnset" v-tooltip="unsetTitle" @click="removeRoom">
          {{ t('rooms.unset') }}
        </button>
      </div>
    </section>
    <section v-if="warnings.length > 0" class="problems">
      <SectionTitle>{{ t('rooms.warnings') }}</SectionTitle>
      <p v-for="problem in warnings" :key="problem.text" class="problem is-warning">
        {{ problem.text }}
      </p>
    </section>
    <section v-if="notices.length > 0" class="problems">
      <SectionTitle>{{ t('rooms.notices') }}</SectionTitle>
      <p v-for="problem in notices" :key="problem.text" class="problem is-info">
        {{ problem.text }}
      </p>
    </section>
  </div>
</template>

<style scoped lang="scss">
@use '../../../palette' as *;

// The rooms of the level: the list of them, what the selection is in, and the three moves. The list is the part that
// scrolls; the search above it, the moves below it and the problems stay where they are.
.RoomInspectorWidget {
  display: flex;
  flex-direction: column;
  gap: 6px;

  height: 100%;
  padding: 0 8px 8px;
  font-size: 13px;
}

// the note of a level whose names belong to another version of its file: the list under it says the rooms without their
// names, and the note says where the names went
.version-note {
  margin: 0;
  padding: 0 6px;
  color: $text-muted;
  font-size: 12px;
  line-height: 1.35;
}

// what the selection is in: the line the three moves speak about
.selection {
  margin: 0;
  padding: 0 6px;
  overflow: hidden;
  color: $text-muted;
  text-overflow: ellipsis;
  white-space: nowrap;
}

// the search field: the glass on the left, the clear button on the right, the frame of the filter of the texture list
.rooms {
  flex: 1;
  min-height: 0;
  // the search above keeps a breath before the list (2026-11-22, the owner: the rows touched the field)
  // the list reaches the right edge of the widget: the padding of the widget is pulled in, so the stripe of a row is a
  // full band and not a block that stops before the edge
  margin: 20px -8px 0 0;
  padding: 0;
  overflow-y: auto;
  list-style: none;

  // the rows are a list to click, not text to copy: a drag across them must not leave a selection behind
  user-select: none;

  // the focus of the list is what the Delete of the inspector reads, and a mouse click does not need a ring for it
  &:focus-visible {
    outline: 1px solid $interactive;
    outline-offset: 2px;
  }
}

.room {
  position: relative;
  color: $text-muted;

  // the pointer of the author and the room under the crosshair of the walkable view read the same way: one row gets
  // the hover wash while the camera points at its room
  &.is-hovered {
    background: $surface-panel;
  }

  &.is-selected {
    color: $text;
    background: rgba($accent, 0.15);
  }
}

// the color square: the same one the room map paints the room with, so the row and the view read together
.name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;

  // the renaming row: the field of the name is a line of its own, so it is not cut by the ellipsis of the row
  &.is-renaming {
    display: flex;
    align-items: center;
    gap: 4px;
    overflow: visible;
    white-space: normal;
  }
}

.count {
  color: $text-subtle;
  font-size: 12px;
  white-space: nowrap;
}

// the pencil of a row: a rename without the double click, quiet until the row is under the pointer
// the trash of a row: quiet until the row is under the pointer, then the color of a delete
// the search found no room: the list keeps its place, the line stands in it
// the three things the selection can become, one under the other: a new room, the room of the dropdown, or none. A
// quiet `or` between them says it is one choice, and the dropdown keeps the other two one click away
.moves {
  display: flex;
  flex: none;
  flex-direction: column;
  gap: 4px;
}

.move {
  height: 22px;
  color: $text;
  font: inherit;
  background: $surface-panel;
  border: 1px solid $border;
  border-radius: 4px;
  cursor: pointer;

  &:hover:not(:disabled) {
    background: $surface-raised;
  }

  &:disabled {
    opacity: 0.5;
    cursor: default;
  }
}

// the word between the moves: the three are one choice, and a quiet line says so
.or {
  color: $text-subtle;
  font-size: 11px;
  text-align: center;
}

.move-row {
  display: flex;
  align-items: center;
  gap: 6px;

  .move-label {
    color: $text-muted;
    white-space: nowrap;
  }

  .move-select {
    flex: 1;
    min-width: 0;
    height: 22px;
    color: $text;
    font: inherit;
    background: $surface-panel;
    border: 1px solid $border;
    border-radius: 4px;
    cursor: pointer;

    &:disabled {
      opacity: 0.5;
      cursor: default;
    }
  }

  .apply {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 22px;
    padding: 0;
    color: $text;
    background: $surface-panel;
    border: 1px solid $border;
    border-radius: 4px;
    cursor: pointer;

    &:hover:not(:disabled) {
      background: $surface-raised;
    }

    &:disabled {
      opacity: 0.5;
      cursor: default;
    }
  }
}

// the two sections under the list (the moves and the warnings) are cut off from it by the same quiet line
.manage {
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px solid $border-dark;
}

.problems {
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px solid $border-dark;
}

.problem {
  margin: 0;
  padding: 2px 6px;
  font-size: 12px;
  line-height: 1.35;

  // the line the author has to fix reads in the warning color, the one that explains the level stays quiet
  &.is-warning {
    color: $accent;
  }

  &.is-info {
    color: $text-subtle;
  }
}
</style>
