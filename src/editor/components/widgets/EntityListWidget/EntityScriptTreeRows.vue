<script setup lang="ts">
import { onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue'
import {
  Camera,
  ChevronDown,
  ChevronRight,
  CodeXml,
  Folder,
  FolderOpen,
  Plus,
  ScanSearch,
  Trash2,
  TriangleAlert,
} from 'lucide-vue-next'
import ArxLogoIcon from '../../ArxLogoIcon.vue'
import RowActionButton from '../../RowActionButton.vue'
import { t } from '../../../modules/i18n/i18n.ts'
import { selectionStore } from '../../../modules/selection/selectionStore.ts'
import { entityHoverStore, hoveredEntityOf } from '../../../modules/selection/entityHoverStore.ts'
import { isPlayerInspectorHovered, hoveredPlayerOf } from '../../../modules/level/entities/playerSpawn.ts'
import {
  addableMainOf,
  type EntityScriptFolderNode,
  type EntityScriptInstanceNode,
  type EntityScriptMainNode,
  type EntityScriptTreeRow,
} from '../../../modules/level/entities/entityScriptTree.ts'

/**
 * The visible rows of one folder of the interactive tree.
 */
const props = defineProps<{
  readonly rows: readonly EntityScriptTreeRow[]
  readonly isFolderOpen: (folder: string) => boolean
  readonly isMainEdited: (main: EntityScriptMainNode) => boolean
  readonly isInstanceEdited: (instance: EntityScriptInstanceNode) => boolean
  /**
   * The number of errors of a script, by its path.
   */
  readonly scriptErrorsOf: (path: string) => number
  /**
   * The texts of the appearance issues of a script, by its path.
   */
  readonly appearanceIssueTextsOf: (path: string) => readonly string[]
}>()

const emit = defineEmits<{
  toggleFolder: [folder: string]
  openMain: [main: EntityScriptMainNode]
  openInstance: [instance: EntityScriptInstanceNode]
  selectInstance: [instance: EntityScriptInstanceNode, event: MouseEvent]
  jumpInstance: [instance: EntityScriptInstanceNode]
  selectPlayer: [event: MouseEvent]
  jumpPlayer: []
  setSpawnToCamera: []
  addEntity: [main: EntityScriptMainNode]
  deleteInstance: [instance: EntityScriptInstanceNode]
}>()

/**
 * The indentation of a row, by its depth.
 *
 * @param depth The depth of the row.
 *
 * @returns The style of the row.
 */
function indentOf(depth: number): { readonly paddingLeft: string } {
  const step = depth * 14
  const indent = (8 + step).toString()

  return { paddingLeft: `${indent}px` }
}

/**
 * Tells whether an instance is selected in the view.
 *
 * @param instance The instance to read.
 *
 * @returns True when its entity is in the selection.
 */
function isSelected(instance: EntityScriptInstanceNode): boolean {
  if (instance.entityIndex === undefined) {
    return false
  }

  return selectionStore.entities.value.has(instance.entityIndex)
}

/**
 * The tree of the rows, whose hover classes are written in place.
 *
 * @remarks
 * The hover is painted on the row without a reactive class of the template: a re-render of the whole tree would rebuild
 * the tooltips of the rows, and a tooltip of the previous row could stay on the screen.
 */
const tree = useTemplateRef<HTMLUListElement>('tree')

/**
 * Paints the hover of the view and of the list on the rows.
 */
function syncHoverRows(): void {
  const rowsElement = tree.value

  if (rowsElement === null) {
    return
  }

  const hovered = hoveredEntityOf(entityHoverStore)

  for (const row of rowsElement.querySelectorAll<HTMLElement>('.instance-row[data-entity-index]')) {
    const index = Number(row.dataset.entityIndex)

    row.classList.toggle('is-hovered', hovered !== undefined && index === hovered)
  }

  rowsElement.querySelector<HTMLElement>('.player-row')?.classList.toggle('is-hovered', hoveredPlayerOf())
}

watch(
  [
    (): number | undefined => {
      return hoveredEntityOf(entityHoverStore)
    },
    (): boolean => {
      return hoveredPlayerOf()
    },
  ],
  syncHoverRows,
  { flush: 'post' },
)

watch(
  () => {
    return props.rows
  },
  syncHoverRows,
  { flush: 'post' },
)

onMounted(syncHoverRows)

/**
 * Lights the row of the pointer in the list, and clears it when the pointer leaves.
 *
 * @param instance The instance of the row.
 * @param hovered True while the pointer is on the row.
 */
function hoverInstance(instance: EntityScriptInstanceNode, hovered: boolean): void {
  if (instance.entityIndex === undefined) {
    return
  }

  if (hovered) {
    entityHoverStore.setInspector(instance.entityIndex)
  } else {
    entityHoverStore.setInspector(undefined)
  }
}

onBeforeUnmount(() => {
  entityHoverStore.setInspector(undefined)
  isPlayerInspectorHovered.value = false
})

/**
 * Reads the selected attribute of an instance row.
 *
 * @param instance The instance to read.
 *
 * @returns The value of the attribute, or `undefined` when the level has no such entity.
 */
function selectedAttributeOf(instance: EntityScriptInstanceNode): string | undefined {
  if (instance.entityIndex === undefined) {
    return undefined
  }

  if (isSelected(instance)) {
    return 'true'
  }

  return 'false'
}

/**
 * Tells whether the spawn is selected in the view.
 *
 * @returns True when the player is in the selection.
 */
function isPlayerSelected(): boolean {
  return selectionStore.spawn.value
}

/**
 * Lights the player row, and clears it when the pointer leaves.
 *
 * @param hovered True while the pointer is on the row.
 */
function hoverPlayer(hovered: boolean): void {
  isPlayerInspectorHovered.value = hovered
}

/**
 * Adds an entity of a folder.
 *
 * @param folder The folder to add an entity to.
 */
function addEntityOf(folder: EntityScriptFolderNode): void {
  const main = addableMainOf(folder)

  if (main === undefined) {
    return
  }

  emit('addEntity', main)
}
</script>

<template>
  <ul ref="tree" class="tree-rows">
    <template v-for="row in props.rows" :key="row.key">
      <li
        v-if="row.kind === 'folder'"
        class="tree-row tree-folder"
        :style="indentOf(row.depth)"
        @click="emit('toggleFolder', row.node.id)"
      >
        <component
          :is="props.isFolderOpen(row.node.id) ? ChevronDown : ChevronRight"
          class="tree-chevron"
          :size="12"
          aria-hidden="true"
        />
        <component
          :is="props.isFolderOpen(row.node.id) ? FolderOpen : Folder"
          :fill="row.node.hasLevelInstances ? 'currentColor' : 'none'"
          class="tree-folder-icon"
          :size="14"
          aria-hidden="true"
        />
        <span class="tree-label">{{ row.node.name }}</span>
        <RowActionButton
          v-if="addableMainOf(row.node) !== undefined"
          class="add"
          :label="t('entities.addOf', { name: row.node.name })"
          muted
          @click.stop="addEntityOf(row.node)"
        >
          <Plus :size="14" />
        </RowActionButton>
      </li>
      <li
        v-else-if="row.kind === 'main' && row.node.isPlayer"
        class="tree-row tree-main tree-player row player-row"
        :class="{ 'is-selected': isPlayerSelected() }"
        :style="indentOf(row.depth)"
        :data-selected="isPlayerSelected() ? 'true' : 'false'"
        data-player-row
        @click="emit('selectPlayer', $event)"
        @mouseenter="hoverPlayer(true)"
        @mouseleave="hoverPlayer(false)"
      >
        <ArxLogoIcon class="tree-script-icon" :size="14" />
        <span class="name">{{ row.node.name }}</span>
        <span
          v-if="props.isMainEdited(row.node)"
          class="edited"
          aria-hidden="true"
          v-tooltip="t('entities.playerScriptEdited')"
        />
        <RowActionButton class="jump" :label="t('entities.jumpToPlayer')" muted @click.stop="emit('jumpPlayer')">
          <ScanSearch :size="14" />
        </RowActionButton>
        <RowActionButton
          class="from-camera"
          :label="t('entities.playerToCamera')"
          muted
          @click.stop="emit('setSpawnToCamera')"
        >
          <Camera :size="14" />
        </RowActionButton>
        <RowActionButton
          class="scripts"
          :label="t('entities.editPlayerScript')"
          muted
          @click.stop="emit('openMain', row.node)"
        >
          <CodeXml :size="14" />
        </RowActionButton>
      </li>
      <li
        v-else-if="row.kind === 'main'"
        class="tree-row tree-main"
        :data-scripts-edited="props.isMainEdited(row.node) ? 'true' : undefined"
        :style="indentOf(row.depth)"
      >
        <ArxLogoIcon class="tree-script-icon" :size="14" />
        <span class="tree-label">{{ row.node.name }}</span>
        <span class="script-markers">
          <span class="script-error-slot">
            <span
              v-if="props.scriptErrorsOf(row.node.path) > 0"
              class="script-errors"
              :data-script-errors="props.scriptErrorsOf(row.node.path)"
              v-tooltip="t('entities.mainScriptErrors')"
            >
              <span class="error-dot" aria-hidden="true" />
              <span class="error-count">{{ props.scriptErrorsOf(row.node.path) }}</span>
            </span>
          </span>
          <span class="script-appearance-slot">
            <span
              v-if="props.appearanceIssueTextsOf(row.node.path).length > 0"
              class="script-appearance"
              :data-script-appearance="props.appearanceIssueTextsOf(row.node.path).length"
              v-tooltip="props.appearanceIssueTextsOf(row.node.path).join('; ')"
            >
              <TriangleAlert :size="11" aria-hidden="true" />
              <span class="appearance-count">{{ props.appearanceIssueTextsOf(row.node.path).length }}</span>
            </span>
          </span>
          <span class="script-edited-slot">
            <span
              v-if="props.isMainEdited(row.node)"
              class="edited"
              aria-hidden="true"
              v-tooltip="t('entities.mainScriptEdits')"
            />
          </span>
        </span>
        <span class="jump-spacer" aria-hidden="true" />
        <RowActionButton
          class="scripts"
          :label="t('entities.editMainOf', { name: row.node.name })"
          muted
          @click.stop="emit('openMain', row.node)"
        >
          <CodeXml :size="14" />
        </RowActionButton>
        <span class="jump-spacer" aria-hidden="true" />
      </li>
      <li
        v-else
        class="tree-row row instance-row"
        :class="{ 'is-selected': isSelected(row.node) }"
        :style="indentOf(row.depth)"
        :data-selected="selectedAttributeOf(row.node)"
        :data-entity-index="row.node.entityIndex"
        :data-scripts-edited="props.isInstanceEdited(row.node) ? 'true' : undefined"
        @click="emit('selectInstance', row.node, $event)"
        @mouseenter="hoverInstance(row.node, true)"
        @mouseleave="hoverInstance(row.node, false)"
      >
        <ArxLogoIcon class="tree-script-icon" :size="14" />
        <span class="name">{{ row.node.entityName }}</span>
        <span class="script-markers">
          <span class="script-error-slot">
            <span
              v-if="props.scriptErrorsOf(row.node.instancePath) > 0"
              class="script-errors"
              :data-script-errors="props.scriptErrorsOf(row.node.instancePath)"
              v-tooltip="t('entities.instanceScriptErrors')"
            >
              <span class="error-dot" aria-hidden="true" />
              <span class="error-count">{{ props.scriptErrorsOf(row.node.instancePath) }}</span>
            </span>
          </span>
          <span class="script-appearance-slot">
            <span
              v-if="props.appearanceIssueTextsOf(row.node.instancePath).length > 0"
              class="script-appearance"
              :data-script-appearance="props.appearanceIssueTextsOf(row.node.instancePath).length"
              v-tooltip="props.appearanceIssueTextsOf(row.node.instancePath).join('; ')"
            >
              <TriangleAlert :size="11" aria-hidden="true" />
              <span class="appearance-count">{{ props.appearanceIssueTextsOf(row.node.instancePath).length }}</span>
            </span>
          </span>
          <span class="script-edited-slot">
            <span
              v-if="props.isInstanceEdited(row.node)"
              class="edited"
              aria-hidden="true"
              v-tooltip="t('entities.instanceScriptEdits')"
            />
          </span>
        </span>
        <RowActionButton
          v-if="row.node.entityIndex !== undefined"
          class="jump"
          :label="t('entities.jumpToEntity', { name: row.node.entityName })"
          muted
          @click.stop="emit('jumpInstance', row.node)"
        >
          <ScanSearch :size="14" />
        </RowActionButton>
        <RowActionButton
          class="scripts"
          :label="t('entities.editScriptsOf', { name: row.node.entityName })"
          muted
          @click.stop="emit('openInstance', row.node)"
        >
          <CodeXml :size="14" />
        </RowActionButton>
        <RowActionButton
          v-if="row.node.entityIndex !== undefined"
          class="row-delete"
          :label="t('entities.deleteEntity', { name: row.node.entityName })"
          muted
          danger
          @click.stop="emit('deleteInstance', row.node)"
        >
          <Trash2 :size="14" />
        </RowActionButton>
      </li>
    </template>
  </ul>
</template>

<style scoped lang="scss">
@use '../../../palette' as *;

.tree-rows {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 2px 0 0;
  list-style: none;
}

.tree-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 3px 6px;
  border-radius: 3px;
  cursor: pointer;

  &:hover,
  &.is-hovered {
    background: $surface-panel;
  }

  &.is-selected {
    background-color: rgba($accent, 0.15);
  }

  .tree-label,
  .name {
    flex: 1;
    overflow: hidden;
    color: $text;
    font-size: 12px;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .edited {
    flex: none;
    width: 6px;
    height: 6px;
    background: $accent;
    border-radius: 50%;
  }

  .script-markers {
    display: inline-flex;
    flex: none;
    gap: 4px;
    align-items: center;
  }

  .script-error-slot,
  .script-appearance-slot,
  .script-edited-slot {
    display: inline-flex;
    flex: none;
    align-items: center;
  }

  .script-error-slot {
    width: 24px;
  }

  .script-appearance-slot {
    width: 26px;
  }

  .script-edited-slot {
    width: 6px;
    justify-content: center;
  }

  .script-errors {
    display: inline-flex;
    flex: none;
    gap: 3px;
    align-items: center;
    color: $diagnostic-error;
    font-size: 10px;
    font-variant-numeric: tabular-nums;
    line-height: 1;

    .error-dot {
      width: 6px;
      height: 6px;
      background: $diagnostic-error;
      border-radius: 50%;
    }
  }

  .script-appearance {
    display: inline-flex;
    flex: none;
    gap: 2px;
    align-items: center;
    color: $diagnostic-warning;
    font-size: 10px;
    font-variant-numeric: tabular-nums;
    line-height: 1;
  }

  .jump-spacer {
    flex: none;
    width: 20px;
    height: 20px;
  }
}

.tree-main:not(.tree-player) {
  cursor: default;

  &:hover {
    background: transparent;
  }
}

.tree-chevron,
.tree-folder-icon,
.tree-script-icon {
  flex: 0 0 auto;
  color: $text-subtle;
}

.tree-script-icon {
  color: $text-icon;
}

.tree-main .tree-script-icon {
  color: $accent;
}

.tree-main .tree-label {
  color: $text;
}
</style>
