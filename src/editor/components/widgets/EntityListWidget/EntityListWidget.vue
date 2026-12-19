<script setup lang="ts">
import { Camera, CodeXml, Eye, EyeOff, ListFilter, ScanSearch, Trash2 } from 'lucide-vue-next'
import { computed, nextTick, onMounted, reactive, shallowRef, useTemplateRef, watch } from 'vue'
import EmptyMessage from '../../EmptyMessage.vue'
import SearchField from '../../SearchField.vue'
import WidgetHeading from '../../WidgetHeading.vue'
import AccordionRow from '../../AccordionRow.vue'
import { levelStore } from '../../../modules/level/edit/levelStore.ts'
import { arxVector3toVector3 } from '../../../../generator/meshes.ts'
import { cameraStore } from '../camera/cameraStore.ts'
import { worldPositionToGame } from '../camera/cameraPose.ts'
import { jumpPoseOf } from '../camera/jumpPose.ts'
import { selectionModeOf, SPAWN_ITEM, selectionStore } from '../../../modules/selection/selectionStore.ts'
import { playerEyeOf, playerSpawnOf, spawnFromCameraOf } from '../../../modules/level/entities/playerSpawn.ts'
import { createSetSpawnRecord } from '../../../modules/history/records/spawn.ts'
import { commandOf } from '../../../modules/history/commands.ts'
import { deleteSelectedEntities, runStep } from '../../../modules/level/edit/editing.ts'
import { entitiesRevision } from '../../../modules/level/edit/entityEditing.ts'
import { createRevealGate, revealRowIn } from '../shared/revealRow.ts'
import IconButton from '../../IconButton.vue'
import RowActionButton from '../../RowActionButton.vue'
import ToggleButton from '../../ToggleButton.vue'
import {
  ENTITY_JUMP_DISTANCE,
  editedRowsOf,
  entityRowsOf,
  entitySectionsOf,
  isEntityScriptEdited,
  searchRows,
  type EntityRow,
} from '../../../modules/level/entities/entityRows.ts'
import type { EntityCategory } from '../../../../generator/arxMap/entityNames.ts'
import { openEntityScriptsOf } from '../../../modules/entities/entityScriptDialog.ts'
import { scriptEditStore } from '../../../modules/asl/scriptEdits.ts'
import { isEntitiesVisible, showHiddenEntities } from '../shared/levelDisplay.ts'

/**
 * The entities of the level, from the DLF.
 *
 * @remarks
 * The list is the read of the DLF's interactive objects (TODO 239, the first slice): the categories are the first
 * segment of the name of an object (`fix_inter`, `items`, `npc`, `player`, `system`), and the search reads the name and
 * the identifier. The rows are read only: the pick and the transform of an entity come with TODO 240.
 */
const props = defineProps<{
  readonly label: string
}>()

/**
 * The entities of the level, in the order the list shows them.
 */
const rows = shallowRef<readonly EntityRow[]>([])

/**
 * The gate of the reveal: a click in this list does not move it.
 */
const revealGate = createRevealGate()

/**
 * The text of the search field.
 */
const query = shallowRef('')

/**
 * Whether the list shows only the entities with an edited script.
 */
const onlyEdited = shallowRef(false)

/**
 * How many entities are picked: the input of the delete of the heading.
 */
const selectedCount = computed(() => {
  return selectionStore.entities.value.size
})

/**
 * What the eye of the title shows as the next action of the switch.
 *
 * @remarks
 * The switch is disabled while the entities of the view are off, the way the room map waits for the mesh: the hidden
 * models sit under the entities switch, so showing them would have nothing to draw.
 */
const hiddenEntitiesTooltip = computed<string>(() => {
  if (!isEntitiesVisible.value) {
    return 'the entities are off'
  }

  if (showHiddenEntities.value) {
    return 'Hide hidden entities'
  }

  return 'Show hidden entities'
})

/**
 * Writes the switch of the hidden entities (those of a hidden group and those the scripts hide with `OBJECT_HIDE`).
 *
 * @param value Whether the hidden entities are shown.
 */
