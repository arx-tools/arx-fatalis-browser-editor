<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue'
import { Eye } from 'lucide-vue-next'
import CodeMirrorEditor from '../../codeEditor/CodeMirrorEditor.vue'
import CodeEditorFooter from '../../codeEditor/CodeEditorFooter.vue'
import ToggleButton from '../../ToggleButton.vue'
import { levelStore } from '../../../modules/level/edit/levelStore.ts'
import { currentMapId, roomsSourceOfMap } from '../../../modules/level/source/maps.ts'
import { DIAGNOSTIC_LANE_WIDTH, type CodeDiagnostic } from '../../../modules/editorText/diagnostics.ts'
import { lineColumnOf } from '../../../modules/editorText/lines.ts'
import { isRoomsWhitespaceVisible } from '../../../modules/roomsDsl/editorPrefs.ts'
import { selectionStore } from '../../../modules/selection/selectionStore.ts'
import { highlightRooms } from '../../../modules/roomsDsl/highlight.ts'
import {
  clearScriptPreview,
  isScriptPreviewOn,
  scriptPreview,
  setScriptPreview,
} from '../../../modules/roomsDsl/scriptPreview.ts'
import { rebuildLevelFromRooms, roomsSourceDiagnostics } from '../../../modules/roomsDsl/liveRooms.ts'
import type { RoomsLineElement } from '../../../../generator/roomsDsl/build.ts'
import { history } from '../../../modules/history/history.ts'
import { registerLevelTexture } from '../../../modules/level/edit/levelTextures.ts'
import { createRoomsSourceRecord, editPointOf } from '../../../modules/history/records/roomsSource.ts'
import {
  createRoomsDraftWriter,
  draftStatisticsOf,
  readRoomsDraft,
  type RoomsDraftWriter,
} from '../../../modules/roomsDsl/roomsDraft.ts'
import { readRoomsFolds, writeRoomsFolds } from '../../../modules/roomsDsl/foldStorage.ts'
import { roomsCompletionSourceOf } from '../../../modules/roomsDsl/completions.ts'
import {
  applyRoomsSource,
  clearRoomsSourceApplier,
  setRoomsSourceApplier,
} from '../../../modules/roomsDsl/sourceHistory.ts'
import { bytesOf, entryOfName, textureCatalog } from '../../../modules/textures/textureCatalog.ts'
import type { TextureEntry } from '../../../modules/textures/textureEntry.ts'
import { quotedTextureNameOf, textureTokensOf, type TextureToken } from '../../../modules/roomsDsl/textureTokens.ts'
import { textureOptionsOf, textureThumbnailsOf } from '../../../modules/roomsDsl/textureThumbnails.ts'
import type { FoldMark } from '../../../modules/editorText/foldBlocks.ts'
import TexturePicker from './TexturePicker.vue'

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
 * The writer of the draft, while there is a level.
 */
let writer: RoomsDraftWriter | undefined

/**
 * How long the editor waits after the last keystroke before it rebuilds the level, in milliseconds.
 *
 * @remarks
 * The level of a source is the source: every keystroke is a new level, and a rebuild on every one of them would cut the
 * geometry under the author (and the history, and the selection) at the pace of the typing. The wait is the pause of the
 * author, the same idea as the draft writer's window (2026-12-05, the owner: 500 ms).
 */
const REBUILD_DELAY_IN_MS = 500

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
 */
const roomLines = ref<readonly number[]>([])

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
    return selectionStore.polygons.value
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
 * Switches the mark of the lines of the caret.
 *
 * @param value Whether the views show the element of the line.
 */
function toggleScriptPreview(value: boolean): void {
  isScriptPreviewOn.value = value
}

/**
 * Puts the level element of the lines of the caret on the views, or takes the mark off them.
 *
 * @remarks
 * The switch is the eye of the corner of the field: with it on, the faces the lines of the caret made are drawn in a
 * pastel lilac in the walkable view and in the fixed ones, and the light of a `with light` line gets a ring of the same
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
      lights.push(element.light)

      continue
    }

    for (const polygon of element.polygons) {
      polygons.push(polygon)
    }
  }

  setScriptPreview({ polygons, lights })
}

watch([isScriptPreviewOn, caretLines, elements], updateScriptPreview)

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
    return 'Load a level to write a .rooms draft.'
  }

  return `${statistics.value.lines} lines, ${statistics.value.characters} characters`
})

/**
 * The wait of the rebuild, while the author types.
 */
let rebuildTimer: ReturnType<typeof setTimeout> | undefined

/**
 * Whether a rebuild is running: it bakes and paints the level, and the next one waits for it.
 */
let applying = false

