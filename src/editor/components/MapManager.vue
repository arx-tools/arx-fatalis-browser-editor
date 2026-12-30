<script setup lang="ts">
import { computed, ref } from 'vue'
import { Check, CopyPlus, Pencil, Redo2, Trash2, Undo2 } from 'lucide-vue-next'
import { t } from '../modules/i18n/i18n.ts'
import {
  currentMapId,
  DEFAULT_MAP_ID,
  mapEntryOf,
  mapGroups,
  mapHistoryStateOf,
  openMap,
  redoMapStep,
  removeCustomMap,
  renameCustomMap,
  undoMapStep,
  type MapEntry,
  type MapHistoryState,
} from '../modules/level/source/maps.ts'
import { forgetMapStorageOf } from '../modules/level/source/maps/forgetMapStorage.ts'
import { duplicateMap } from '../modules/level/source/maps/mapCopy.ts'
import IconButton from './IconButton.vue'
import InlineNameInput from './widgets/shared/InlineNameInput.vue'
import Modal from './Modal.vue'
import { useDelayedRowClick } from './widgets/shared/useDelayedClick.ts'

const emit = defineEmits<{
  close: []
}>()

/**
 * The groups of the map list, in the order the header shows them.
 */
const groups = computed(() => {
  return mapGroups.value
})

const selectedMap = computed(() => {
  return currentMapId.value
})

const rowClick = useDelayedRowClick()
const duplicatingId = ref<string | undefined>(undefined)
const historyActionId = ref<string | undefined>(undefined)
const renaming = ref<string | undefined>(undefined)
const draft = ref('')

/**
 * The undo and redo state of every map of the list.
 */
const historyStates = computed<ReadonlyMap<string, MapHistoryState>>(() => {
  const states = new Map<string, MapHistoryState>()

  for (const group of groups.value) {
    for (const entry of group.entries) {
      states.set(entry.id, mapHistoryStateOf(entry.id))
    }
  }

  return states
})

/**
 * Reads the history buttons of a row.
 *
 * @param entry The map of the row.
 *
 * @returns Whether the row has a step to take back and one to make again.
 */
function historyStateOf(entry: MapEntry): MapHistoryState {
  return historyStates.value.get(entry.id) ?? { canUndo: false, canRedo: false }
}

/**
 * Opens a map, or closes the dialog when it is already the one on the screen.
 *
 * @param entry The map of the row.
 */
function selectMap(entry: MapEntry): void {
  rowClick.schedule(entry.id, () => {
    emit('close')

    if (entry.id !== currentMapId.value) {
      openMap(entry.id).catch(() => {
        // the store keeps the error of the load, the map stays on the screen
      })
    }
  })
}

/**
 * Copies a map into the custom group.
 *
 * @param entry The map of the row.
 */
async function duplicate(entry: MapEntry): Promise<void> {
  if (duplicatingId.value !== undefined) {
    return
  }

  rowClick.cancel(entry.id)
  duplicatingId.value = entry.id

  try {
    await duplicateMap(entry.id)
  } finally {
    duplicatingId.value = undefined
  }
}

/**
 * Runs an undo or redo of a map from its row.
 *
 * @param entry The map of the row.
 * @param action The step action of the map module.
 */
async function runHistoryAction(entry: MapEntry, action: (id: string) => Promise<void>): Promise<void> {
  if (historyActionId.value !== undefined) {
    return
  }

  rowClick.cancel(entry.id)
  historyActionId.value = entry.id

  try {
    await action(entry.id)
  } catch {
    // the store keeps the error of the load, the map stays on the screen
  } finally {
    historyActionId.value = undefined
  }
}

/**
 * Takes a step of a map back; another map stays on the screen after the step.
 *
 * @param entry The map of the row.
 */
async function undoMap(entry: MapEntry): Promise<void> {
  await runHistoryAction(entry, undoMapStep)
}

/**
 * Makes a step of a map again; another map stays on the screen after the step.
 *
 * @param entry The map of the row.
 */
async function redoMap(entry: MapEntry): Promise<void> {
  await runHistoryAction(entry, redoMapStep)
}

/**
 * Removes a custom map. The current map falls to the first map left when it is the one removed.
 *
 * @param entry The custom map of the row.
 */
async function remove(entry: MapEntry): Promise<void> {
  if (entry.group !== 'custom') {
    return
  }

  rowClick.cancel(entry.id)

  const wasCurrent = entry.id === currentMapId.value

  if (!removeCustomMap(entry.id)) {
    return
  }

  if (wasCurrent) {
    const next = mapEntryOf(DEFAULT_MAP_ID, mapGroups.value) ?? mapGroups.value[0]?.entries[0]

    emit('close')

    if (next !== undefined) {
      try {
        await openMap(next.id)
      } catch {
        // the store keeps the error of the load, the map stays on the screen
      }
    }
  }

  forgetMapStorageOf(entry.id)
}