function setShowHiddenEntities(value: boolean): void {
  showHiddenEntities.value = value
}

/**
 * Whether the spawn of the player is in the selection.
 */
const playerSelected = computed<boolean>(() => {
  return selectionStore.spawn.value
})

/**
 * The sections that are open, by their category.
 *
 * @remarks
 * All of them start **closed** (2026-11-22, the owner): a level of the game holds hundreds of entities, and the list
 * reads as the five folders until the author opens one or types into the search (a search opens every section, so the
 * rows it found are on the screen).
 */
const openSections = reactive(new Set<EntityCategory>())

/**
 * Tells whether the rows of a category are shown.
 *
 * @param category The category to read.
 *
 * @returns True while the section is open.
 */
function isSectionOpen(category: EntityCategory): boolean {
  // a search or the edited-script filter shows what it found: the author asked for those rows, so the sections open
  if (query.value.trim() !== '' || onlyEdited.value) {
    return true
  }

  return openSections.has(category)
}

/**
 * Opens or closes the rows of a category.
 *
 * @param category The category to flip.
 */
function toggleSection(category: EntityCategory): void {
  if (openSections.has(category)) {
    openSections.delete(category)

    return
  }

  openSections.add(category)
}

/**
 * The paths of the scripts of this level the author has an edit of.
 *
 * @remarks
 * The row of an entity marks the script it has a local change of (TODO 381): the text of an edited script lives in the
 * browser storage, and the list reads the paths of the records of the level it shows. A script the model shares (the
 * main script of the model) marks every row of the model.
 */
const editedScriptPaths = computed<ReadonlySet<string>>(() => {
  const fingerprint = levelStore.map.value?.fingerprint

  if (fingerprint === undefined) {
    return new Set()
  }

  return scriptEditStore.editedPathsOf(fingerprint)
})

/**
 * The rows the search and the edited-script filter let through.
 */
const shown = computed(() => {
  const searched = searchRows(rows.value, query.value)

  if (!onlyEdited.value) {
    return searched
  }

  return editedRowsOf(searched, editedScriptPaths.value)
})

/**
 * Tells whether a row has an edited script.
 *
 * @param row The row to read.
 *
 * @returns True when the main or the instance script of the entity has a record.
 */
function isScriptEdited(row: EntityRow): boolean {
  return isEntityScriptEdited(row, editedScriptPaths.value)
}

/**
 * What the edited-script filter says as the next action.
 */
const editedFilterTooltip = computed(() => {
  if (onlyEdited.value) {
    return 'Show all entities'
  }

  return 'Show only entities with an edited script'
})

/**
 * The sections of the list: one per category the shown rows hold.
 */
const sections = computed(() => {
  return entitySectionsOf(shown.value)
})

/**
 * Moves the camera to an entity.
 *
 * @remarks
 * The jump keeps the orientation the camera has, so the entity lands in the middle of the view (the way the light
 * inspector jumps, 2026-11-22, the owner). The camera of the view is the only one: the fixed views frame the whole level.
 *
 * @param row The row of the list.
 */
function jumpTo(row: EntityRow): void {
  const pose = cameraStore.pose.value
  const map = levelStore.map.value

  if (pose === undefined || map === undefined) {
    return
  }

  // the DLF position of an entity is the local space of the level, which is where the model of the door of level 0 is
  // (the map is `M(v - scenePosition)`), and the camera's pose is the game's own space: the way back is the inverse of
  // the one the view applies (2026-11-22, the owner: the jump of the rows went out of the level)
  const target = worldPositionToGame(arxVector3toVector3(row.position), map.scenePosition)

  cameraStore.moveCamera(jumpPoseOf(pose, target, ENTITY_JUMP_DISTANCE))
}

