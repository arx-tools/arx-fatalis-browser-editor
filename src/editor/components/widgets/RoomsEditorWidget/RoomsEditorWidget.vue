<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue'
import { Eye, EyeOff, Grid3x3, LoaderCircle, UndoDot, WandSparkles } from 'lucide-vue-next'
import CodeMirrorEditor from '../../codeEditor/CodeMirrorEditor.vue'
import CodeEditorFooter from '../../codeEditor/CodeEditorFooter.vue'
import ToggleButton from '../../ToggleButton.vue'
import RenamePopup from '../../RenamePopup.vue'
import type { RenamePopupRequest } from '../../renamePopup.ts'
import { t } from '../../../modules/i18n/i18n.ts'
import { levelStore } from '../../../modules/level/edit/levelStore.ts'
import {
  currentMapId,
  currentMapSettings,
  isAdditiveRoomsSourceOf,
  roomsSourceOfMap,
} from '../../../modules/level/source/maps.ts'
import { DIAGNOSTIC_LANE_WIDTH, type CodeDiagnostic } from '../../../modules/editorText/diagnostics.ts'
import { isRoomsWhitespaceVisible } from '../../../modules/roomsDsl/editorPrefs.ts'
import { isExportGridVisible, isWireframeVisible } from '../shared/levelDisplay.ts'
import { selectionStore, SPAWN_ITEM, type SelectionItem } from '../../../modules/selection/selectionStore.ts'
import { expandFacesToModelFacesOf } from '../../../modules/selection/modelFaceExpansion.ts'
import { highlightRooms } from '../../../modules/roomsDsl/highlight.ts'
import {
  clearScriptPreview,
  isScriptPreviewOn,
  scriptPreview,
  setScriptPreview,
} from '../../../modules/roomsDsl/scriptPreview.ts'
import type { RoomsLineElement } from '../../../../generator/roomsDsl/build.ts'
import { registerLevelTexture } from '../../../modules/level/edit/levelTextures.ts'
import { draftStatisticsOf } from '../../../modules/roomsDsl/roomsDraft.ts'
import { roomsCompletionSourceOf } from '../../../modules/roomsDsl/completions.ts'
import { bytesOf, textureCatalog } from '../../../modules/textures/textureCatalog.ts'
import type { TextureEntry } from '../../../modules/textures/textureEntry.ts'
import { quotedTextureNameOf, textureTokensOf, type TextureToken } from '../../../modules/roomsDsl/textureTokens.ts'
import { textureOptionsOf, textureThumbnailsOf } from '../../../modules/roomsDsl/textureThumbnails.ts'
import { prettifyRoomsOf } from '../../../modules/roomsDsl/prettify.ts'
import {
  definitionJumpsOf,
  renamesOf,
  variableTooltipsOf,
  type RoomsRenameRequest,
} from '../../../modules/roomsDsl/symbolActions.ts'
import { definePreviewIconsOf } from '../../../modules/roomsDsl/definePreviewIcon.ts'
import { jumpTargetHighlightsOf, occurrenceHighlightsOf } from '../../../modules/roomsDsl/symbolHighlights.ts'
import type { FoldMark } from '../../../modules/editorText/foldBlocks.ts'
import ResetSourceDialog from './ResetSourceDialog.vue'
import RoomsTexturePickerPopup from './RoomsTexturePickerPopup.vue'
import { useRoomsSourceEditor } from './useRoomsSourceEditor.ts'

/**
 * The sample of the placeholder: the shortest `.rooms` file that builds a lit room.
 *
 * @remarks
 * The placeholder is a hint, not content: it stays grey until the author types, and the first keystroke replaces it.
 */
const PLACEHOLDER = `define room {
  floor arx aliciaroom_mur02.jpg
  wall arx aliciaroom_mur02.jpg
  ceiling arx aliciaroom_mur02.jpg
}

room add 500 350 500 room
with light`

/**
 * The source the level was built from, when the editor made the level from one.
 *
 * @remarks
 * A blank level is the editor's own source: the field opens with the text of it, so the author sees the definition the
 * place came from (2026-12-05, the owner). A level of the game and a zip have no such source, and the field opens on the
 * page of the author.
 */
