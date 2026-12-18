<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue'
import { Eye, LoaderCircle, UndoDot } from 'lucide-vue-next'
import CodeMirrorEditor from '../../codeEditor/CodeMirrorEditor.vue'
import CodeEditorFooter from '../../codeEditor/CodeEditorFooter.vue'
import ToggleButton from '../../ToggleButton.vue'
import Button from '../../Button.vue'
import Modal from '../../Modal.vue'
import { levelStore } from '../../../modules/level/edit/levelStore.ts'
import {
  currentMapId,
  currentMapSettings,
  isAdditiveRoomsSourceOf,
  roomsSourceOfMap,
} from '../../../modules/level/source/maps.ts'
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
import { dropStoredHistory } from '../../../modules/history/mapHistoryStorage.ts'
import {
  cancelPendingHistoryAction,
  redoLastStep,
  saveMapHistory,
  undoLastStep,
} from '../../../modules/level/edit/editing.ts'
import { registerLevelTexture } from '../../../modules/level/edit/levelTextures.ts'
import {
  createRoomsSourceRecord,
  changeOfSources,
  changedSourceOf,
  isChangeOfSource,
  type RoomsSourceChange,
} from '../../../modules/history/records/roomsSource.ts'
import {
  createRoomsDraftWriter,
  draftStatisticsOf,
  readRoomsDraft,
  writeRoomsDraft,
  type RoomsDraftWriter,
} from '../../../modules/roomsDsl/roomsDraft.ts'
import { readRoomsFolds, writeRoomsFolds } from '../../../modules/roomsDsl/foldStorage.ts'
import { roomsCompletionSourceOf } from '../../../modules/roomsDsl/completions.ts'
import {
  clearRoomsSourceHistoryHooks,
  clearRoomsSourceApplier,
  roomsSourceCommandOf,
  setRoomsSourceHistoryHooks,
  setRoomsSourceApplier,
  type RoomsSourceHistoryHooks,
} from '../../../modules/roomsDsl/sourceHistory.ts'
import { bytesOf, entryOfName, textureCatalog } from '../../../modules/textures/textureCatalog.ts'
import type { TextureEntry } from '../../../modules/textures/textureEntry.ts'
import { quotedTextureNameOf, textureTokensOf, type TextureToken } from '../../../modules/roomsDsl/textureTokens.ts'
import { textureOptionsOf, textureThumbnailsOf } from '../../../modules/roomsDsl/textureThumbnails.ts'
import {
  definitionJumpsOf,
  renamesOf,
  variableTooltipsOf,
  type RoomsRenameRequest,
} from '../../../modules/roomsDsl/symbolActions.ts'
import { definePreviewIconsOf } from '../../../modules/roomsDsl/definePreviewIcon.ts'
import { jumpTargetHighlightsOf, occurrenceHighlightsOf } from '../../../modules/roomsDsl/symbolHighlights.ts'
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
 * The folds of the source before and after the pending edit, as the field reported them.
 */
let editFoldsBefore: readonly FoldMark[] | undefined

/**
 * The folds of the source after the pending edit, as the field reported them.
 */
let editFoldsAfter: readonly FoldMark[] | undefined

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
 * A change of the source the history asked for.
 */
type PendingSourceStep = {
  readonly change: RoomsSourceChange
  readonly caret: number
  readonly folds?: readonly FoldMark[]
}

/**
 * The changes of the source the history asked for, in the order it asked.
 *
 * @remarks
 * A step of the source paints the textures it names before it writes the text, and that paint is a read of the files: the
 * step is not applied in the tick that asked for it. The **reset** of the history takes every step back in one loop, and
 * the steps would all read the text of the step before the first one, so the changes after the first one would not stand
 * on it (2026-12-14, the owner: the reset of the history left the source of a level of the files at its second step).
 * The queue is what applies the changes one after the other.
 */
let pendingSteps: PendingSourceStep[] = []

/**
 * Whether the history reset is collecting its source changes.
 */
let sourceResetActive = false

/**
 * The generation of the history reset: a level switch or another reset drops the batch that is still waiting.
 */
let sourceResetToken = 0

/**
 * Whether the queue of the steps of the source is running.
 */
