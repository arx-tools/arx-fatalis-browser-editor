<script setup lang="ts">
import { ClipboardPaste, Copy, Trash2 } from 'lucide-vue-next'
import { computed } from 'vue'
import KeyHint from '../../KeyHint.vue'
import SectionTitle from '../../SectionTitle.vue'
import WidgetHeading from '../../WidgetHeading.vue'
import TextureGroupList from '../shared/TextureGroupList.vue'
import { formatCount } from '../../../modules/format.ts'
import { mapLabelOf } from '../../../modules/level/source/maps.ts'
import { isMacKeyboard } from '../../../modules/keyboard/keyboard.ts'
import { clearClipboard, clipboardInfo, copySelection, pasteSelection } from '../../../modules/selection/clipboard.ts'
import { selectionStore } from '../../../modules/selection/selectionStore.ts'

/**
 * The inspector of the clipboard: what the last copy took, and the buttons that use it.
 *
 * @remarks
 * The clipboard of the editor is a state of its own (TODO 303): the Selection Inspector shows the selection, and the
 * paste reads the clipboard, so a `Ctrl+V` before the copy holds nothing, and a copy from another level is not visible
 * anywhere. This widget says what a paste would put in: the level the faces came from, their number with the quads and
 * the triangles, the rooms, the box they take, and the textures they draw with. The paste writes the same step the key
 * writes, and the clear empties the clipboard without touching the level.
 */
const props = defineProps<{
  /**
   * The label of the widget, from the definition registry.
   */
  readonly label: string
}>()

/**
 * The state of the clipboard, as the module counts it.
 */
const info = clipboardInfo

/**
 * The name of the primary modifier on this machine, for the labels and the tooltips.
 *
 * @remarks
 * `⌘` on an Apple keyboard, `Ctrl` everywhere else: the same name the help of the keys and the undo buttons write.
 */
let primary = 'Ctrl'

if (isMacKeyboard()) {
  primary = '⌘'
}

/**
 * The labels of the copy and the paste buttons: the name of the action and the key of it.
 */
const copyLabel = `Copy (${primary}+C)`
const pasteLabel = `Paste (${primary}+V)`

/**
 * Whether the selection has something the copy can take: a face, a light or an entity.
 */
const canCopy = computed<boolean>(() => {
  return (
    selectionStore.faces.value.size > 0 ||
    selectionStore.lights.value.size > 0 ||
    selectionStore.entities.value.size > 0
  )
})

/**
 * The tooltip of the paste button: what a paste does, and where it lands on another level.
 */
const pasteTooltip = computed<string>(() => {
  return `Paste the content of the clipboard (${primary}+V); on another level it lands at the player`
})

/**
 * The count of the faces of one kind, with the word of it.
 *
 * @param count The number of the faces.
 * @param word The word one face of the kind takes in the singular.
 *
 * @returns The count with the word, plural or not.
 */
function facesOf(count: number, word = 'face'): string {
  if (count === 1) {
    return `${formatCount(count)} ${word}`
  }

  return `${formatCount(count)} ${word}s`
}

/**
 * One corner of the box, as the fields of the camera form write the place.
 *
 * @param x The first number of the corner.
 * @param y The second number of the corner.
 * @param z The third number of the corner.
 *
 * @returns The three numbers, two decimals each.
 */
function cornerLabelOf(x: number, y: number, z: number): string {
  return `${x.toFixed(2)} ${y.toFixed(2)} ${z.toFixed(2)}`
}

/**
 * The label of the level the faces were copied from, like `Level 11`.
 *
 * @remarks
 * The clipboard keeps the id of the level, because the map itself may be gone by the time the line is read: a copy on
 * another level says which level the faces left behind.
 */
const sourceLabel = computed<string>(() => {
  const { source } = info.value

  if (source === undefined) {
    return ''
  }

  return mapLabelOf(source)
})

/**
 * The line of the faces: their number, and the quads and the triangles they are.
 */
const facesLabel = computed<string>(() => {
  const { faceCount, quadCount, triangleCount } = info.value

  return `${facesOf(faceCount)}, ${facesOf(quadCount, 'quad')} and ${facesOf(triangleCount, 'triangle')}`
})

/**
 * The line of the box: the two corners of the faces, in the units of the level.
 */
const boxLabel = computed<string>(() => {
  const { box } = info.value

  if (box === undefined) {
    return ''
  }

  const min = cornerLabelOf(box.minX, box.minY, box.minZ)
  const max = cornerLabelOf(box.maxX, box.maxY, box.maxZ)

  return `${min} .. ${max}`
})

/**
 * The line of the textures: how many of them the faces draw with.
 */
const textureCountLabel = computed<string>(() => {
  if (info.value.textureCount === 1) {
    return '1 texture'
  }

  return `${formatCount(info.value.textureCount)} textures`
})