const levelSource = computed(() => {
  return roomsSourceOfMap(currentMapId.value) ?? ''
})

/**
 * The folds of the source the author left collapsed, as the marks the field reads on its mount.
 */
const folds = ref<readonly FoldMark[]>([])

/**
 * Whether the source is putting back the steps of the history in one batch.
 */
const isResettingHistory = ref(false)

/**
 * The fingerprint of the level the widget writes its draft for.
 *
 * @remarks
 * A draft belongs to a level, so the widget follows the level store: the level that finishes loading brings its own
 * text to the field, and the draft of the one before goes with its widget.
 */
const fingerprint = computed(() => {
  return levelStore.map.value?.fingerprint
})

/**
 * The text of the editor: the source of the widget.
 */
const text = ref('')

/**
 * The numbers of the status bar.
 */
const statistics = computed(() => {
  return draftStatisticsOf(text.value)
})

/**
 * The number of the lines of the field.
 *
 * @remarks
 * An empty page is one line, the one the caret stands on: the gutter shows a `1` beside it, the way every editor does.
 * The status bar keeps the count of the text (an empty draft is no line), so the two numbers differ only there.
 */
const lineCount = computed(() => {
  return Math.max(1, statistics.value.lines)
})

/**
 * The width of the gutter: the digits of the last line, and the air on the two sides of them.
 *
 * @remarks
 * A monospace digit is one `ch`, so the width follows the count: a draft of a thousand lines takes four digits and the
 * gutter grows with it, and the source keeps the rest of the widget.
 */
const gutterWidth = computed(() => {
  const digits = Math.max(2, lineCount.value.toString().length)
  const sides = 15 + DIAGNOSTIC_LANE_WIDTH

  return `calc(${digits}ch + ${sides}px)`
})

/**
 * The textures of the level the completion offers, with the source of each: a name of the game and a name of the level
 * are two choices, so the author says which one they mean (2026-12-10, the owner).
 */
const completionTextures = computed(() => {
  return textureCatalog.entries.value.map((entry) => {
    return { name: entry.name, source: entry.source, entry }
  })
})

/**
 * The source of the completion of the field: the words of the format, the names the source defines and the textures.
 */
const completionSource = roomsCompletionSourceOf(() => {
  return completionTextures.value
})

/**
 * The renderer of the list that puts the picture of a texture before the name of the choice.
 */
const completionAddToOptions = textureOptionsOf()

/**
 * The picker of a texture of the source, with the place of the popup of it.
 */
const picker = ref<{ readonly token: TextureToken; readonly left: number; readonly top: number } | null>(null)

/**
 * The pieces of the source, with the colour of each.
 *
 * @remarks
 * The shared editor draws the pieces under the text of the field (2026-12-06, the owner: the one editor of the two). A
 * layer that dropped one character would move every word of the line it is on, so the pieces cover the source without a
 * gap.
 */
const segments = computed(() => {
  return highlightRooms(text.value)
})

/**
 * Switches the marks of the whitespace.
 */
function toggleWhitespace(): void {
  isRoomsWhitespaceVisible.value = !isRoomsWhitespaceVisible.value
}

/**
 * Whether the editor can take a text: it needs a level to hang the draft on.
 */
const isReady = computed(() => {
  return fingerprint.value !== undefined
})

/**
 * Whether the source of the level is one the editor can reset the text to.
 *
 * @remarks
 * A blank map is built from a source of the editor's own (the preset of the editor), so its text has an original to go
 * back to. A level of the game and a zip have no such source: their `.rooms` page starts empty, and there is no text of
 * a file to restore (2026-12-12, the owner: the reset of a blank level).
 */
const hasLevelSource = computed(() => {
  return levelSource.value !== ''
})

/**
 * Whether the source adds to the level of its files, instead of replacing it.
 *
 * @remarks
 * A blank level's own source replaces the level. A level of the game or of a zip adds to the faces of its files, and a
 * zip of a blank level carries its own mode (TODO 451, 2026-12-17, the owner).
 */
const sourceAddsToLevel = computed(() => {
  return isAdditiveRoomsSourceOf(currentMapId.value, currentMapSettings.value)
})

/**
 * The message of the last rebuild, when the source was not a level.
 *
 * @remarks
 * The build is the strict entry of the format: a source with a problem does not touch the level, and the author has to
 * see which line the problem is on. The footer reads it, and the tooltip of the footer has the whole sentence.
 */