let isApplyingSteps = false

/**
 * The waiters of the rebuild: they are let go when the level has its last rebuild.
 */
const rebuildIdleWaiters: Array<() => void> = []

/**
 * Puts the folds of a step of the history on the source.
 *
 * @param target The folds of the step, when it kept them.
 */
function applyTargetFolds(target: readonly FoldMark[] | undefined): void {
  if (target === undefined) {
    return
  }

  folds.value = target

  const level = fingerprint.value

  if (level !== undefined) {
    writeRoomsFolds(level, target)
  }

  core.value?.setFolds(target)
}

/**
 * Puts a change of the history on the editor, and rebuilds the level from it.
 *
 * @remarks
 * The step of the source keeps the change of the text and not the text itself, so it applies to the source the editor
 * has now: that is what makes a hundred steps small enough to be written down with the level. A change the text of the
 * editor does not stand on (the draft moved since the step) is not applied to it: the step would write its piece to the
 * wrong place.
 *
 * @param change The change the step makes, in the direction the step goes.
 * @param caret The place of the caret in the source after the change, as an offset from the start of the text.
 * @param targetFolds The folds of the source after the change, when the step kept them.
 */
async function applyOneSourceStep(
  change: RoomsSourceChange,
  caret: number,
  targetFolds?: readonly FoldMark[],
): Promise<void> {
  if (!isChangeOfSource(text.value, change)) {
    console.warn('[rooms] a step of the source does not stand on the text of the editor, it was not applied.')

    return
  }

  const source = changedSourceOf(text.value, change)

  if (text.value === source) {
    return
  }

  // the faces of the source the step brings back must find their textures in the paint: without them the first frame
  // of the rebuild draws the placeholder of the generator (the jorge), the way a pick did before (2026-12-12, the
  // owner)
  await paintTexturesOf(source)

  // the text may have moved while the pictures arrived: the change is only written where it still stands
  if (!isChangeOfSource(text.value, change)) {
    return
  }

  historySource = source

  const editor = core.value

  if (editor === null || editor === undefined) {
    text.value = source
    writer?.write(source)
  } else {
    // the change goes into the field as the change it is, and not as a whole text: the code mirror maps the folds, the
    // selection and the scroll of the author through a change of the size of the step, where a text of the whole source
    // would drop the folds of the block the author collapsed (2026-12-13, the owner: the undo of the source lost the
    // fold)
    editor.replaceRange(change.at, change.at + change.removed.length, change.inserted, false)
  }

  applyTargetFolds(targetFolds)

  // the field wrote the change to the host, and the host's rebuild waits on its pause: the step runs the rebuild now,
  // the way a step of the history does (the `historySource` above keeps it out of the history)
  if (rebuildTimer !== undefined) {
    clearTimeout(rebuildTimer)
    rebuildTimer = undefined
  }

  // the step applies a source, and a source records a step: the two are a cycle, and the rebuild comes after this
  // function in the file
  // eslint-disable-next-line no-use-before-define -- the step applies a source, and the rebuild applies the step
  applySource()
  // the field writes the change under the pointer of the caret it moves: the step puts the caret on the place of the
  // change after the field is drawn
  nextTick(() => {
    const place = lineColumnOf(source, caret)

    core.value?.revealPosition(place.line, place.column)
  }).catch(() => {
    // the widget may go while the tick is on its way: there is no field to put the caret on
  })
}

/**
 * Applies the changes the history asked for, one after the other, until the queue is empty.
 */
async function drainSourceSteps(): Promise<void> {
  isApplyingSteps = true

  try {
    while (pendingSteps.length > 0) {
      const step = pendingSteps.shift()

      if (step !== undefined) {
        await applyOneSourceStep(step.change, step.caret, step.folds)
      }
    }
  } finally {
    isApplyingSteps = false
  }
}

/**
 * Puts a change of the history on the editor, after the changes the history asked for before it.
 *
 * @param change The change the step makes, in the direction the step goes.
 * @param caret The place of the caret in the source after the change, as an offset from the start of the text.
 * @param targetFolds The folds of the source after the change, when the step kept them.
 */