/**
 * Picks the entity of a row in the view, or lets it go.
 *
 * @remarks
 * The selection is the index of the entity in the DLF list, the same one the markers of the walkable view write: a click
 * on the row and a pick of the crosshair are the two doors of one selection (2026-11-24, the owner). A plain click
 * replaces the selection, `Shift` adds to it and `Ctrl` takes out of it, the way the faces work; the editor shows the
 * **focus** of the set, and a plain click on the only selected row lets the selection go (2026-12-03, the owner).
 *
 * @param row The row of the list.
 * @param event The click, for its modifiers.
 */
function selectRow(row: EntityRow, event: MouseEvent): void {
  const mode = selectionModeOf(event)

  revealGate.suppress()

  if (mode === 'replace' && selectionStore.count.value === 1 && selectionStore.entities.value.has(row.index)) {
    selectionStore.clear()

    return
  }

  selectionStore.selectEntities([row.index], mode)
}

/**
 * Moves the camera to the spawn of the player.
 *
 * @remarks
 * The spawn is not an entity of the DLF: it is the `player` of the header, and the row of the list jumps to it the way
 * the rows of the entities do (the camera keeps its own orientation).
 */
function jumpToPlayer(): void {
  const pose = cameraStore.pose.value
  const map = levelStore.map.value

  if (pose === undefined || map === undefined) {
    return
  }

  // the camera goes to the eye of the player, which is where the walkable view starts, not to the feet
  const eye = playerEyeOf(map)
  const target = worldPositionToGame(arxVector3toVector3(eye), map.scenePosition)

  cameraStore.moveCamera(jumpPoseOf(pose, target, ENTITY_JUMP_DISTANCE))
}

/**
 * Puts the spawn where the camera stands, and turns it the way the camera looks.
 *
 * @remarks
 * The camera of the walkable view stands on the eye of the player, so the pose it reports is the spawn under it: the
 * author walks to the place, and one click makes it the start of the level. The pitch of the camera does not come with
 * it (the game zeroes it), and the write is a step of the history, so the undo puts the spawn back.
 */
function setSpawnToCamera(): void {
  const pose = cameraStore.pose.value
  const map = levelStore.map.value

  if (pose === undefined || map === undefined) {
    return
  }

  // the camera reports the place of the view, which is the world: the spawn of the DLF is in the space of the level,
  // which the scene position shifts (see the spawn of the blank level, and the jump of the row)
  const scene = map.scenePosition
  const eye = { x: pose.position.x - scene.x, y: pose.position.y - scene.y, z: pose.position.z - scene.z }
  const command = commandOf(createSetSpawnRecord(playerSpawnOf(map), spawnFromCameraOf(eye, pose.angle.yaw)), map)

  if (command === undefined) {
    return
  }

  runStep(command)
}

/**
 * Picks the player of the level, or lets it go.
 *
 * @remarks
 * A plain click replaces the selection with the spawn, or lets it go when the spawn is the only pick; Shift adds it to
 * the entities, and Ctrl takes it out of them. The spawn is a pick of the same list as the entities, so the two can
 * stand together for the gizmo (2026-12-16, the owner).
 *
 * @param event The click, for its modifiers.
 */
function selectPlayer(event: MouseEvent): void {
  revealGate.suppress()

  const mode = selectionModeOf(event)

  if (mode === 'replace' && selectionStore.count.value === 1 && selectionStore.spawn.value) {
    selectionStore.clear()

    return
  }

  selectionStore.selectMany([SPAWN_ITEM], mode)
}

/**
 * Whether the section of the player is open.
 *
 * @remarks
 * It starts **closed**, the way the folders do (2026-11-25, the owner): the list is opened for the entities of a level,
 * and the spawn is a row of its own that the author opens when the player is what they edit.
 */
const isPlayerOpen = shallowRef(false)

/**
 * Reads the entities of the level into the list.
 */
function rebuild(): void {
  const map = levelStore.map.value

  if (map === undefined) {
    rows.value = []

    return
  }

  rows.value = entityRowsOf(map)
}

// the rows carry the place of the entity (the jump of a row reads it), so a step that moves an entity builds them again
// (the entity editor, and the undo or the redo of its step)
watch([levelStore.map, entitiesRevision], rebuild, { immediate: true })