/**
 * Opens the inline name field of a custom map.
 *
 * @param entry The custom map of the row.
 */
function startRename(entry: MapEntry): void {
  if (entry.group !== 'custom') {
    return
  }

  renaming.value = entry.id
  draft.value = entry.label
}

/**
 * Opens the name field from a gesture that must win over the click of the row.
 *
 * @param entry The custom map of the row.
 */
function startRenameFromRow(entry: MapEntry): void {
  if (entry.group !== 'custom') {
    return
  }

  rowClick.cancel(entry.id)
  startRename(entry)
}

function commitRename(): void {
  const id = renaming.value

  if (id === undefined) {
    return
  }

  renaming.value = undefined
  renameCustomMap(id, draft.value)
}

function cancelRename(): void {
  renaming.value = undefined
}
</script>

<template>
  <Modal :title="t('maps.manage')" @close="emit('close')">
    <div class="map-groups">
      <section v-for="group in groups" :key="group.group" class="map-group">
        <h3>{{ group.label }}</h3>
        <table class="map-table" :aria-label="group.label">
          <tbody>
            <tr
              v-for="entry in group.entries"
              :key="entry.id"
              :data-map="entry.id"
              class="map-row"
              :class="{ 'is-current': entry.id === selectedMap, 'is-readonly': entry.group !== 'custom' }"
              :aria-current="entry.id === selectedMap ? 'true' : undefined"
              @click="selectMap(entry)"
            >
              <td class="mark" aria-hidden="true">
                <Check v-if="entry.id === selectedMap" :size="12" />
              </td>
              <td class="name">
                <div class="name-wrap">
                  <InlineNameInput
                    v-if="renaming === entry.id"
                    v-model="draft"
                    :placeholder="entry.label"
                    :label="t('maps.nameOf', { name: entry.label })"
                    @commit="commitRename"
                    @cancel="cancelRename"
                  />
                  <span v-else class="map-name" @dblclick.stop="startRenameFromRow(entry)">{{ entry.label }}</span>
                </div>
              </td>
              <td class="actions">
                <div class="row-actions">
                  <IconButton
                    :label="t('maps.undoOf', { name: entry.label })"
                    :disabled="!historyStateOf(entry).canUndo || historyActionId !== undefined"
                    @click.stop="undoMap(entry)"
                  >
                    <Undo2 :size="14" />
                  </IconButton>
                  <IconButton
                    :label="t('maps.redoOf', { name: entry.label })"
                    :disabled="!historyStateOf(entry).canRedo || historyActionId !== undefined"
                    @click.stop="redoMap(entry)"
                  >
                    <Redo2 :size="14" />
                  </IconButton>
                  <IconButton
                    :label="t('maps.duplicateOf', { name: entry.label })"
                    :disabled="duplicatingId !== undefined"
                    @click.stop="duplicate(entry)"
                  >
                    <CopyPlus :size="14" />
                  </IconButton>
                  <template v-if="entry.group === 'custom'">
                    <IconButton
                      :label="t('maps.renameOf', { name: entry.label })"
                      @click.stop="startRenameFromRow(entry)"
                    >
                      <Pencil :size="14" />
                    </IconButton>
                    <IconButton :label="t('maps.deleteOf', { name: entry.label })" @click.stop="remove(entry)">
                      <Trash2 :size="14" />
                    </IconButton>
                  </template>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </section>
    </div>
  </Modal>
</template>

<style scoped lang="scss">
@use '../palette' as *;

.map-group + .map-group {
  margin-top: 10px;
}

h3 {
  margin: 0 0 3px;
  color: $text-subtle;
  font-size: 10px;
  font-weight: bold;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.map-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
  color: $text;
}

.map-row {
  cursor: pointer;

  // the read-only rows have no name field: a double click must not select the map name as text
  &.is-readonly {
    user-select: none;
  }

  &:nth-child(even) {
    background: rgba($text-strong, 0.03);
  }

  &:hover {
    background: $surface-panel;
  }
}

.mark {
  width: 16px;
}

td {
  padding: 3px 6px;
}

.name-wrap {
  position: relative;
  display: flex;
  align-items: center;
  min-width: 0;
}

.map-name {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}

.actions {
  width: 142px;
}

.row-actions {
  display: flex;
  justify-content: flex-end;
  gap: 2px;
}
</style>
