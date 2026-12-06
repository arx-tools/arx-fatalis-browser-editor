<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'
import { indentChangeOf, INDENT_SIZE } from '../../modules/editorText/indent.ts'
import { lineCountOf } from '../../modules/editorText/lines.ts'
import { guideSpansOf, type GuideSpan, type TextMetrics } from '../../modules/editorText/guides.ts'
import { marksTextOf, whitespaceLinesOf } from '../../modules/editorText/marks.ts'
import CodeGutter from './CodeGutter.vue'
import WhitespaceLayer from './WhitespaceLayer.vue'

/**
 * The editable body of a source: the field, the colors under it, the marks of the whitespace, the guides of the
 * indentation and the numbers of the lines.
 *
 * @remarks
 * The `.rooms` editor and the editor of the ASL scripts read and write their texts the same way: a `textarea` holds the
 * text (the browser keeps its own undo), and the layers under it draw what the field can not (the colors of the tokens,
 * the dots of the whitespace, the guides of the indentation, the numbers of the lines). The text of the field is
 * transparent, so the author reads the layers through it (the trick the `.rooms` editor proved, 2026-12-05).
 *
 * The host gives the text and the pieces the colors are drawn from (its highlighter), and takes every change back with
 * `update:text`: the field does not know the language of the source. The Tab and the Enter of the field are the editing
 * of a source, and they stay here: a Tab indents the lines of the selection (or the caret), and an Enter keeps the
 * indentation of the line it breaks.
 *
 * The layers move with the scroll of the field: the numbers follow the rows, and the marks and the guides follow the
 * text. The colors and the marks are read whole, the guides only for the window the field shows (a script of thousands
 * of lines would draw a guide for every line of its blocks otherwise).
 */
const props = withDefaults(
  defineProps<{
    /**
     * The text of the source.
     */
    readonly text: string
    /**
     * The pieces of the text, with the kind of each, in the order of the text.
     *
     * @remarks
     * The pieces cover the text without a gap: the layer of the colors is what the author reads, so a piece that dropped
     * a character would move the rest of its line off the field. The kind names a class of the layer
     * (`segment-<kind>`), and the style of the component gives it a color.
     */
    readonly segments: ReadonlyArray<{ readonly kind: string; readonly text: string }>
    /**
     * The name of the field, for the screen reader.
     */
    readonly fieldLabel: string
    /**
     * The number of the lines the gutter numbers.
     *
     * @remarks
     * The host that counts the rows itself gives the number (the `.rooms` editor numbers the empty line the caret
     * stands on after a break at the end of the text); the host that leaves it out gets the lines of the text.
     */
    readonly lineCount?: number
    /**
     * The width of the gutter, as a CSS length.
     */
    readonly gutterWidth?: string
    /**
     * The least number of digits the gutter keeps room for.
     */
    readonly gutterMinDigits?: number
    /**
     * Whether the marks of the whitespace are drawn.
     */
    readonly whitespaceVisible?: boolean
    /**
     * Whether the guides of the indentation are drawn.
     */
    readonly guidesVisible?: boolean
    /**
     * Whether the field can not take the focus (a source that has no level yet).
     */
    readonly disabled?: boolean
    /**
     * Whether the field takes no edit, but keeps its text and its selection (a dialog that is loading).
     */
    readonly readOnly?: boolean
    /**
     * The hint of an empty field.
     */
    readonly placeholder?: string
  }>(),
  {
    lineCount: undefined,
    gutterWidth: undefined,
    gutterMinDigits: 0,
    whitespaceVisible: false,
    guidesVisible: false,
    disabled: false,
    readOnly: false,
    placeholder: undefined,
  },
)

const emit = defineEmits<{
  'update:text': [text: string]
}>()

/**
 * The field of the source: the textarea the layers follow.
 */
const field = useTemplateRef<HTMLTextAreaElement>('field')

/**
 * The number of the lines of the source, as the gutter shows them.
 */
const gutterLines = computed(() => {
  return props.lineCount ?? lineCountOf(props.text)
})

/**
 * The lines of the marks of the whitespace.
 */
const marksLines = computed(() => {
  return whitespaceLinesOf(props.text)
})

/**
 * The text of the layer of the marks: one character for every column of the source.
 */
const marksText = computed(() => {
  if (!props.whitespaceVisible) {
    return ''
  }

  return marksTextOf(marksLines.value)
})

/**
 * How far the field is scrolled down, in pixels.
 */
const scrollTop = ref(0)

/**
 * How far the field is scrolled sideways, in pixels.
 */
const scrollLeft = ref(0)

/**
 * How tall the window of the field is, in pixels.
 */
const windowHeight = ref(0)

/**
 * The transform of the layers: the scroll of the field moves their text with it.
 *
 * @remarks
 * The boxes of the layers stay on the field, and only their content moves: a layer that moved its own box would slip
 * out of the field (the field does not clip), and after a page of scroll it would be above it altogether.
 */
const scrollTransform = computed(() => {
  return `translate(-${scrollLeft.value}px, -${scrollTop.value}px)`
})