/**
 * The box of the accordions: the player and the folders scroll together, so the player stays reachable under the rows of
 * a folder (2026-11-25, the owner: the second box of the list hid it).
 */
const scroller = useTemplateRef<HTMLDivElement>('scroller')

/**
 * The line of the spawn in the list.
 */
const playerRow = useTemplateRef<HTMLLIElement>('playerRow')

/**
 * How many frames a reveal follows the box for.
 *
 * @remarks
 * The dock gives a widget its size after the widget is attached: the first scroll reads the box of the moment, and the
 * passes after it read the box the author has. The layout pass of the dock is a frame or two long.
 */
const REVEAL_PASSES = 3

/**
 * The frame that waits for a box the dock has not laid out yet.
 *
 * @returns A promise that resolves on the next frame.
 */
function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      resolve()
    })
  })
}

/**
 * Reads the line of an entity the category box drew.
 *
 * @param index The index of the entity in the DLF list.
 *
 * @returns The line of the entity, or `null` while the box is not on the screen.
 */
function entityRowElementOf(index: number): HTMLElement | null {
  const element = scroller.value

  if (element === null) {
    return null
  }

  for (const row of element.querySelectorAll<HTMLElement>(':scope [data-entity-index]')) {
    if (row.dataset.entityIndex === index.toString()) {
      return row
    }
  }

  return null
}

/**
 * The reveal of the entity that is being worked out, so a selection that moves on takes the last one away.
 */
let entityRevealToken = 0

/**
 * The reveal of the player that is being worked out, so a pick that moves on takes the last one away.
 */
let playerRevealToken = 0

/**
 * The height of the sticky head of an accordion, in css pixels.
 *
 * @param element The box of the accordions.
 *
 * @returns The room the head of a folder takes at the top of the box.
 */
function stickyInsetOf(element: HTMLElement | null): number {
  const head = element?.querySelector<HTMLElement>(':scope .AccordionRow > .head')

  return head?.getBoundingClientRect().height ?? 0
}

/**
 * Scrolls the box of the accordions to the picked entity, reading the geometry of the moment.
 */
function revealPickedEntity(): void {
  const selected = selectionStore.entityFocus.value

  if (selected === undefined) {
    return
  }

  revealRowIn(scroller.value, entityRowElementOf(selected), stickyInsetOf(scroller.value))
}

/**
 * Scrolls the box of the accordions to the row of the player, if the player is picked.
 */
function revealPickedPlayer(): void {
  if (!playerSelected.value) {
    return
  }

  revealRowIn(scroller.value, playerRow.value, stickyInsetOf(scroller.value))
}

/**
 * Puts the picked entity on the screen: opens its folder, and scrolls the row into the box.
 *
 * @remarks
 * The owner asked for a selection to find its list (2026-11-24): an entity picked in the walkable view is on the screen of
 * the list, in the folder it belongs to. A search that hides the entity is cleared, because the author picked an entity
 * to see it; the folders the list folds away are opened on the way. The dock lays a widget out after it is attached, so
 * the scroll runs again a couple of frames later: the box the author sees has its own height by then, and the row was on
 * the screen of the box of the moment only.
 */
async function revealSelectedEntity(): Promise<void> {
  const token = entityRevealToken + 1

  entityRevealToken = token

  const selected = selectionStore.entityFocus.value

  if (selected === undefined) {
    return
  }

  const row = rows.value.find((candidate) => {
    return candidate.index === selected
  })

  if (row === undefined) {
    return
  }

  const hidden = shown.value.every((candidate) => {
    return candidate.index !== selected
  })

  if (hidden) {
    query.value = ''
    onlyEdited.value = false
  }

  openSections.add(row.category)

  // the folder and the search are written on the state, the list is drawn from it on the next tick
  await nextTick()

  for (let pass = 0; pass < REVEAL_PASSES; pass++) {
    if (token !== entityRevealToken) {
      return
    }

    revealPickedEntity()

    await nextFrame()
  }
}