const rebuildError = ref('')

/**
 * The core of the editor, so a picked face of the level can reveal the line of its room in the source.
 */
const core = useTemplateRef<InstanceType<typeof CodeMirrorEditor>>('core')

/**
 * Puts the caret on the place of a problem of the source.
 *
 * @remarks
 * The footer of the editor lists the problems; a click on one of them sends the place here, the field takes the focus,
 * and the caret stands on the word of the problem, so the author types where the mistake is (2026-12-07, the owner).
 *
 * @param diagnostic The problem the author clicked.
 */
function goToProblem(diagnostic: CodeDiagnostic): void {
  core.value?.revealPosition(diagnostic.line, diagnostic.column)
}

/**
 * The line of every room of the last level the source built: the index of a room says which line made it.
 *
 * @remarks
 * A level that takes the source on it (a level of the files) has rooms of its own before the source's: their place in the
 * list is empty, and a picked face of one of them has no line to jump to (2026-12-13, the owner).
 */
const roomLines = ref<ReadonlyArray<number | undefined>>([])

/**
 * Shows the line of the room of a picked face of the level.
 *
 * @remarks
 * The room inspector, the walkable view and the texture fill all pick the polygons through the selection store: the room
 * of the first one says which `room add` of the source made the face, and the editor jumps there (2026-12-06, the owner:
 * the debug of the tile size).
 */
watch(
  () => {
    return selectionStore.faces.value
  },
  (polygons) => {
    if (polygons.size === 0) {
      return
    }

    const map = levelStore.map.value

    if (map === undefined) {
      return
    }

    const first = polygons.values().next().value

    if (first === undefined) {
      return
    }

    const polygon = map.polygons[first]

    if (polygon === undefined) {
      return
    }

    const line = roomLines.value[polygon.room - 1]

    if (line !== undefined) {
      core.value?.revealLine(line)
    }
  },
)

/**
 * The level element of every line of the last level the source built: the box of a `room add`, the box of a `room
 * remove` and the light of a `with light`.
 */
const elements = ref<readonly RoomsLineElement[]>([])

/**
 * The number of the level's lights before the ones of the source.
 *
 * @remarks
 * A level that takes the source on it (a level of the files) has lights of its own: the light of a `with light` line is
 * the index of the source's light plus this number in the lights of the level (2026-12-13, the owner).
 */
const lightOffset = ref(0)

/**
 * The lines of the source the caret and the selection touch, from one.
 */
const caretLines = ref<readonly number[]>([])

/**
 * Follows the lines the author stands on.
 *
 * @param lines The lines the caret and the selection touch, from one.
 */
function onLines(lines: readonly number[]): void {
  caretLines.value = lines
}

/**
 * The tooltip of the script-preview switch: what the next click does.
 */
const scriptPreviewTooltip = computed<string>(() => {
  if (isScriptPreviewOn.value) {
    return t('roomsEditor.previewHide')
  }

  return t('roomsEditor.previewShow')
})

/**
 * The tooltip of the export-grid switch: what the next click does.
 */
const exportGridTooltip = computed<string>(() => {
  if (isExportGridVisible.value) {
    return t('roomsEditor.exportGridHide')
  }

  return t('roomsEditor.exportGridShow')
})

/**
 * Switches the mark of the lines of the caret.
 *
 * @param value Whether the views show the element of the line.
 */
function toggleScriptPreview(value: boolean): void {
  isScriptPreviewOn.value = value
}

/**
 * Turns the export grid of the wireframe on or off.
 *
 * @param value Whether the wireframe shows the polygon boundaries of the baked mesh.
 */