/**
 * The measures of the field, read from its computed style.
 */
const metrics = ref<TextMetrics | undefined>(undefined)

/**
 * The observer of the size of the field, while the component is mounted.
 */
let observer: ResizeObserver | undefined

/**
 * The guides of the indentation of the window the field shows.
 *
 * @remarks
 * A guide is a line of a pixel at a tab stop below the indentation of a line, and a block of lines shares one: the layer
 * gets one span for a block, for the lines of the window. The spans stand in the coordinates of the whole text, and the
 * scroll of the field moves them with it.
 */
const guideSpans = computed<GuideSpan[]>(() => {
  const measured = metrics.value

  if (measured === undefined || !props.guidesVisible) {
    return []
  }

  return guideSpansOf(marksLines.value, measured, { top: scrollTop.value, height: windowHeight.value })
})

/**
 * Reads the scroll of the field, and the height of its window.
 */
function readScroll(): void {
  const element = field.value

  if (element === null) {
    return
  }

  scrollTop.value = element.scrollTop
  scrollLeft.value = element.scrollLeft
  windowHeight.value = element.clientHeight
}

/**
 * Reads the measures of the field.
 *
 * @remarks
 * The guides are placed by the width of a character and the height of a line, and neither is a constant of the language:
 * the font of the editor and its size are the ones of the field. The canvas measures the font the field computes, so a
 * change of the palette or of the stylesheet is read here.
 */
function measure(): void {
  const element = field.value

  if (element === null) {
    return
  }

  const style = globalThis.getComputedStyle(element)
  const canvas = document.createElement('canvas').getContext('2d')
  const lineHeight = Number.parseFloat(style.lineHeight)

  if (canvas === null || !Number.isFinite(lineHeight)) {
    return
  }

  canvas.font = `${style.fontSize} ${style.fontFamily}`

  metrics.value = {
    charWidth: canvas.measureText('M').width,
    lineHeight,
    paddingTop: Number.parseFloat(style.paddingTop),
    paddingLeft: Number.parseFloat(style.paddingLeft),
  }
}

/**
 * Keeps Tab in the field: a selection indents the lines it touches, a caret takes an indentation level.
 *
 * @remarks
 * The edits run from the last line to the first, so the offsets of the lines above stay the ones of the source. Every
 * edit is an insertion over the selected range, so the browser keeps its own undo, and the field reports the new text to
 * the host.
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
 * Keeps the indentation of a line the Enter breaks.
 *
 * @remarks
 * A textarea breaks the line at the caret, and the new line starts at the first column: the editor takes the leading
 * whitespace of the line the break is on into the new one, the way every editor does it (2026-12-05, the owner).
 *
 * @param event The input the browser is about to make.
 */
function onBeforeInput(event: InputEvent): void {
  if (event.inputType !== 'insertParagraph' && event.inputType !== 'insertLineBreak') {
    return
  }

  event.preventDefault()

  const element = field.value

  if (element === null) {
    return
  }

  const lineStart = element.value.lastIndexOf('\n', element.selectionStart - 1) + 1
  const indent = /^[\t ]*/u.exec(element.value.slice(lineStart))?.[0] ?? ''

  document.execCommand('insertLineBreak')

  if (indent !== '') {
    document.execCommand('insertText', false, indent)
  }
}

/**
 * Takes a paste as plain text, with newline line ends.
 *
 * @remarks
 * The clipboard may carry CRLF from a file of the game or from another editor, and the scripts and the sources are texts
 * of newlines: the line ends are normalized before the text goes in. The insert is an `execCommand`, so the browser
 * keeps its own undo, and a paste is one step of it (2026-12-06, the owner: the line ends of a pasted script).
 *
 * @param event The paste the browser is about to make.
 */
function onPaste(event: ClipboardEvent): void {
  const data = event.clipboardData

  if (data === null) {
    return
  }

  event.preventDefault()

  const text = data.getData('text/plain').replaceAll(/\r\n?/gu, '\n')

  if (text !== '') {
    document.execCommand('insertText', false, text)
  }
}

/**
 * Takes a keystroke of the field to the host.
 *
 * @param event The input event of the field.
 */
function onInput(event: Event): void {
  emit('update:text', (event.target as HTMLTextAreaElement).value)
}

onMounted(() => {
  readScroll()
  measure()

  const element = field.value

  if (element !== null && typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(() => {
      measure()
      readScroll()
    })

    observer.observe(element)
  }
})

onBeforeUnmount(() => {
  observer?.disconnect()
  observer = undefined
})
</script>