/**
 * Puts the row of the player on the screen, if the player is picked.
 */
async function revealSelectedPlayer(): Promise<void> {
  const token = playerRevealToken + 1

  playerRevealToken = token

  if (!playerSelected.value) {
    return
  }

  onlyEdited.value = false
  isPlayerOpen.value = true

  await nextTick()

  for (let pass = 0; pass < REVEAL_PASSES; pass++) {
    if (token !== playerRevealToken) {
      return
    }

    revealPickedPlayer()

    await nextFrame()
  }
}

// a pick of the walkable view, a row of the selection inspector and a click in this list all write the same store
watch(
  () => {
    return selectionStore.entityFocus.value
  },
  () => {
    if (revealGate.take()) {
      return
    }

    revealSelectedEntity().catch(() => {
      // the reveal is a scroll of a widget: a box that went away takes it with it
    })
  },
)

watch(playerSelected, (selected) => {
  if (!selected || revealGate.take()) {
    return
  }

  revealSelectedPlayer().catch(() => {
    // the reveal is a scroll of a widget: a box that went away takes it with it
  })
})

onMounted(() => {
  // a widget that arrives with an entity picked (a preset switch, a drag into the dock) shows it: the dock builds the
  // widget before it lays it out, so the reveal waits a frame for the box
  requestAnimationFrame(() => {
    revealSelectedEntity().catch(() => {
      // the reveal is a scroll of a widget: a box that went away takes it with it
    })
    revealSelectedPlayer().catch(() => {
      // the reveal is a scroll of a widget: a box that went away takes it with it
    })
  })
})
</script>

<template>
  <div class="EntityListWidget">
    <WidgetHeading :label="props.label">
      <template #actions>
        <span class="total">Total: {{ rows.length }}</span>
        <ToggleButton
          class="hidden-entities"
          :pressed="showHiddenEntities"
          label="Show hidden entities"
          :tooltip="hiddenEntitiesTooltip"
          :disabled="!isEntitiesVisible"
          @update:pressed="setShowHiddenEntities"
        >
          <component :is="showHiddenEntities ? Eye : EyeOff" :size="14" aria-hidden="true" />
        </ToggleButton>
        <IconButton
          class="delete"
          label="Delete the selected entities"
          :disabled="selectedCount === 0"
          @click="deleteSelectedEntities"
        >
          <Trash2 :size="14" />
        </IconButton>
      </template>
    </WidgetHeading>
    <div v-if="rows.length > 0" class="filters">
      <SearchField v-model="query" placeholder="Search entities" label="Search entities" />
      <ToggleButton
        class="edited-filter"
        :pressed="onlyEdited"
        label="Show only entities with an edited script"
        :tooltip="editedFilterTooltip"
        @update:pressed="onlyEdited = $event"
      >
        <ListFilter :size="14" aria-hidden="true" />
      </ToggleButton>
    </div>
    <div ref="scroller" class="sections">
      <AccordionRow
        v-if="!onlyEdited"
        label="Player"
        value="spawn"
        :open="isPlayerOpen"
        @toggle="isPlayerOpen = !isPlayerOpen"
      >
        <ul class="rows">
          <li
            ref="playerRow"
            class="row player-row"
            :class="{ 'is-selected': playerSelected }"
            :data-selected="playerSelected"
            @click="selectPlayer"
          >
            <span class="name">spawn</span>
            <RowActionButton class="jump" label="Jump to the player" muted @click.stop="jumpToPlayer">
              <ScanSearch :size="14" />
            </RowActionButton>
            <RowActionButton
              class="from-camera"
              label="Put the spawn where the camera stands"
              muted
              @click.stop="setSpawnToCamera"
            >
              <Camera :size="14" />
            </RowActionButton>
          </li>
        </ul>
      </AccordionRow>
      <template v-if="shown.length > 0">
        <AccordionRow
          v-for="section in sections"
          :key="section.category"
          :label="section.label"
          :value="String(section.rows.length)"
          :empty="section.rows.length === 0"
          :open="isSectionOpen(section.category)"
          @toggle="toggleSection(section.category)"
        >
          <ul class="rows">
            <li
              v-for="row in section.rows"
              :key="row.index"
              class="row"
              :class="{ 'is-selected': selectionStore.entities.value.has(row.index) }"
              :data-selected="selectionStore.entities.value.has(row.index)"
              :data-entity-index="row.index"
              :data-scripts-edited="isScriptEdited(row) ? 'true' : undefined"
              @click="selectRow(row, $event)"
            >
              <span class="name">{{ row.entityName }}</span>
              <span
                v-if="isScriptEdited(row)"
                class="edited"
                aria-hidden="true"
                v-tooltip="`The script of ${row.entityName} is edited`"
              />
              <RowActionButton
                class="scripts"
                :label="`Edit the scripts of ${row.entityName}`"
                muted
                @click.stop="openEntityScriptsOf(row.index)"
              >
                <CodeXml :size="14" />
              </RowActionButton>
              <RowActionButton class="jump" :label="`Jump to entity ${row.entityName}`" muted @click.stop="jumpTo(row)">
                <ScanSearch :size="14" />
              </RowActionButton>
            </li>
          </ul>
        </AccordionRow>
      </template>
    </div>
    <EmptyMessage v-if="rows.length === 0">This level has no entities.</EmptyMessage>
    <EmptyMessage v-else-if="shown.length === 0 && onlyEdited && query.trim() !== ''">
      No edited entity matches the search.
    </EmptyMessage>
    <EmptyMessage v-else-if="shown.length === 0 && onlyEdited">No entity has an edited script.</EmptyMessage>
    <EmptyMessage v-else-if="shown.length === 0">No entity matches the search.</EmptyMessage>
  </div>