/**
 * Whether a keystroke came while a rebuild was running: the last one runs again when it is done.
 */
let queued = false

/**
 * How many rebuilds were started: the one of a level the author left must not write its message over the next one.
 *
 * @remarks
 * A rebuild bakes the light of the new level, and the bake runs in chunks: an author who types further starts a newer
 * rebuild before the old one answers. The count tells the answer of the older rebuild apart, and it is bumped on a new
 * level too, so a level switch drops the bake of the level before it.
 */
let applyCount = 0

/**
 * The source of the last level the editor built: the `from` of the next step of the history, and the source an undo
 * goes back to.
 */
let lastAppliedSource = ''

/**
 * The source of a step of the history that is being applied: the rebuild it starts does not record a step of its own.
 */
let historySource: string | undefined

/**
 * The place of the caret after the last edit of the source, as an offset from the start of the text.
 *
 * @remarks
 * The step of the source takes the caret with the text, so an undo or a redo puts it back on the place of the change:
 * the caret of the author follows the edit, and the scroll of a large source shows the line that changed (TODO 425).
 * The rebuild reads the caret when it starts, so a keystroke that came while a rebuild was running keeps its own.
 */
let editCaret: number | undefined

/**
 * Puts the textures the source names into the paint of the level, so the rebuild of a step never draws the placeholder
 * of the generator for a frame.
 *
 * @param source The source the step brings back.
 */
async function paintTexturesOf(source: string): Promise<void> {
  for (const token of textureTokensOf(source)) {
    if (token.source === 'off') {
      continue
    }

    const entry = entryOfName(token.name)

    if (entry === undefined) {
      continue
    }

    const bytes = await bytesOf(entry)

    if (bytes !== undefined) {
      await registerLevelTexture(entry.name, bytes)
    }
  }
}

/**
 * Puts a source of the history on the editor, and rebuilds the level from it.
 *
 * @param source The source the step brings back.
 * @param caret The place of the caret in the source, as an offset from the start of the text.
 */
async function applySourceFromHistory(source: string, caret: number): Promise<void> {
  if (text.value === source) {
    return
  }

  // the faces of the source the step brings back must find their textures in the paint: without them the first frame
  // of the rebuild draws the placeholder of the generator (the jorge), the way a pick did before (2026-12-12, the
  // owner)
  await paintTexturesOf(source)

  if (text.value === source) {
    return
  }

  historySource = source
  text.value = source
  writer?.write(source)
  // the step applies a source, and a source records a step: the two are a cycle, and the rebuild comes after this
  // function in the file
  // eslint-disable-next-line no-use-before-define -- the step applies a source, and the rebuild applies the step
  applySource()
  // the field takes the text of the step on the change of the prop: the caret goes after that, so it lands on the place
  // of the step and not on the end of the text the field wrote
  nextTick(() => {
    const place = lineColumnOf(source, caret)

    core.value?.revealPosition(place.line, place.column)
  }).catch(() => {
    // the widget may go while the tick is on its way: there is no field to put the caret on
  })
}

/**
 * Records a change of the source in the history of the editor.
 *
 * @remarks
 * The source is already in the field: the step goes on the history **without running it** (`restoreApplied`). A step
 * that ran would write its source into the field, and the source of the step is the text the rebuild started from, not
 * the text of the moment: an author who typed while the rebuild was running would lose those characters, and the caret
 * of the field would jump to the end of the text it wrote (2026-12-08, the owner: the caret of a large `.rooms` source
 * jumped to the end while typing). The `apply` of the step runs on a redo, where the field has to follow it.
 *
 * @param from The source before the change.
 * @param to The source after the change.
 * @param cursor The place of the caret in the source after the change, as an offset from the start of the text.
 */
function recordSource(from: string, to: string, cursor: number): void {
  const record = createRoomsSourceRecord(from, to, cursor)

  history.restoreApplied({
    label: 'Edit the .rooms source',
    record,
    metadata: true,
    // the step writes to the editor on the screen, not to the widget that recorded it: a layout switch remounts the
    // widget, and the undo of a step of before the switch must reach the new one (2026-12-12, the owner)
    apply: (): void => {
      applyRoomsSource(to, record.cursor)
    },
    revert: (): void => {
      applyRoomsSource(from, editPointOf(from, to))
    },
  })
}

/**
 * Rebuilds the level from the text right away, or says why it can not.
 */
