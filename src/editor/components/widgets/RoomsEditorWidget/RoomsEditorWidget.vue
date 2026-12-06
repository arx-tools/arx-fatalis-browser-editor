<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue'
import { Pilcrow } from 'lucide-vue-next'
import TextareaCodeEditor from '../../codeEditor/TextareaCodeEditor.vue'
import { levelStore } from '../../../modules/level/edit/levelStore.ts'
import { currentMapId, roomsSourceOfMap } from '../../../modules/level/source/maps.ts'
import { DIAGNOSTIC_LANE_WIDTH, type CodeDiagnostic } from '../../../modules/editorText/diagnostics.ts'
import { isRoomsWhitespaceVisible } from '../../../modules/roomsDsl/editorPrefs.ts'
import { selectionStore } from '../../../modules/selection/selectionStore.ts'
import { highlightRooms } from '../../../modules/roomsDsl/highlight.ts'
import { rebuildLevelFromRooms } from '../../../modules/roomsDsl/liveRooms.ts'
import {
  createRoomsDraftWriter,
  draftStatisticsOf,
  readRoomsDraft,
  type RoomsDraftWriter,
} from '../../../modules/roomsDsl/roomsDraft.ts'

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
const core = useTemplateRef<InstanceType<typeof TextareaCodeEditor>>('core')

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
 * The problems of the last rebuild: the words of the source they point at are underlined, and the gutter marks their
 * lines (2026-12-06, the owner: the inline diagnostics of the `.rooms` editor).
 */
const diagnostics = ref<readonly CodeDiagnostic[]>([])

/**
 * The problems of the source, as the footer sums them up: the count, and not the first message (2026-12-06, the owner:
 * a source of a legacy level has many, and the count is what the author needs; the tooltip of the footer has the first).
 */
const errorSummary = computed(() => {
  const count = diagnostics.value.length

  if (count === 1) {
    return '1 error'
  }

  return `${count} errors`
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

  applying = true
  applyCount = applyCount + 1
  const generation = applyCount

  rebuildLevelFromRooms(map, text.value)
    .then((result) => {
      if (generation !== applyCount) {
        return
      }

      rebuildError.value = ''
      diagnostics.value = []

      if (result.ok) {
        roomLines.value = result.roomLines
      } else {
        rebuildError.value = result.message
        diagnostics.value = result.diagnostics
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

  const level = fingerprint.value

  if (level === undefined) {
    text.value = ''

    return
  }

  const draft = readRoomsDraft(level)

  if (draft === '') {
    text.value = levelSource.value
  } else {
    text.value = draft
  }

  writer = createRoomsDraftWriter(level)

  // the text is the source of the level: a draft the author left in the editor is the level they see after a reload, and
  // not the level of the files (2026-12-07, the owner)
  if (draft !== '' && draft !== levelSource.value) {
    applySource()
  }
}

watch([fingerprint, levelSource], followLevel, { immediate: true })

/**
 * Takes a change of the field into the text, and into the storage after the quiet window.
 *
 * @param value The text of the field.
 */
function onText(value: string): void {
  text.value = value
  writer?.write(value)
  scheduleRebuild()
}

onBeforeUnmount(() => {
  writer?.stop()

  if (rebuildTimer !== undefined) {
    clearTimeout(rebuildTimer)
  }
})
</script>

<template>
  <div class="RoomsEditorWidget">
    <TextareaCodeEditor
      ref="core"
      :key="fingerprint"
      :text="text"
      :segments="segments"
      :line-count="lineCount"
      :gutter-width="gutterWidth"
      :diagnostics="diagnostics"
      :whitespace-visible="isRoomsWhitespaceVisible"
      :disabled="!isReady"
      :placeholder="PLACEHOLDER"
      field-label=".rooms source"
      @update:text="onText"
    />
    <footer>
      <span v-if="diagnostics.length > 0" class="error" v-tooltip="rebuildError">{{ errorSummary }}</span>
      <span v-else-if="rebuildError !== ''" class="error" v-tooltip="rebuildError">{{ rebuildError }}</span>
      <span v-else-if="isReady">{{ statistics.lines }} lines, {{ statistics.characters }} characters</span>
      <span v-else>Load a level to write a .rooms draft.</span>
      <button
        type="button"
        class="whitespace"
        :aria-pressed="isRoomsWhitespaceVisible"
        aria-label="Show whitespace"
        v-tooltip="'Show whitespace'"
        @click="toggleWhitespace"
      >
        <Pilcrow :size="12" />
      </button>
    </footer>
  </div>
</template>

<style scoped lang="scss">
@use '../../../palette' as *;

// the text of the draft fills the widget: a code field is a canvas and not a form row, so it takes every pixel the
// dock gives it, and the row of the numbers under it keeps its line at the bottom
.RoomsEditorWidget {
  // the look of the shared editor: the widget is a code field, so the source is set in the size and the padding the owner
  // asked for (2026-12-05), and the margin keeps the field off the edges of the dock
  --code-font-size: 12px;
  --code-line-height: 1.5;
  --code-field-margin: 8px 10px;
  --code-gutter-padding: 8px 6px 8px 8px;
  --code-gutter-color: #{$syntax-gutter};
  --code-gutter-background: #{$surface-app};
  --code-gutter-border: 1px solid #{$border-dark};
  --code-marks-color: #{$syntax-guide};
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: $surface-widget;

  footer {
    display: flex;
    flex: none;
    padding: 4px 10px;
    color: $text-muted;
    font-size: 10px;
    border-top: 1px solid $border-dark;

    // the line of the status is one: a source that is not a level says why, and the whole sentence is on the tooltip
    span {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .error {
      color: $danger-bright;
    }

    .whitespace {
      flex: none;
      margin-left: auto;
      padding: 0;
      color: $text-muted;
      background: transparent;
      border: 0;
      cursor: pointer;

      &:hover {
        color: $text;
      }

      &[aria-pressed='true'] {
        color: $syntax-label;
      }
    }
  }
}
</style>