</template>

<style scoped lang="scss">
@use '../../../palette' as *;

.EntityListWidget {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 0 8px 8px;
  overflow: hidden;

  // the count of the level sits in the heading, on the right, where a widget keeps its action: the list has none, and
  // the total is the number the author opens it for (2026-11-22, the owner)
  .total {
    color: $text-muted;
    font-size: 11px;
  }

  .filters {
    display: flex;
    flex: none;
    gap: 6px;

    // the field takes the room the filter button leaves
    .SearchField {
      flex: 1;
      min-width: 0;
    }
  }

  .sections {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    min-height: 0;
    margin-top: 20px;
    // the rows stop before the scrollbar, the way the rows of the group inspector do: the bar takes the right edge
    padding: 0 10px 0 0;
    overflow-y: auto;
    // the color of the sticky heads under them: the rows must not show through a head (2026-11-25, the owner). The head
    // takes it from the custom property of the shared accordion row, so the hover of the row still wins over the color:
    // a background-color here would have the same weight as the hover, and the later rule would win.
    --row-head-color: #{$surface-app};
  }

  // the head of an accordion stays at the top of the box while the rows of its folder scroll under it
  .sections :deep(.AccordionRow > .head) {
    position: sticky;
    top: 0;
    z-index: 1;
  }

  .rows {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin: 0;
    padding: 2px 0 0 4px;
    list-style: none;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 3px 6px;
    border-radius: 3px;

    &:nth-child(even) {
      background-color: rgba($surface-panel, 0.45);
    }

    // a click picks the row: the entity (or the player of the level) takes the soft accent of a selected row, the same
    // the group inspector uses (2026-11-24, the owner: no button, just a row that says its name and jumps with its eye)
    cursor: pointer;

    &.is-selected {
      background-color: rgba($accent, 0.15);
    }

    // the dot of a row whose script has a local change: the record of the text lives in the browser (TODO 381)
    .edited {
      flex: none;
      width: 6px;
      height: 6px;
      background: $accent;
      border-radius: 50%;
    }

    .name {
      flex: 1;
      overflow: hidden;
      color: $text;
      font-size: 12px;
      white-space: nowrap;
      text-overflow: ellipsis;
    }

    // the jump is the row action of the shared button, the way the group inspector keeps it
  }
}
</style>
