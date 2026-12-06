<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue'
import { Pilcrow } from 'lucide-vue-next'
import { levelStore } from '../../../modules/level/edit/levelStore.ts'
import { currentMapId, roomsSourceOfMap } from '../../../modules/level/source/maps.ts'
import { indentChangeOf, INDENT_SIZE } from '../../../modules/editorText/indent.ts'
import { marksTextOf, whitespaceLinesOf } from '../../../modules/editorText/marks.ts'
import { isRoomsWhitespaceVisible } from '../../../modules/roomsDsl/editorPrefs.ts'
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
 * The field of the source: the textarea the numbers of the gutter follow.
 */
const field = useTemplateRef<HTMLTextAreaElement>('field')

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
 * The text of the gutter: the number of every line, one per row.
 */
const lineNumbers = computed(() => {
  const numbers: string[] = []

  for (let line = 1; line <= lineCount.value; line = line + 1) {
    numbers.push(line.toString())
  }

  return numbers.join('\n')
})

/**
 * The width of the gutter: the digits of the last line, and the air on the two sides of them.
 *
 * @remarks
 * A monospace digit is one `ch`, so the width follows the count: a draft of a thousand lines takes four digits and the
 * gutter grows with it, and the source keeps the rest of the widget.
 */
const gutterWidth = computed(() => {
  return `calc(${Math.max(2, lineCount.value.toString().length)}ch + 15px)`
})

/**
 * How far the field is scrolled down, so the numbers move with its lines.
 */
const scrollTop = ref(0)

/**
 * How far the field is scrolled sideways, so the colours move with its text.
 */
const scrollLeft = ref(0)

/**
 * The pieces of the source, with the colour of each.
 *
 * @remarks
 * The field is a textarea, and a textarea has no parts to colour: the colours are a layer **under** it, and the text of
 * the field is transparent (`color: transparent`), so the author sees the layer through it. A layer that dropped one
 * character would move every word of the line it is on, so the pieces cover the source without a gap.
 */
const segments = computed(() => {
  return highlightRooms(text.value)
})

/**
 * The style of the colour layer: the scroll of the field moves it, and its own overflow clips it.
 */
const highlightStyle = computed(() => {
  return { transform: `translate(-${scrollLeft.value}px, -${scrollTop.value}px)` }
})

/**
 * The marks of the whitespace: a dot for every space and an arrow for every tab, the words left blank.
 *
 * @remarks
 * The layer has the same font and the same scroll as the text, so a mark stands under the character it marks. The tab
 * takes as many columns as its tab stop, the way the browser lays the text out. The switch of the marks is a preference
 * of the browser (2026-12-06, the owner: the features of the ASL editor).
 */
const marksText = computed(() => {
  if (!isRoomsWhitespaceVisible.value) {
    return ''
  }

  return marksTextOf(whitespaceLinesOf(text.value))
})

/**
 * Switches the marks of the whitespace.
 */
function toggleWhitespace(): void {
  isRoomsWhitespaceVisible.value = !isRoomsWhitespaceVisible.value
}

/**
 * Keeps Tab in the field: a selection indents the lines it touches, a caret takes an indentation level.
 *
 * @remarks
 * The edits run from the last line to the first, so the offsets of the lines above stay the ones of the source. Every
 * edit is an insertion over the selected range, so the browser keeps its own undo (the same trick the script editor
 * uses), and the field reports the new text to the draft and the level.
 *
 * @param event The key press of the field.
 */
function onKeyDown(event: KeyboardEvent): void {
  if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) {
    return
  }

  event.preventDefault()

  const target = event.target as HTMLTextAreaElement
  let direction: 'in' | 'out' = 'in'

  if (event.shiftKey) {
    direction = 'out'
  }

  // a Tab on a caret puts the indentation at the caret; a selection, even of one line, indents the lines
  if (!event.shiftKey && target.selectionStart === target.selectionEnd) {
    document.execCommand('insertText', false, ' '.repeat(INDENT_SIZE))

    return
  }

  const change = indentChangeOf(target.value, target.selectionStart, target.selectionEnd, direction)

  if (change.edits.length === 0) {
    return
  }

  for (const edit of change.edits.toReversed()) {
    target.setSelectionRange(edit.lineStart, edit.lineStart + edit.leadingLength)
    document.execCommand('insertText', false, edit.spaces)
  }

  target.setSelectionRange(change.selection.start, change.selection.end)
}

/**
 * Follows the scroll of the field with the gutter.
 *
 * @param event The scroll event of the field.
 */