/**
 * Copies the selection into the clipboard: the step of `Ctrl+C`.
 */
function copy(): void {
  copySelection()
}

/**
 * Pastes the content of the clipboard: the step of `Ctrl+V`.
 */
function paste(): void {
  pasteSelection()
}

/**
 * Empties the clipboard.
 */
function clear(): void {
  clearClipboard()
}
</script>

<template>
  <div class="ClipboardWidget" :data-empty="info.isEmpty ? 'yes' : 'no'">
    <WidgetHeading :label="props.label" />

    <div class="actions">
      <button
        class="step clear"
        type="button"
        data-action="clear-clipboard"
        :disabled="info.isEmpty"
        aria-label="Clear the clipboard"
        v-tooltip="'Empty the clipboard; the faces, lights and entities the level has stay where they are'"
        @click="clear"
      >
        <Trash2 :size="14" aria-hidden="true" />
      </button>
      <button
        class="step"
        type="button"
        data-action="copy-clipboard"
        :disabled="!canCopy"
        :aria-label="copyLabel"
        v-tooltip="copyLabel"
        @click="copy"
      >
        <Copy :size="14" aria-hidden="true" />
        <span class="label">Copy <KeyHint :text="`${primary}+C`" /></span>
      </button>
      <button
        class="step"
        type="button"
        data-action="paste-clipboard"
        :disabled="info.isEmpty"
        :aria-label="pasteLabel"
        v-tooltip="pasteTooltip"
        @click="paste"
      >
        <ClipboardPaste :size="14" aria-hidden="true" />
        <span class="label">Paste <KeyHint :text="`${primary}+V`" /></span>
      </button>
    </div>

    <p v-if="info.isEmpty" class="empty">The clipboard is empty. Copy a selection with {{ primary }}+C.</p>

    <template v-else>
      <dl class="info" data-clipboard-info>
        <dt>Source level</dt>
        <dd data-clipboard-source>{{ sourceLabel }}</dd>
        <dt>Faces</dt>
        <dd data-clipboard-faces>{{ facesLabel }}</dd>
        <dt>Rooms</dt>
        <dd data-clipboard-rooms>{{ formatCount(info.roomCount) }}</dd>
        <dt>Lights</dt>
        <dd data-clipboard-lights>{{ formatCount(info.lightCount) }}</dd>
        <dt>Entities</dt>
        <dd data-clipboard-entities>{{ formatCount(info.entityCount) }}</dd>
        <template v-if="info.group !== undefined">
          <dt>Group</dt>
          <dd data-clipboard-group>{{ info.group.name === '' ? '(no name)' : info.group.name }}</dd>
        </template>
        <dt>Bounds</dt>
        <dd class="box" data-clipboard-box>{{ boxLabel }}</dd>
      </dl>

      <div class="textures" data-clipboard-textures>
        <SectionTitle :value="textureCountLabel">Textures</SectionTitle>
        <TextureGroupList class="groups" :groups="info.groups" />
      </div>
    </template>
  </div>
</template>

<style scoped lang="scss">
@use '../../../palette' as *;
@use '../shared/infoRows' as *;

// The clipboard as an inspector: the source level and the numbers of the faces over the textures they draw with. The
// widget fills the space it is given and scrolls: a copy of many faces has a long list of textures, and the columns of
// the dock must not grow for it.
.ClipboardWidget {
  display: flex;
  flex-direction: column;
  gap: 6px;
  height: 100%;
  padding: 0 8px 8px;
  overflow-y: auto;

  @include info-list;
}

// the three doors of the clipboard: the clear (the trash alone), the copy and the paste; their boxes stay as wide as
// their content, the way the undo and redo buttons do, and the row leaves the rest of the width empty
.actions {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 6px;
}

.step {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  box-sizing: border-box;
  padding: 5px 10px 5px 8px;
  color: $text-icon;
  font: inherit;
  background: $surface-panel;
  border: 1px solid $border;
  border-radius: 4px;
  cursor: pointer;

  &:hover:not(:disabled) {
    color: $text-strong;
    background: $surface-widget;
    border-color: $border-strong;
  }

  &:disabled {
    opacity: 0.45;
    cursor: default;
  }

  .label {
    white-space: nowrap;
  }
}

// the boxes of the faces can not be read in a narrow column: the row takes the two corners and folds the line
.box {
  font-variant-numeric: tabular-nums;
  font-size: 11px;
  text-align: right;
}

.empty {
  margin: 0;
  padding: 2px;
  color: $text-muted;
  font-size: 12px;
}

.textures {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 2px;

  :deep(.SectionTitle) {
    margin-bottom: 3px;
  }

  // the groups sit under the caption of the widget, the way the content of the accordion of the selection inspector is
  // indented (2026-12-01, the owner)
  .groups {
    padding-left: 14px;
  }
}
</style>