function toggleExportGrid(value: boolean): void {
  isExportGridVisible.value = value

  if (value) {
    return
  }

  const map = levelStore.map.value
  let expanded: ReadonlySet<number> | undefined

  if (map !== undefined) {
    expanded = expandFacesToModelFacesOf(map, selectionStore.faces.value)
  }

  if (expanded === undefined) {
    return
  }

  let spawnItems: SelectionItem[] = []

  if (selectionStore.spawn.value) {
    spawnItems = [SPAWN_ITEM]
  }

  const items: SelectionItem[] = [
    ...Array.from(selectionStore.lights.value, (light) => {
      return { index: light, kind: 'light' as const }
    }),
    ...Array.from(selectionStore.entities.value, (entity) => {
      return { index: entity, kind: 'entity' as const }
    }),
    ...spawnItems,
    ...Array.from(expanded, (face) => {
      return { index: face, kind: 'face' as const }
    }),
  ]

  // the toggle is a view change: only the faces of the selection change, the other kinds stay as they are
  selectionStore.selectMany(items, 'replace')
}

/**
 * Formats the source of the field.
 *
 * @remarks
 * The formatted text goes through the field in one change, so the rebuild and the history see it the way they see a
 * keystroke: the step takes the caret with the text, and the undo and the redo take the formatting back and put it on
 * again as one step.
 */
function prettifySource(): void {
  const formatted = prettifyRoomsOf(text.value)

  if (formatted === text.value) {
    return
  }

  core.value?.replaceRange(0, text.value.length, formatted, false)
}

/**
 * Puts the level element of the lines of the caret on the views, or takes the mark off them.
 *
 * @remarks
 * The switch is the eye of the corner of the field: with it on, the faces the lines of the caret made are drawn in a
 * pastel lilac in the walkable view and in the fixed view, and the light of a `with light` line gets a ring of the same
 * color (2026-12-08, the owner: the mark of the line under the caret, the deleted faces included). The faces are the
 * ones of the source and not of the level, so a box a cut or the union took parts of is whole in the mark.
 */
function updateScriptPreview(): void {
  if (!isScriptPreviewOn.value) {
    clearScriptPreview()

    return
  }

  const lines = new Set(caretLines.value)
  const polygons = []
  const lights = []

  for (const element of elements.value) {
    if (!lines.has(element.line)) {
      continue
    }

    if (element.type === 'light') {
      lights.push(element.light + lightOffset.value)

      continue
    }

    for (const polygon of element.polygons) {
      polygons.push(polygon)
    }
  }

  setScriptPreview({ polygons, lights })
}

watch([isScriptPreviewOn, caretLines, elements, lightOffset], updateScriptPreview)

/**
 * The number of the faces the mark of the lines of the caret holds.
 *
 * @remarks
 * The views draw the mark in their own scene, which a test can not read: the widget says the count of the faces it gave
 * them, so a test of the editor reads that the mark of a line arrived (the attribute the widgets of the walkable view
 * give about their models, 2026-11-30).
 */
const previewFaceCount = computed(() => {
  return scriptPreview.value.polygons.length
})

/**
 * The problems of the last rebuild: the words of the source they point at are underlined, and the gutter marks their
 * lines (2026-12-06, the owner: the inline diagnostics of the `.rooms` editor).
 */
const diagnostics = ref<readonly CodeDiagnostic[]>([])

/**
 * Whether the source has an error: the level is then the valid part of it, and the export says so.
 */
const hasErrors = computed(() => {
  return diagnostics.value.some((diagnostic) => {
    return diagnostic.severity === 'error'
  })
})

/**
 * The problems of the source, as the footer lists them: the count, and the place and the message of every one.
 *
 * @remarks
 * The footer of the shared editor shows the count as a button and opens the list (2026-12-07, the owner): this widget
 * gives the problems and the summary, the line itself is the component's.
 */
const footerSummary = computed(() => {
  if (!isReady.value) {
    return t('roomsEditor.loadLevel')
  }

  return t('roomsEditor.footerSummary', {
    lines: statistics.value.lines,
    characters: statistics.value.characters,
  })
})

/**
 * The source of the editor: the rebuild, the history and the reset of it.
 */
const {
  isResetOpen,
  canResetSource,
  resetTooltip,
  resetExplanation,
  openResetSource,
  closeResetSource,
  resetSource,
  onText,
  onFolds,
  onEditFolds,
  undoInEditor,
  redoInEditor,
} = useRoomsSourceEditor({
  text,
  folds,
  isResettingHistory,
  fingerprint,
  levelSource,
  hasLevelSource,
  sourceAddsToLevel,
  roomLines,
  lightOffset,
  elements,
  diagnostics,
  rebuildError,
  editorOf: () => {
    return core.value
  },
})