<template>
  <div class="editor">
    <!-- the numbers of the lines: a column of their own, so the text of the field keeps its width -->
    <CodeGutter :line-count="gutterLines" :scroll-top="scrollTop" :width="gutterWidth" :min-digits="gutterMinDigits" />
    <div class="field">
      <!-- the colors of the source: the text of the field is transparent, so this layer is what the author reads -->
      <pre
        class="highlight"
        aria-hidden="true"
      ><span class="highlight-text" :style="{ transform: scrollTransform }"><span
        v-for="(segment, index) in segments"
        :key="index"
        :class="`segment-${segment.kind}`"
      >{{ segment.text }}</span></span></pre>
      <!-- the marks of the whitespace: a dot for a space, an arrow for a tab, the words left blank -->
      <WhitespaceLayer class="marks" :text="marksText" :transform="scrollTransform" />
      <!-- the guides of the indentation: a line at every tab stop below the indentation of a line -->
      <div v-if="guidesVisible" class="guides" aria-hidden="true">
        <div class="guide-text" :style="{ transform: scrollTransform }">
          <span v-for="guide in guideSpans" :key="guide.key" class="guide" :style="guide.style" />
        </div>
      </div>
      <textarea
        ref="field"
        class="source"
        :value="text"
        :disabled="disabled"
        :readonly="readOnly"
        :placeholder="placeholder"
        :aria-label="fieldLabel"
        spellcheck="false"
        autocapitalize="off"
        autocomplete="off"
        wrap="off"
        @input="onInput"
        @keydown="onKeyDown"
        @beforeinput="onBeforeInput"
        @paste="onPaste"
        @scroll="readScroll"
        @drop.prevent
      ></textarea>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use '../../palette' as *;

// the field and the numbers of its lines: the gutter keeps a column of its own on the left, the text takes the rest
.editor {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
}

// the numbers of the lines: the same font and line height as the field, so a number stands on the row of its line; the
// column is as tall as the text, and the scroll of the field moves it
.gutter {
  padding: var(--code-gutter-padding, 8px 6px 8px 8px);
  color: var(--code-gutter-color, #{$syntax-gutter});
  font-family: monospace;
  font-size: var(--code-font-size, 12px);
  line-height: var(--code-line-height, 1.5);
  background: var(--code-gutter-background, #{$surface-app});
  border-right: var(--code-gutter-border, 1px solid #{$border-dark});
  pointer-events: none;
}

// the field and the colors under it: the two are one box of the same font and the same scroll
.field {
  position: relative;
  flex: 1;
  min-width: 0;
  min-height: 0;
  margin: var(--code-field-margin, 0);
}

.highlight {
  position: absolute;
  inset: 0;
  // the two layers have to stand on the same row: the pre of the browser has a margin of a line, and the field a padding
  // of its own, and either one moves the colors off the caret (2026-12-06, the owner: the half line slip)
  padding: var(--code-padding, 0);
  margin: 0;
  overflow: hidden;
  color: $text;
  font-family: monospace;
  font-size: var(--code-font-size, 12px);
  line-height: var(--code-line-height, 1.5);
  white-space: pre;
  pointer-events: none;
  tab-size: 2;
  user-select: none;
}

// the text of the colors: the box stays on the field, and the text moves under its scroll
.highlight-text {
  display: block;
  white-space: pre;
}

// the marks of the whitespace: over the colors, under the field, with the same font and scroll as both
.marks {
  color: var(--code-marks-color, #{$syntax-guide});
  font-family: monospace;
  font-size: var(--code-font-size, 12px);
  line-height: var(--code-line-height, 1.5);
  tab-size: 2;
}

// the guides of the indentation: a pixel wide, at the tab stops below the indentation of a line, for the lines the
// window of the field shows (the layer is read again when the field scrolls)
.guides {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
  user-select: none;
}

// the guides stand in the coordinates of the whole text, and the box of the layer stays on the field: the text moves
// under its scroll, the same way the colors and the marks do
.guide-text {
  position: absolute;
  inset: 0;
}

.guide {
  position: absolute;
  width: 1px;
  background: var(--code-guides-color, #{$syntax-guide});
}

.source {
  position: absolute;
  inset: 0;
  // the text is the layer under the field: the colors of the source are painted there, and this one only carries the
  // caret, the selection and the typing
  padding: var(--code-padding, 0);
  color: transparent;
  caret-color: $text;
  font-family: monospace;
  font-size: var(--code-font-size, 12px);
  line-height: var(--code-line-height, 1.5);
  white-space: pre;
  background: transparent;
  border: 0;
  outline: none;
  resize: none;
  tab-size: 2;

  &::placeholder {
    color: $text-subtle;
  }
}

// the colors of the tokens of the two languages: one class per kind of the highlighter of a host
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

.segment-asl-comment {
  color: $syntax-comment;
  font-style: italic;
}

.segment-asl-command {
  color: $syntax-command;
}

.segment-asl-event {
  color: $syntax-event;
}

.segment-asl-flow {
  color: $syntax-flow;
}

.segment-asl-variable {
  color: $syntax-variable;
}

.segment-asl-string {
  color: $syntax-string;
}

.segment-asl-number {
  color: $syntax-number;
}

.segment-asl-label {
  color: $syntax-label;
}

.segment-asl-operator {
  color: $syntax-operator;
}

.segment-asl-interpolation {
  color: $syntax-interpolation;
}

.segment-asl-flag {
  color: $syntax-flag;
}

.segment-asl-punctuation {
  color: $syntax-punctuation;
}
</style>
