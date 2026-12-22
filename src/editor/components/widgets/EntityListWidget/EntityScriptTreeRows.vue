<script setup lang="ts">
import { Camera, ChevronDown, ChevronRight, CodeXml, Folder, FolderOpen, Plus, ScanSearch } from 'lucide-vue-next'
import ArxLogoIcon from '../../ArxLogoIcon.vue'
import RowActionButton from '../../RowActionButton.vue'
import { selectionStore } from '../../../modules/selection/selectionStore.ts'
import type {
  EntityScriptFolderNode,
  EntityScriptInstanceNode,
  EntityScriptMainNode,
  EntityScriptTreeRow,
} from '../../../modules/level/entities/entityScriptTree.ts'

/**
 * The visible rows of one folder of the interactive tree.
 */
const props = defineProps<{
  readonly rows: readonly EntityScriptTreeRow[]
  readonly isFolderOpen: (folder: string) => boolean
  readonly isMainEdited: (main: EntityScriptMainNode) => boolean
  readonly isInstanceEdited: (instance: EntityScriptInstanceNode) => boolean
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
 * Reads the only main of a folder, when the folder can add an entity.
 *
 * @param folder The folder to read.
 *
 * @returns The main script, or `undefined` when the folder has none or several, or belongs to the player.
 */
function soleMainOf(folder: EntityScriptFolderNode): EntityScriptMainNode | undefined {
  if (folder.id === 'player' || folder.id.startsWith('player/') || folder.mains.length !== 1) {
    return undefined
  }

  return folder.mains[0]
}

/**
 * Adds an entity of the only main of a folder.
 *
 * @param folder The folder to add an entity to.
 */
function addEntityOf(folder: EntityScriptFolderNode): void {
  const main = soleMainOf(folder)

  if (main === undefined) {
    return
  }

  emit('addEntity', main)
}
</script>

<template>
  <ul class="tree-rows">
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
          v-if="soleMainOf(row.node) !== undefined"
          class="add"
          :label="`Add an entity of ${row.node.name}`"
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
      >
        <ArxLogoIcon class="tree-script-icon" :size="14" />
        <span class="name">{{ row.node.name }}</span>
        <span
          v-if="props.isMainEdited(row.node)"
          class="edited"
          aria-hidden="true"
          v-tooltip="`The player script is edited`"
        />
        <RowActionButton class="jump" label="Jump to the player" muted @click.stop="emit('jumpPlayer')">
          <ScanSearch :size="14" />
        </RowActionButton>
        <RowActionButton
          class="from-camera"
          label="Put the spawn where the camera stands"
          muted
          @click.stop="emit('setSpawnToCamera')"
        >
          <Camera :size="14" />
        </RowActionButton>
        <RowActionButton class="scripts" label="Edit the player script" muted @click.stop="emit('openMain', row.node)">
          <CodeXml :size="14" />
        </RowActionButton>
      </li>
      <li v-else-if="row.kind === 'main'" class="tree-row tree-main" :style="indentOf(row.depth)">
        <ArxLogoIcon class="tree-script-icon" :size="14" />
        <span class="tree-label">{{ row.node.name }}</span>
        <span
          v-if="props.isMainEdited(row.node)"
          class="edited"
          aria-hidden="true"
          v-tooltip="`The main script of ${row.node.name} is edited`"
        />
        <RowActionButton
          class="scripts"
          :label="`Edit the main script of ${row.node.name}`"
          muted
          @click.stop="emit('openMain', row.node)"
        >
          <CodeXml :size="14" />
        </RowActionButton>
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
      >
        <ArxLogoIcon class="tree-script-icon" :size="14" />
        <span class="name">{{ row.node.entityName }}</span>
        <span
          v-if="props.isInstanceEdited(row.node)"
          class="edited"
          aria-hidden="true"
          v-tooltip="`The script of ${row.node.entityName} is edited`"
        />
        <RowActionButton
          v-if="row.node.entityIndex !== undefined"
          class="jump"
          :label="`Jump to entity ${row.node.entityName}`"
          muted
          @click.stop="emit('jumpInstance', row.node)"
        >
          <ScanSearch :size="14" />
        </RowActionButton>
        <RowActionButton
          class="scripts"
          :label="`Edit the scripts of ${row.node.entityName}`"
          muted
          @click.stop="emit('openInstance', row.node)"
        >
          <CodeXml :size="14" />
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

  &:hover {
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