function applySource(): void {
  const map = levelStore.map.value

  if (map === undefined) {
    return
  }

  // the rebuild bakes the light and paints the textures of the level: a second one would write the level while the
  // first still reads it, so the last keystroke waits for it and runs once, with the text of that moment
  if (applying) {
    queued = true

    return
  }

  const source = text.value
  const fromHistory = historySource === source
  // the step of this rebuild takes the caret of the edit it was typed with: a keystroke that came while this rebuild was
  // running leaves its own caret for the next one
  const caret = editCaret ?? core.value?.caretOffset() ?? 0
  editCaret = undefined

  if (fromHistory) {
    historySource = undefined
  }

  applying = true
  applyCount = applyCount + 1
  const generation = applyCount

  rebuildLevelFromRooms(map, source)
    .then((result) => {
      if (generation !== applyCount) {
        return
      }

      rebuildError.value = ''

      if (result.ok) {
        roomLines.value = result.roomLines
        elements.value = result.elements
        diagnostics.value = result.diagnostics

        if (!fromHistory && source !== lastAppliedSource) {
          recordSource(lastAppliedSource, source, caret)
        }

        lastAppliedSource = source
      } else {
        diagnostics.value = result.diagnostics
        rebuildError.value = result.message
      }
    })
    .catch((error: unknown) => {
      if (generation !== applyCount) {
        return
      }

      diagnostics.value = []

      if (error instanceof Error) {
        rebuildError.value = error.message

        return
      }

      rebuildError.value = 'The level could not be rebuilt.'
    })
    .finally(() => {
      applying = false

      if (queued) {
        queued = false
        applySource()
      }
    })
}

/**
 * Rebuilds the level from the text, after the quiet window.
 */
function scheduleRebuild(): void {
  if (rebuildTimer !== undefined) {
    clearTimeout(rebuildTimer)
  }

  rebuildTimer = setTimeout(() => {
    rebuildTimer = undefined
    applySource()
  }, REBUILD_DELAY_IN_MS)
}

/**
 * Moves the editor to the draft of the level it follows.
 *
 * @remarks
 * The writer of the previous level is stopped first, so the last keystrokes land in the draft they were typed for.
 */
function followLevel(): void {
  writer?.stop()
  writer = undefined

  applyCount = applyCount + 1
  queued = false

  if (rebuildTimer !== undefined) {
    clearTimeout(rebuildTimer)
    rebuildTimer = undefined
  }

  rebuildError.value = ''
  diagnostics.value = []
  roomsSourceDiagnostics.value = []
  elements.value = []
  historySource = undefined
  editCaret = undefined

  const level = fingerprint.value

  if (level === undefined) {
    text.value = ''
    folds.value = []
    lastAppliedSource = ''

    return
  }

  folds.value = readRoomsFolds(level)

  const draft = readRoomsDraft(level)

  if (draft === '') {
    text.value = levelSource.value
  } else {
    text.value = draft
  }

  lastAppliedSource = text.value
  writer = createRoomsDraftWriter(level)

  // the text is the source of the level: a draft the author left in the editor is the level they see after a reload, and
  // not the level of the files (2026-12-07, the owner)
  if (draft !== '' && draft !== levelSource.value) {
    applySource()
  }
}

watch([fingerprint, levelSource], followLevel, { immediate: true })

/**
 * Takes the folds of the field into the storage of the level.
 *
 * @param value The marks of the folds of the field.
 */
function onFolds(value: readonly FoldMark[]): void {
  const level = fingerprint.value

  if (level === undefined) {
    return
  }

  writeRoomsFolds(level, value)
}

/**
 * Takes a change of the field into the text, and into the storage after the quiet window.
 *
 * @param value The text of the field.
 */
function onText(value: string): void {
  text.value = value
  editCaret = core.value?.caretOffset()
  writer?.write(value)
  scheduleRebuild()
}

/**
 * The panel of the picker, so its height can put it back on the screen.
 */
const pickerPanel = useTemplateRef<HTMLDivElement>('pickerPanel')

/**
 * Moves the panel of the picker so its whole box stands on the screen.
 *
 * @remarks
 * The popup opens under the thumbnail; a thumbnail near the bottom of the window leaves no room there, and the panel
 * would hang off the page. The panel is drawn first, and its height then puts it above the thumbnail or against the
 * bottom of the window (2026-12-12, the owner).
 */
async function positionPicker(): Promise<void> {
  await nextTick()

  const panel = pickerPanel.value
  const current = picker.value

  if (panel === null || current === null) {
    return
  }

  const { height } = panel.getBoundingClientRect()
  let top = Math.max(8, window.innerHeight - height - 8)

  if (current.top + height <= window.innerHeight - 8) {
    top = current.top
  }

  if (top !== current.top) {
    picker.value = { ...current, top }
  }
}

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
  positionPicker().catch(() => {
    // the panel is not on the screen: there is nothing to put back
  })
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

setRoomsSourceApplier(applySourceFromHistory)