/**
 * Opens the texture picker at the box of the thumbnail the pointer pressed.
 *
 * @param token The texture the picker changes.
 * @param rect The box of the thumbnail.
 */
function openTexturePicker(token: TextureToken, rect: DOMRect): void {
  const width = 560
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))

  picker.value = { token, left, top: rect.bottom + 6 }
}

/**
 * Closes the picker of the textures.
 */
function closePicker(): void {
  picker.value = null
}

/**
 * Writes the texture the user picked into the line of the face, in one change of the source.
 *
 * @remarks
 * A face the level paints keeps the source word of its line and takes the name of the picker; a face with another source
 * takes the source of the texture too, so the name is the one the file has. The `off` of an unpainted face becomes the
 * source and the name (2026-12-12, the owner).
 *
 * @param entry The texture of the picker.
 */
async function applyTexturePick(entry: TextureEntry): Promise<void> {
  const currentPicker = picker.value

  if (currentPicker === null) {
    return
  }

  // the paint of the level gets the texture before the source changes, so the faces never draw the placeholder of the
  // generator (the jorge) for the frame the decode takes (2026-12-12, the owner)
  const bytes = await bytesOf(entry)

  if (bytes !== undefined) {
    await registerLevelTexture(entry.name, bytes)
  }

  // the arrows can pick again before the decode of the last one ends: the write goes to the word the picker has now,
  // which the earlier pick may have moved
  const target = picker.value?.token ?? currentPicker.token
  const name = quotedTextureNameOf(entry.name)

  if (target.source === 'off') {
    core.value?.replaceRange(target.from, target.to, `${entry.source} ${name}`, false)
  } else if (target.source === entry.source) {
    core.value?.replaceRange(target.from, target.to, name, false)
  } else {
    // the whole phrase of the source and the name: the old `custom textures <file>` form loses its folder word, so the
    // line of another source is the new form (2026-12-12, the owner)
    core.value?.replaceRange(target.sourceFrom, target.to, `${entry.source} ${name}`, false)
  }

  // the picker stays open to try the textures one after the other (2026-12-12, the owner), and it follows the word
  // the last pick wrote: the next pick writes over the new name, not over the old one
  const written = textureTokensOf(text.value).find((token) => {
    return token.sourceFrom === target.sourceFrom
  })

  if (written !== undefined) {
    picker.value = { ...currentPicker, token: written }
  }
}

/**
 * Closes the picker on the escape of the keyboard, wherever the focus of the page stands.
 *
 * @param event The key of the keyboard.
 */
function onPickerKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && picker.value !== null) {
    event.preventDefault()
    closePicker()
  }
}

globalThis.addEventListener('keydown', onPickerKeydown)

onBeforeUnmount(() => {
  globalThis.removeEventListener('keydown', onPickerKeydown)
})

/**
 * The name the author is renaming, with the places of it and the box its editor opens at.
 */
const rename = ref<RenamePopupRequest | null>(null)

/**
 * Opens the input of a rename at the name the author pressed `F2` on.
 *
 * @param request The name of the editor, with the places of it.
 */