function applySourceFromHistory(change: RoomsSourceChange, caret: number, targetFolds?: readonly FoldMark[]): void {
  pendingSteps.push({ change, caret, folds: targetFolds })

  if (sourceResetActive) {
    return
  }

  if (!isApplyingSteps) {
    drainSourceSteps().catch((error: unknown) => {
      console.warn('[rooms] a step of the source could not be applied.', error)
    })
  }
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
 * @param foldsBefore The folds of the source before the change.
 * @param foldsAfter The folds of the source after the change.
 */
function recordSource(
  from: string,
  to: string,
  cursor: number,
  foldsBefore?: readonly FoldMark[],
  foldsAfter?: readonly FoldMark[],
): void {
  const record = createRoomsSourceRecord(from, to, cursor, foldsBefore, foldsAfter)
  const command = roomsSourceCommandOf(record)

  if (command === undefined) {
    return
  }

  // the step writes to the editor on the screen, not to the widget that recorded it: a layout switch remounts the
  // widget, and the undo of a step of before the switch must reach the new one (2026-12-12, the owner)
  history.restoreApplied(command)
  // an edit after an undo is a new branch: the redo of the older one goes, the way a step that runs drops it
  history.dropRedo()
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
  const foldsBefore = editFoldsBefore
  const foldsAfter = editFoldsAfter
  editCaret = undefined
  editFoldsBefore = undefined
  editFoldsAfter = undefined

  if (fromHistory) {
    historySource = undefined
  }

  applying = true
  applyCount = applyCount + 1
  const generation = applyCount

  // a level of the files has no source of its own: the text of the editor adds its rooms to the level, and the level's
  // own geometry stays (2026-12-13, the owner); a zip of a blank level keeps its own mode with the source
  rebuildLevelFromRooms(map, source, { additive: sourceAddsToLevel.value })
    .then((result) => {
      if (generation !== applyCount) {
        return
      }

      rebuildError.value = ''

      if (result.ok) {
        roomLines.value = result.roomLines
        lightOffset.value = result.lightOffset
        elements.value = result.elements
        diagnostics.value = result.diagnostics

        if (!fromHistory && source !== lastAppliedSource) {
          recordSource(lastAppliedSource, source, caret, foldsBefore, foldsAfter)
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

        return
      }

      for (const resolve of rebuildIdleWaiters.splice(0)) {
        resolve()
      }
    })
}

/**
 * Waits until the level has its last rebuild.
 *
 * @returns A promise that resolves when no rebuild is running or waiting.
 */
function whenRebuildIdle(): Promise<void> {
  if (!applying) {
    return Promise.resolve()
  }

  return new Promise((resolve) => {
    rebuildIdleWaiters.push(resolve)
  })
}

/**
 * Tells whether the source of the editor is still being applied.
 *
 * @returns True when another history action can not start now.
 */
function isSourceHistoryBusy(): boolean {
  return isApplyingSteps || pendingSteps.length > 0 || sourceResetActive || isResettingHistory.value
}

/**
 * Starts collecting the changes of a history reset.
 */
function beginSourceHistoryReset(): void {
  sourceResetActive = true
}

/**
 * Puts the source of a history reset on the level in one change and one rebuild.
 *
 * @remarks
 * The reset of the history has already moved every step to the redo stack: this is only the source on the screen. The
 * steps are applied to the text one after the other, with the same check the one-step applier uses, and the result is
 * written as one change. The field is covered and locked while the text, the textures and the rebuild take their time,
 * so the author can not type into a source that is about to be replaced.
 *
 * @param steps The changes the reset collected, in the order the history asked.
 */
async function applySourceResetBatch(steps: readonly PendingSourceStep[]): Promise<void> {
  const token = sourceResetToken
  let finalSource = text.value
  let finalCaret: number | undefined
  let finalFolds: readonly FoldMark[] | undefined
  let changed = false

  for (const step of steps) {
    if (!isChangeOfSource(finalSource, step.change)) {
      console.warn('[rooms] a step of the source does not stand on the text of the editor, it was not applied.')

      continue
    }

    finalSource = changedSourceOf(finalSource, step.change)
    finalCaret = step.caret
    finalFolds = step.folds
    changed = true
  }

  if (!changed) {
    return
  }

  try {
    if (finalSource === text.value) {
      applyTargetFolds(finalFolds)
    } else {
      isResettingHistory.value = true

      // let the cover and the disabled field paint before the textures are read and the level is built
      await nextTick()

      if (token !== sourceResetToken) {
        return
      }

      await paintTexturesOf(finalSource)

      if (token !== sourceResetToken) {
        return
      }

      historySource = finalSource

      const editor = core.value
      const current = text.value
      const change = changeOfSources(current, finalSource)

      if (editor === null || editor === undefined) {
        text.value = finalSource
        writer?.write(finalSource)
      } else {
        editor.replaceRange(change.at, change.at + change.removed.length, change.inserted, false)
      }

      applyTargetFolds(finalFolds)

      if (rebuildTimer !== undefined) {
        clearTimeout(rebuildTimer)
        rebuildTimer = undefined
      }

      applySource()
      await whenRebuildIdle()
    }
  } finally {
    if (token === sourceResetToken) {
      isResettingHistory.value = false
    }
  }

  if (token !== sourceResetToken || finalCaret === undefined) {
    return
  }

  const place = lineColumnOf(finalSource, finalCaret)

  await nextTick()

  if (token !== sourceResetToken) {
    return
  }

  core.value?.revealPosition(place.line, place.column)
}

/**
 * Applies the changes a history reset collected in one batch.
 */
function endSourceHistoryReset(): void {
  sourceResetActive = false

  if (pendingSteps.length === 0) {
    return
  }

  const steps = pendingSteps

  pendingSteps = []

  applySourceResetBatch(steps).catch((error: unknown) => {
    console.warn('[rooms] the reset of the history could not be applied.', error)
  })
}

/**
 * Puts the text of the moment on the history, when the wait of the rebuild still holds it.
 *
 * @remarks
 * The step of the source is recorded when the rebuild of it is done, and the rebuild waits for the pause of the author
 * (500 ms). An author who presses `Ctrl+Z` inside that pause expects to take the typing back: the text of the moment
 * goes on the history first, and the undo of the level takes that step. The rebuild runs behind the undo (a second
 * rebuild waits for the first), so the level follows the two changes the way it follows any other.
 */
function commitPendingSource(): void {
  if (text.value === lastAppliedSource) {
    return
  }

  const caret = editCaret ?? core.value?.caretOffset() ?? text.value.length
  const foldsBefore = editFoldsBefore
  const foldsAfter = editFoldsAfter

  recordSource(lastAppliedSource, text.value, caret, foldsBefore, foldsAfter)
  lastAppliedSource = text.value
  editCaret = undefined
  editFoldsBefore = undefined
  editFoldsAfter = undefined

  if (rebuildTimer !== undefined) {
    clearTimeout(rebuildTimer)
    rebuildTimer = undefined
  }

  applySource()
}

/**
 * The tooltip of the reset button: what the reset of the level goes back to.
 *
 * @remarks
 * A blank level has a source of the editor's own, and the reset takes the text back to it. A level of the files has no
 * source: the reset takes the text away, and the level is the one of its files again (2026-12-14, the owner: the reset
 * was on the blank levels only, and a level of a zip had no way back to its files).
 */
const resetTooltip = computed(() => {
  if (hasLevelSource.value) {
    return 'Reset to the source of the level, and drop the undo history'
  }

  return 'Reset to the level of its files, and drop the undo history'
})

/**
 * The first sentence of the dialog of the reset, which says what the reset goes back to.
 */
const resetExplanation = computed(() => {
  if (hasLevelSource.value) {
    return 'The source goes back to the source the level was built from (the source of the blank level), the draft of the level goes, and the undo history of the level goes with it.'
  }

  return 'The source goes back to the level of its files: the .rooms text goes, the draft of the level goes, and the undo history of the level goes with it.'
})

/**
 * Whether the dialog of the reset is open.
 */
const isResetOpen = ref(false)

/**
 * Opens the dialog of the reset, which asks before the history of the level goes.
 */
function openResetSource(): void {
  isResetOpen.value = true
}

/**
 * Closes the dialog of the reset without touching the text.
 */
function closeResetSource(): void {
  isResetOpen.value = false
}

/**
 * Puts the source of the level back, and drops the editing of it.
 *
 * @remarks
 * The text of the source is the level, so the original of a blank level is the source the preset built it from, and the
 * original of a level of the files is **no source at all**: the level is the geometry of its files. The author asks for
 * a clean slate: the text goes back to that source, the draft of the level goes (the source of the level is the text
 * again), and the history of the map goes with it, so `Take every step back` can not walk back into the text that was
 * written before the reset (2026-12-12, 2026-12-14, the owner). The step is not undoable: the dialog says so.
 */
function resetSource(): void {
  const level = fingerprint.value

  if (level === undefined) {
    return
  }

  // the source of the level: the preset of a blank level, and no text at all for a level of the files (the base of the
  // rebuild is the level of its files)
  const source = levelSource.value

  isResetOpen.value = false

  // the history the throttle still holds belongs to the source that goes
  cancelPendingHistoryAction()

  // the reset of the history that is still waiting belongs to the text that is going
  sourceResetToken = sourceResetToken + 1
  sourceResetActive = false
  isResettingHistory.value = false

  // a rebuild that was running when the reset came is the rebuild of the text that is going: it must not write its
  // step, its source or its problems after the reset (the history was cleared, and the text is the source of the level
  // now). The generation of the rebuilds is what drops it, and the rebuild of the reset waits behind it
  applyCount = applyCount + 1

  if (rebuildTimer !== undefined) {
    clearTimeout(rebuildTimer)
    rebuildTimer = undefined
  }

  // the steps of the source that wait for their turn are the steps of the text that is going, too
  pendingSteps = []

  // the history of the map is the history of the text that is going: it goes with the text, in the page and in the
  // storage of the map
  history.clear()
  saveMapHistory(currentMapId.value)
  dropStoredHistory(currentMapId.value)

  // the draft of the author was the text: the level's own source is the text now, so the draft goes (a draft equal to
  // the source would only be a second name of it)
  writer?.stop()
  writeRoomsDraft(level, '')
  writeRoomsFolds(level, [])
  folds.value = []

  // the rebuild of the source is the level, and the reset is where the history of it starts: no step is recorded for it
  historySource = source
  text.value = source
  rebuildError.value = ''
  diagnostics.value = []
  roomsSourceDiagnostics.value = []
  elements.value = []
  lastAppliedSource = source
  editCaret = 0
  editFoldsBefore = undefined
  editFoldsAfter = undefined
  applySource()

  nextTick(() => {
    core.value?.revealPosition(1, 1)
  }).catch(() => {
    // the widget may go while the tick is on its way: there is no field to put the caret on
  })
}

/**
 * Takes the last step of the level back, the way the undo button of the widget does.
 *
 * @remarks
 * The `Ctrl+Z` of the field of the source is the undo of the level, not one of the text: the two histories are one.
 * The action takes the pending typing into the history first, so the key takes it back.
 */
function undoInEditor(): void {
  undoLastStep()
}

/**
 * Makes the last step of the level again, the way the redo button of the widget does.
 */
function redoInEditor(): void {
  redoLastStep()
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

  // the reset of the history that is still waiting belongs to the level that is going
  sourceResetToken = sourceResetToken + 1
  sourceResetActive = false
  isResettingHistory.value = false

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
  editFoldsBefore = undefined
  editFoldsAfter = undefined

  const level = fingerprint.value

  if (level === undefined) {
    text.value = ''
    folds.value = []
    lastAppliedSource = ''

    return
  }

  // the changes of the source that wait for their turn belong to the level before: the text of another level is not
  // theirs
  pendingSteps = []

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
 * Takes the folds of the field on both sides of a change of the text.
 *
 * @param before The folds before the change.
 * @param after The folds after the change.
 */
function onEditFolds(before: readonly FoldMark[], after: readonly FoldMark[]): void {
  if (editFoldsBefore === undefined) {
    editFoldsBefore = before
  }

  editFoldsAfter = after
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

/**
 * The hooks the history actions of the level find the source of this editor with.
 */
const sourceHistoryHooks: RoomsSourceHistoryHooks = {
  prepare: commitPendingSource,
  beginReset: beginSourceHistoryReset,
  endReset: endSourceHistoryReset,
  isBusy: isSourceHistoryBusy,
}

setRoomsSourceHistoryHooks(sourceHistoryHooks)

onBeforeUnmount(() => {
  clearRoomsSourceApplier(applySourceFromHistory)
  clearRoomsSourceHistoryHooks(sourceHistoryHooks)
})

/**
 * The name the author is renaming, with the places of it and the box its editor opens at.
 */
const rename = ref<RoomsRenameRequest | null>(null)

/**
 * The new name of the rename, the way the author types it.
 */
const renameValue = ref('')

/**
 * The input of the new name, so it takes the keyboard when the rename opens.
 */
const renameInput = useTemplateRef<HTMLInputElement>('renameInput')

/**
 * Whether the new name of the rename can be written.
 *
 * @remarks
 * The name of the `.rooms` language is one word: a space, a brace or a comment sign would end it, and the source would
 * read another line. The same name is not a rename, and the input of it waits for another one.
 */
const canRename = computed(() => {
  const next = renameValue.value.trim()
  const current = rename.value

  if (current === null || next === '' || next === current.name) {
    return false
  }

  return !/[\s"#$'{}]/u.test(next)
})

/**
 * Opens the input of a rename at the name the author pressed `F2` on.
 *
 * @param request The name of the editor, with the places of it.
 */
function openRename(request: RoomsRenameRequest): void {
  rename.value = {
    ...request,
    left: Math.max(8, Math.min(request.left, window.innerWidth - 288)),
    top: Math.max(8, Math.min(request.top + 6, window.innerHeight - 104)),
  }
  renameValue.value = request.name
  nextTick(() => {
    renameInput.value?.focus()
    renameInput.value?.select()
  }).catch(() => {
    // the panel may go before the tick: there is no input to focus
  })
}

/**
 * Closes the input of a rename without writing the name.
 */
function closeRename(): void {
  rename.value = null
}

/**
 * Writes the new name into every place of the source the author asks for.
 */
function applyRename(): void {
  const current = rename.value

  if (current === null || !canRename.value) {
    return
  }

  current.apply(renameValue.value.trim())
  closeRename()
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
  sourceResetToken = sourceResetToken + 1
  sourceResetActive = false
  isResettingHistory.value = false
  writer?.stop()
  clearScriptPreview()

  if (rebuildTimer !== undefined) {
    clearTimeout(rebuildTimer)
  }
})
</script>

<template>
  <div class="RoomsEditorWidget" :data-preview-faces="previewFaceCount" :data-ready="isReady">
    <Teleport to="body">
      <div v-if="isResettingHistory" class="history-reset-cover" role="status" aria-live="polite">
        <p class="history-reset-message">
          <LoaderCircle class="spinner" :size="16" aria-hidden="true" />
          Restoring the history…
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
      field-label=".rooms source"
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
    >
      <!-- the reset of the source of a blank level: an action of the field, at the right edge of its footer -->
      <template v-if="isReady" #actions>
        <button
          type="button"
          class="reset-source"
          aria-label="Reset the source of the level"
          v-tooltip="resetTooltip"
          @click="openResetSource"
        >
          <UndoDot :size="12" />
        </button>
      </template>
    </CodeEditorFooter>
    <!-- the reset asks first: it drops the history of the level with the text of the source -->
    <Modal v-if="isResetOpen" title="Reset the source" @close="closeResetSource">
      <div class="reset-dialog">
        <p>{{ resetExplanation }}</p>
        <p>The steps of the level can not be taken back after that.</p>
      </div>
      <template #actions>
        <Button label="Reset the source" @click="resetSource">
          <UndoDot :size="14" />
        </Button>
      </template>
    </Modal>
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
      <!-- the input of the rename of a name: F2 opens it on the name the caret stands on, and Enter writes the new name
      into every place of it (2026-12-12, the owner) -->
      <div v-if="rename !== null" class="rooms-rename-scrim" @mousedown.self="closeRename" />
      <div
        v-if="rename !== null"
        class="rooms-rename"
        :style="{ top: `${rename.top}px`, left: `${rename.left}px` }"
        @mousedown.stop
      >
        <label class="rooms-rename-label" for="rooms-rename-input">
          Rename <code>{{ rename.group === 'variable' ? `$${rename.name}` : rename.name }}</code> in {{ rename.count }}
          {{ rename.count === 1 ? 'place' : 'places' }}
        </label>
        <input
          id="rooms-rename-input"
          ref="renameInput"
          v-model="renameValue"
          class="rooms-rename-input"
          :aria-invalid="!canRename"
          spellcheck="false"
          autocomplete="off"
          @keydown.enter.prevent="applyRename"
          @keydown.esc.prevent="closeRename"
        />
        <p class="rooms-rename-hint">Enter to rename, Esc to cancel</p>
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

  // the name the caret stands on: its other places take a light box, the one under the caret a step stronger, the way
  // the VS Code marks the occurrences of a word (2026-12-12, the owner)
  :deep(.rooms-occurrence) {
    background: rgba($accent, 0.16);
    border-radius: 2px;
  }

  :deep(.rooms-occurrence-current) {
    background: rgba($accent, 0.3);
  }

  // the name under the pointer while the control key is held: a link, underlined, the way the VS Code shows the one a
  // Ctrl+click opens (2026-12-12, the owner)
  :deep(.rooms-jump-target) {
    text-decoration-line: underline;
    text-decoration-thickness: 1px;
    text-decoration-color: $accent;
    text-underline-offset: 2px;
    cursor: pointer;
  }

  // the icon of the room preview after the name of a definition: a small `Box` of the lucide set, the pointer opens the
  // turning room of the definition (2026-12-12, the owner)
  :deep(.rooms-define-preview-icon) {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
    margin-left: 4px;
    padding: 0;
    vertical-align: middle;
    color: $text-muted;
    cursor: pointer;
    background: transparent;
    border: 1px solid $border-dark;
    border-radius: 2px;

    svg {
      display: block;
    }

    &:hover {
      color: $text;
      border-color: $accent;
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

// the reset of the source in the footer: the small action of the bar, the way the switch of the whitespace is
.reset-source {
  flex: none;
  padding: 0;
  color: $text-muted;
  background: transparent;
  border: 0;
  cursor: pointer;

  &:hover {
    color: $text;
  }
}

// the words of the dialog of the reset
.reset-dialog {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;

  p {
    margin: 0 0 8px;

    &:last-child {
      margin-bottom: 0;
      color: $diagnostic-warning;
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

// the input of a rename: the box of the name the author pressed F2 on, with the new name and the keys of it
.rooms-rename-scrim {
  position: fixed;
  inset: 0;
  z-index: 40;
}

.rooms-rename {
  position: fixed;
  z-index: 41;
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 272px;
  padding: 8px 10px;
  color: $text;
  background: $surface-float;
  border: 1px solid $border-dark;
  border-radius: 3px;
  box-shadow: 0 4px 12px rgba($ink, 0.4);
  font-size: 11px;
  line-height: 1.4;
}

.rooms-rename-label {
  color: $text-muted;

  code {
    color: $text;
    font-family: monospace;
  }
}

.rooms-rename-input {
  box-sizing: border-box;
  width: 100%;
  padding: 3px 6px;
  color: $text;
  background: $surface-app;
  border: 1px solid $border-dark;
  border-radius: 2px;
  font-family: monospace;
  font-size: 12px;
  outline: none;

  &:focus {
    border-color: $accent;
  }

  &[aria-invalid='true'] {
    border-color: $diagnostic-warning;
  }
}

.rooms-rename-hint {
  margin: 0;
  color: $text-muted;
  font-size: 10px;
}

// the cover of the history reset: the level is built while the field is locked, and the whole editor waits with it,
// the way the load of a level does
.history-reset-cover {
  position: fixed;
  inset: 0;
  z-index: 200;
  display: grid;
  place-items: center;
  background: rgba($ink, 0.45);
  color: $on-veil;
}

.history-reset-message {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: 0.95rem;
  text-shadow: 0 1px 3px $ink;

  .spinner {
    animation: history-reset-spin 1s linear infinite;
  }
}

@keyframes history-reset-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