onBeforeUnmount(() => {
  clearRoomsSourceApplier(applySourceFromHistory)
})

/**
 * The thumbnails of the textures beside the names of the source, and the picker they open.
 */
const extraExtensions = [textureThumbnailsOf(openTexturePicker)]

onBeforeUnmount(() => {
  writer?.stop()
  clearScriptPreview()

  if (rebuildTimer !== undefined) {
    clearTimeout(rebuildTimer)
  }
})
</script>

<template>
  <div class="RoomsEditorWidget" :data-preview-faces="previewFaceCount" :data-ready="isReady">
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
      :disabled="!isReady"
      :placeholder="PLACEHOLDER"
      field-label=".rooms source"
      comment-prefix="#"
      @update:text="onText"
      @update:lines="onLines"
      @update:folds="onFolds"
    />
    <!-- the switch of the mark of the line of the caret: a reading aid of the source, off by default, in the corner of
    the field, the way the magnet of the walkable view sits in the corner of the canvas (2026-12-08, the owner) -->
    <ToggleButton
      class="preview-toggle"
      label="Visualize script at cursor"
      :pressed="isScriptPreviewOn"
      :disabled="!isReady"
      @update:pressed="toggleScriptPreview"
    >
      <Eye :size="15" aria-hidden="true" />
    </ToggleButton>
    <CodeEditorFooter
      :diagnostics="diagnostics"
      :error="rebuildError"
      :summary="footerSummary"
      :whitespace-visible="isRoomsWhitespaceVisible"
      :partial="hasErrors"
      whitespace-label="Show whitespace"
      @toggle-whitespace="toggleWhitespace"
      @go-to="goToProblem"
    />
    <Teleport to="body">
      <div v-if="picker !== null" class="rooms-texture-picker-scrim" @mousedown.self="closePicker" />
      <div
        v-if="picker !== null"
        ref="pickerPanel"
        class="rooms-texture-picker"
        :style="{ top: `${picker.top}px`, left: `${picker.left}px` }"
      >
        <TexturePicker
          :current-name="picker.token.name"
          :current-source="picker.token.source"
          @pick="applyTexturePick"
          @close="closePicker"
        />
      </div>
    </Teleport>
  </div>
</template>

<style scoped lang="scss">
@use '../../../palette' as *;

// the text of the draft fills the widget: a code field is a canvas and not a form row, so it takes every pixel the
// dock gives it, and the row of the numbers under it keeps its line at the bottom
.RoomsEditorWidget {
  // the look of the shared editor: the widget is a code field, so the source is set in the size and the padding the owner
  // asked for (2026-12-05). The field fills the widget, and the padding keeps the text off the edges of it: a margin
  // around the field showed the background of the widget as a border (2026-12-10, the owner)
  --code-font-size: 12px;
  --code-line-height: 1.5;
  --code-field-margin: 0;
  --code-padding: 8px 10px 8px 4px;
  --code-gutter-padding: 8px 6px 8px 8px;
  --code-gutter-color: #{$syntax-gutter};
  --code-gutter-background: #{$surface-app};
  --code-gutter-border: 1px solid #{$border-dark};
  --code-marks-color: #{$syntax-guide};
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: $surface-widget;

  // the eye of the mark: a small switch over the corner of the field, so the pointer finds it without a row of its own.
  // The switch has a plate of its own: it stands over the text, and the guides of the field showed through the
  // transparent button (2026-12-10, the owner)
  .preview-toggle {
    position: absolute;
    top: 8px;
    right: 12px;
    z-index: 1;
    background: $surface-app;

    &:hover {
      background: $surface-panel;
    }
  }

  // the thumbnail of a texture beside the name of the face: a button of the picture of the texture, which opens the
  // picker of the widget (2026-12-12, the owner)
  :deep(.rooms-texture-thumb) {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
    margin-left: 4px;
    padding: 0;
    vertical-align: middle;
    cursor: pointer;
    background: transparent;
    border: 1px solid $border-dark;
    border-radius: 2px;

    canvas {
      display: block;
      width: 100%;
      height: 100%;
    }

    &:hover {
      border-color: $accent;
    }

    // the question mark of a texture the editor has no file for, in the box of the thumbnail
    &.is-missing::before {
      content: '?';
      font-size: 10px;
      font-weight: 600;
      color: $text-muted;
    }
  }
}

// the popup of the picker: the list floats over the editor, and the scrim behind it closes it on a click outside of it
.rooms-texture-picker-scrim {
  position: fixed;
  inset: 0;
  z-index: 40;
}

.rooms-texture-picker {
  position: fixed;
  z-index: 41;
  width: min(560px, calc(100vw - 16px));
}
</style>