function onScroll(event: Event): void {
  const target = event.target as HTMLTextAreaElement

  scrollTop.value = target.scrollTop
  scrollLeft.value = target.scrollLeft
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
      if (!result.ok) {
        rebuildError.value = result.message
      }
    })
    .catch((error: unknown) => {
      if (generation !== applyCount) {
        return
      }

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

  // a level brings its text from its top: the field and the gutter start there, whatever the scroll of the one before
  scrollTop.value = 0
  scrollLeft.value = 0

  if (field.value !== null) {
    field.value.scrollTop = 0
    field.value.scrollLeft = 0
  }

  // the text is the source of the level: a draft the author left in the editor is the level they see after a reload, and
  // not the level of the files (2026-12-07, the owner)
  if (draft !== '' && draft !== levelSource.value) {
    applySource()
  }
}

watch([fingerprint, levelSource], followLevel, { immediate: true })

/**
 * Takes a keystroke of the field into the text, and into the storage after the quiet window.
 *
 * @param event The input event of the field.
 */
function onInput(event: Event): void {
  const target = event.target as HTMLTextAreaElement

  text.value = target.value
  writer?.write(target.value)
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
    <div class="editor">
      <!-- the numbers of the lines: a column of their own, so the text of the field keeps its width -->
      <div class="gutter" aria-hidden="true" :style="{ width: gutterWidth }">
        <div class="numbers" :style="{ transform: `translateY(-${scrollTop}px)` }">{{ lineNumbers }}</div>
      </div>
      <div class="field">
        <!-- the colours of the source: the text of the field is transparent, so this layer is what the author reads -->
        <pre class="highlight" aria-hidden="true" :style="highlightStyle"><span
          v-for="(segment, index) in segments"
          :key="index"
          :class="`segment-${segment.kind}`"
        >{{ segment.text }}</span></pre>
        <!-- the marks of the whitespace: a dot for a space, an arrow for a tab, the words left blank -->
        <pre class="marks" aria-hidden="true" :style="highlightStyle">{{ marksText }}</pre>
        <textarea
          ref="field"
          class="source"
          :value="text"
          :disabled="!isReady"
          :placeholder="PLACEHOLDER"
          spellcheck="false"
          autocapitalize="off"
          autocomplete="off"
          wrap="off"
          aria-label=".rooms source"
          @input="onInput"
          @keydown="onKeyDown"
          @scroll="onScroll"
        ></textarea>
      </div>
    </div>
    <footer>
      <span v-if="rebuildError !== ''" class="error" v-tooltip="rebuildError">{{ rebuildError }}</span>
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
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: $surface-widget;

  // the field and the numbers of its lines: the gutter keeps a column of its own on the left, the text takes the rest
  .editor {
    display: flex;
    flex: 1;
    min-width: 0;
    min-height: 0;
  }

  // the numbers of the lines: the same font and line height as the field, so a number stands on the row of its line; the
  // column is as tall as the text, and the scroll of the field moves it (the same trick the script viewer uses)
  .gutter {
    flex: none;
    box-sizing: border-box;
    overflow: hidden;
    padding: 8px 6px 8px 8px;
    color: $syntax-gutter;
    font-family: monospace;
    font-size: 12px;
    line-height: 1.5;
    text-align: right;
    background: $surface-app;
    border-right: 1px solid $border-dark;
    pointer-events: none;
    user-select: none;

    .numbers {
      white-space: pre;
    }
  }

  // the field and the colours under it: the two are one box of the same font and the same scroll, and the margin is the
  // padding the owner asked for (2026-12-05): a padding of the field would not move with its scroll
  .field {
    position: relative;
    flex: 1;
    min-width: 0;
    min-height: 0;
    margin: 8px 10px;
  }

  .highlight {
    position: absolute;
    inset: 0;
    // the two layers have to stand on the same row: the pre of the browser has a margin of a line, and the field a
    // padding of its own, and either one moves the colours off the caret (2026-12-06, the owner: the half line slip)
    padding: 0;
    margin: 0;
    overflow: hidden;
    color: $text;
    font-family: monospace;
    font-size: 12px;
    line-height: 1.5;
    white-space: pre;
    pointer-events: none;
    tab-size: 2;
    user-select: none;

    .segment-comment {
      color: $syntax-comment;
    }

    .segment-string {
      color: $syntax-string;
    }

    .segment-number {
      color: $syntax-number;
    }

    .segment-keyword {
      color: $syntax-command;
    }

    .segment-source {
      color: $syntax-label;
    }

    .segment-modifier {
      color: $syntax-operator;
    }

    .segment-alignment {
      color: $syntax-variable;
    }

    .segment-variable {
      color: $syntax-variable;
    }

    .segment-texture {
      color: $syntax-string;
    }

    .segment-brace {
      color: $syntax-punctuation;
    }
  }

  // the marks of the whitespace: over the colours, under the field, with the same font and scroll as both
  .marks {
    position: absolute;
    inset: 0;
    padding: 0;
    margin: 0;
    overflow: hidden;
    color: $syntax-guide;
    font-family: monospace;
    font-size: 12px;
    line-height: 1.5;
    white-space: pre;
    pointer-events: none;
    tab-size: 2;
    user-select: none;
  }

  .source {
    position: absolute;
    inset: 0;
    // the field of the browser has a padding of its own: it would move the caret off the colours under it
    padding: 0;
    width: 100%;
    // the text is the layer under the field: the colours of the source are painted there, and this one only carries the
    // caret, the selection and the typing (2026-12-05, the owner: a simple colouring of the source)
    color: transparent;
    caret-color: $text;
    font-family: monospace;
    font-size: 12px;
    line-height: 1.5;
    white-space: pre;
    background: transparent;
    border: 0;
    outline: none;
    resize: none;
    tab-size: 2;

    &::placeholder {
      color: $text-subtle;
    }

    &:disabled {
      color: $text-muted;
    }
  }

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