function openRename(request: RoomsRenameRequest): void {
  let label = request.name

  if (request.group === 'variable') {
    label = `$${request.name}`
  }

  rename.value = {
    name: request.name,
    label,
    count: request.count,
    left: request.left,
    top: request.top,
    invalidPattern: /[\s"#$'{}]/u,
    apply: request.apply,
  }
}

/**
 * Closes the input of a rename without writing the name.
 */
function closeRename(): void {
  rename.value = null
}

/**
 * The thumbnails of the textures beside the names of the source and the picker they open, the icon of the room of a
 * definition, the jump to the `define` of a name, the tooltip of a variable value, and the rename of a name.
 */
const extraExtensions = [
  textureThumbnailsOf(openTexturePicker),
  definePreviewIconsOf(),
  occurrenceHighlightsOf(),
  jumpTargetHighlightsOf(),
  definitionJumpsOf(),
  variableTooltipsOf(),
  renamesOf(openRename),
]

onBeforeUnmount(() => {
  clearScriptPreview()
})
</script>

<template>
  <div class="RoomsEditorWidget" :data-preview-faces="previewFaceCount" :data-ready="isReady">
    <Teleport to="body">
      <div v-if="isResettingHistory" class="history-reset-cover" role="status" aria-live="polite">
        <p class="history-reset-message">
          <LoaderCircle class="spinner" :size="16" aria-hidden="true" />
          {{ t('roomsEditor.restoring') }}
        </p>
      </div>
    </Teleport>
    <CodeMirrorEditor
      ref="core"
      :key="fingerprint"
      language="rooms"
      :text="text"
      :segments="segments"
      :folds="folds"
      :completion-source="completionSource"
      :completion-add-to-options="completionAddToOptions"
      :extra-extensions="extraExtensions"
      :line-count="lineCount"
      :gutter-width="gutterWidth"
      :diagnostics="diagnostics"
      :whitespace-visible="isRoomsWhitespaceVisible"
      :disabled="!isReady || isResettingHistory"
      :placeholder="PLACEHOLDER"
      :field-label="t('roomsEditor.source')"
      comment-prefix="#"
      host-history
      @update:text="onText"
      @update:lines="onLines"
      @update:folds="onFolds"
      @update:edit-folds="onEditFolds"
      @undo="undoInEditor"
      @redo="redoInEditor"
    />
    <!-- the switch of the mark of the line of the caret: a reading aid of the source, off by default, in the corner of
    the field, the way the magnet of the walkable view sits in the corner of the canvas (2026-12-08, the owner) -->
    <ToggleButton
      class="export-grid-toggle"
      :label="t('roomsEditor.exportGrid')"
      :pressed="isExportGridVisible"
      :tooltip="exportGridTooltip"
      :disabled="!isReady || !isWireframeVisible"
      @update:pressed="toggleExportGrid"
    >
      <Grid3x3 :size="15" aria-hidden="true" />
    </ToggleButton>
    <ToggleButton
      class="preview-toggle"
      :label="t('roomsEditor.visualize')"
      :pressed="isScriptPreviewOn"
      :tooltip="scriptPreviewTooltip"
      :disabled="!isReady"
      @update:pressed="toggleScriptPreview"
    >
      <component :is="isScriptPreviewOn ? Eye : EyeOff" :size="15" aria-hidden="true" />
    </ToggleButton>
    <CodeEditorFooter
      :diagnostics="diagnostics"
      :error="rebuildError"
      :summary="footerSummary"
      :whitespace-visible="isRoomsWhitespaceVisible"
      :partial="hasErrors"
      :whitespace-label="t('diagnostics.whitespace')"
      @toggle-whitespace="toggleWhitespace"
      @go-to="goToProblem"
    >
      <!-- the reset of the source of a blank level: an action of the field, at the right edge of its footer -->
      <template v-if="isReady" #actions>
        <button
          type="button"
          class="prettify-source"
          :aria-label="t('roomsEditor.prettify')"
          :disabled="!isReady || isResettingHistory"
          v-tooltip="t('roomsEditor.prettify')"
          @click="prettifySource"
        >
          <WandSparkles :size="12" />
        </button>
        <button
          type="button"
          class="reset-source"
          :aria-label="t('roomsEditor.reset')"
          :disabled="!canResetSource"
          v-tooltip="resetTooltip"
          @click="openResetSource"
        >
          <UndoDot :size="12" />
        </button>
      </template>
    </CodeEditorFooter>
    <!-- the reset asks first: it drops the history of the level with the text of the source -->
    <ResetSourceDialog
      v-if="isResetOpen"
      :explanation="resetExplanation"
      @close="closeResetSource"
      @reset="resetSource"
    />
    <RoomsTexturePickerPopup
      v-if="picker !== null"
      :current-name="picker.token.name"
      :current-source="picker.token.source"
      :left="picker.left"
      :top="picker.top"
      @pick="applyTexturePick"
      @close="closePicker"
    />
    <!-- the input of the rename of a name: F2 opens it on the name the caret stands on, and Enter writes the new name
    into every place of it (2026-12-12, the owner) -->
    <Teleport to="body">
      <RenamePopup v-if="rename !== null" :request="rename" input-id="rooms-rename-input" @close="closeRename" />
    </Teleport>
  </div>
</template>

<style scoped lang="scss" src="./roomsEditorWidget.scss"></style>
