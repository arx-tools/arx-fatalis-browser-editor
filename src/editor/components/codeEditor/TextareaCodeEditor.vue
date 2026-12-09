<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'
import { MathUtils } from 'three'
import {
  diagnosticLinesOf,
  segmentsWithDiagnosticsOf,
  type CodeDiagnostic,
} from '../../modules/editorText/diagnostics.ts'
import { indentChangeOf, INDENT_SIZE } from '../../modules/editorText/indent.ts'
import { commentToggleOf, moveLinesOf, type LineBlockEdit } from '../../modules/editorText/lineEdits.ts'
import { lineCountOf, lineIndicesOfRange, offsetLinesOf } from '../../modules/editorText/lines.ts'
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
    /**
     * The problems of the source: the words of them are underlined, and the gutter marks their lines.
     */
    readonly diagnostics?: readonly CodeDiagnostic[]
    /**
     * The prefix of a line comment of the language of the host, when it has one.
     *
     * @remarks
     * The core knows the editing of the lines (`Alt` and the arrow keys, `Ctrl` and the slash of the layout), and the
     * comment of a line is the language's: `#` in a `.rooms` source, `//` in a script. A host that gives no prefix has no
     * comment toggle, and the other hotkeys work as they are.
     */
    readonly commentPrefix?: string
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
    commentPrefix: undefined,
  },
)

const emit = defineEmits<{
  'update:text': [text: string]
  /**
   * The lines the caret and the selection touch, from one.
   *
   * @remarks
   * A host that shows something of the line of the caret (the `.rooms` editor marks the element a line made, TODO 426)
   * follows the lines the author stands on: the field is the one that knows them, so it says them on every change of the
   * selection.
   */
  'update:lines': [lines: readonly number[]]
}>()

/**
 * The field of the source: the textarea the layers follow.
 */
const field = useTemplateRef<HTMLTextAreaElement>('field')

/**
 * The box of the popup of a diagnostic, so the leave of the field knows when the pointer goes into it.
 */
const popupElement = useTemplateRef<HTMLElement>('popup')

/**
 * The pieces of the text, with the colors of the host and the words a diagnostic marks.
 */
const renderedSegments = computed(() => {
  return segmentsWithDiagnosticsOf(props.segments, props.text, props.diagnostics ?? [])
})

/**
 * The lines the gutter marks for a diagnostic.
 */
const diagnosticLines = computed(() => {
  return diagnosticLinesOf(props.diagnostics ?? [])
})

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
 * The popup of a diagnostic: the message, the place of the word it belongs to, and whether it stands above the word.
 */
type DiagnosticPopup = {
  readonly message: string
  readonly left: number
  readonly top: number
  readonly above: boolean
}

/**
 * The popup of the diagnostic under the pointer, when one is open.
 */
const diagnosticPopup = ref<DiagnosticPopup | undefined>(undefined)

/**
 * How long the popup waits before it closes, in milliseconds.
 *
 * @remarks
 * The pointer has to walk from the word into the popup, and the two are a few pixels apart: the wait is the time of
 * that walk. The `pointerenter` of the popup cancels it, so the popup closes only when the pointer leaves both
 * (2026-12-07, the owner: the hover of a problem, like the one of an editor).
 */
const POPUP_CLOSE_DELAY_IN_MS = 200

/**
 * The wait of the close of the popup, while the pointer is away.
 */
let popupCloseTimer: ReturnType<typeof setTimeout> | undefined

/**
 * The selection of the field: the offsets of its two ends in the text.
 */
const selectionStart = ref(0)
const selectionEnd = ref(0)

/**
 * Stops the wait of the close of the popup.
 */
function cancelPopupClose(): void {
  if (popupCloseTimer !== undefined) {
    clearTimeout(popupCloseTimer)
    popupCloseTimer = undefined
  }
}

/**
 * Puts the popup away right now.
 */
function hideDiagnosticPopup(): void {
  cancelPopupClose()
  diagnosticPopup.value = undefined
}

/**
 * Waits a little before the popup goes away, so the pointer can cross the gap between the word and it.
 */
function schedulePopupClose(): void {
  cancelPopupClose()

  popupCloseTimer = setTimeout(() => {
    popupCloseTimer = undefined
    diagnosticPopup.value = undefined
  }, POPUP_CLOSE_DELAY_IN_MS)
}

/**
 * Reads the message of the diagnostic under the pointer, and opens its popup over the word.
 *
 * @remarks
 * The colored layer is under the field, so the pointer of the field is the one that knows the place: the elements of
 * the point include the underlined piece under the field, and the piece carries the message of its diagnostic. The
 * popup stands over the word, and under it when the word is too close to the top of the window for the box; the text
 * of it is selectable, and the pointer can walk into it without closing it (2026-12-07, the owner).
 *
 * @param event The move of the mouse.
 */
function onPointerMove(event: MouseEvent): void {
  const elements = document.elementsFromPoint(event.clientX, event.clientY)
  const marked = elements.find((element) => {
    return element instanceof HTMLElement && element.classList.contains('segment-error')
  })

  if (!(marked instanceof HTMLElement)) {
    schedulePopupClose()

    return
  }

  const { message } = marked.dataset

  if (message === undefined || message === '') {
    schedulePopupClose()

    return
  }

  cancelPopupClose()

  const box = marked.getBoundingClientRect()
  const above = box.top > 160
  const left = Math.min(Math.max(box.left, 8), Math.max(globalThis.innerWidth - 376, 8))
  let top = box.bottom + 6

  if (above) {
    top = box.top - 6
  }

  diagnosticPopup.value = { message, left, top, above }
}

/**
 * Schedules the close of the popup when the pointer leaves the field.
 *
 * @remarks
 * The popup stands over the field (or under it), so the pointer that walks from the word into the popup leaves the
 * field: the `relatedTarget` of the leave is the popup, and the wait is not started then. The `pointerenter` of the
 * popup cancels a wait the moves of the field started, and the popup closes only when the pointer leaves both
 * (2026-12-07, the owner).
 *
 * @param event The leave of the pointer of the field.
 */
function onPointerLeave(event: MouseEvent): void {
  const related = event.relatedTarget

  if (related instanceof Node && popupElement.value?.contains(related) === true) {
    return
  }

  schedulePopupClose()
}

/**
 * The lines the cursor and the selection touch, from zero.
 */
const activeLineIndices = computed(() => {
  return lineIndicesOfRange(props.text, selectionStart.value, selectionEnd.value)
})

/**
 * The lines whose numbers the gutter marks, from one.
 */
const activeLines = computed(() => {
  return activeLineIndices.value.map((index) => {
    return index + 1
  })
})

/**
 * Reads the selection of the field.
 *
 * @remarks
 * The numbers of the lines of the cursor and of the selection are stronger, and the line of the cursor gets the faint
 * lines at its top and bottom: both read the selection of the field, at every change of it. The host is told the lines
 * the author stands on, the way it is told the text (TODO 426).
 */
function readSelection(): void {
  const element = field.value

  if (element === null) {
    return
  }

  selectionStart.value = element.selectionStart
  selectionEnd.value = element.selectionEnd
  emit('update:lines', activeLines.value)
}

/**
 * The line of the cursor: the line a selection ends at, or the line of the caret.
 */
const caretLine = computed(() => {
  const last = activeLineIndices.value.at(-1)

  if (last === undefined) {
    return 1
  }

  return last + 1
})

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
 * The measures of the field, and the middle of the text of a line, which the marks of the gutter stand on.
 */
type FieldMetrics = TextMetrics & {
  /**
   * The middle of the lowercase text of a line, in pixels from the top of the line box.
   *
   * @remarks
   * The line box is centered on the font's ascent and descent, and the lowercase letters sit above its middle: the mark
   * of a line stands on the middle of the x-height, the way the author sees the line (2026-12-06, the owner: the dots
   * were a pixel above the middle).
   */
  readonly markCenter: number
}

/**
 * The measures of the field, read from its computed style.
 */
const metrics = ref<FieldMetrics | undefined>(undefined)

/**
 * The place of the mark of a line, in the gutter.
 *
 * @remarks
 * The numbers of the gutter start under its padding, and the scroll of the field moves them: the dot of a diagnostic
 * follows the row of its line the same way.
 *
 * @param line The line of the source, from one.
 *
 * @returns The top of the mark, as a CSS length.
 */
function diagnosticTopOf(line: number): string {
  const measured = metrics.value

  if (measured === undefined) {
    return '0px'
  }

  // the lane is as tall as the numbers, and its own box does not move with the scroll of the field
  const lineOffset = (line - 1) * measured.lineHeight

  return `${Math.round(lineOffset + measured.markCenter - scrollTop.value)}px`
}

/**
 * The style of the faint lines of the line of the cursor: the top and the bottom of the line, from the end of its text
 * to the end of the field.
 */
const caretLineStyle = computed(() => {
  const measured = metrics.value

  if (measured === undefined) {
    return undefined
  }

  const line = caretLine.value
  const marks = marksLines.value[line - 1]
  const columns = marks?.marks.length ?? 0
  const textWidth = columns * measured.charWidth
  const lineOffset = (line - 1) * measured.lineHeight
  const left = measured.paddingLeft + textWidth - scrollLeft.value
  const top = measured.paddingTop + lineOffset - scrollTop.value

  return {
    top: `${Math.round(top)}px`,
    left: `${Math.round(left)}px`,
    height: `${Math.round(measured.lineHeight)}px`,
  }
})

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

  hideDiagnosticPopup()
}

/**
 * Puts the caret on a place of the source, and scrolls the field so the line stands in the middle of it.
 *
 * @remarks
 * A host that shows the place of a face of the level in the text reveals the line of the room that built it; a host
 * that lists the problems of the source reveals the word of one of them: the caret stands on its column, the editor
 * takes the focus, and the author types where the problem is (2026-12-07, the owner).
 *
 * @param line The line to reveal, from one.
 * @param column The column of the line to put the caret on, from one; the end of the line when it is past it.
 * @param focus True to take the keyboard (the jump of a problem); false to only move the caret line and the scroll,
 * and let the field go (the face of the level, which must not keep the keys out of the 3D view).
 */
function revealPosition(line: number, column = 1, focus = true): void {
  const element = field.value
  const measured = metrics.value

  if (element === null || measured === undefined) {
    return
  }

  const lines = offsetLinesOf(props.text)
  // the caret at the end of a text that ends with a line break stands on the empty line after it, and so does the line a
  // problem of that place names
  let count = lines.length

  if (props.text.endsWith('\n')) {
    count = count + 1
  }

  const index = Math.min(Math.max(line, 1), Math.max(count, 1)) - 1
  const lineStart = lines[index]?.start ?? props.text.length
  const lineLength = lines[index]?.text.length ?? 0
  const offset = lineStart + Math.min(Math.max(column - 1, 0), lineLength)
  const lineOffset = index * measured.lineHeight
  const lineTop = measured.paddingTop + lineOffset
  const visible = element.clientHeight - measured.lineHeight
  const half = visible / 2

  if (focus) {
    element.focus()
    element.setSelectionRange(offset, offset)
    readSelection()
  } else {
    // the face of the level moves the faint line of the caret and the scroll, but the field lets the keyboard go: the
    // field's own selection stays where the author left it, and the click of the next edit decides it (2026-12-08)
    element.blur()
    selectionStart.value = offset
    selectionEnd.value = offset
  }

  element.scrollTop = Math.max(0, lineTop - half)
  readScroll()
}

/**
 * Puts the caret line on the start of a line of the source, without taking the keyboard.
 *
 * @remarks
 * The picked face of the level reveals the line of its room: the faint line of the caret and the scroll follow, but the
 * editor lets the keyboard go (a field that had the focus loses it). A pointer locked in the 3D view keeps the keys of
 * the scene, and the author does not type into the source by a click of the level (2026-12-08, the owner).
 *
 * @param line The line to reveal, from one.
 */
function revealLine(line: number): void {
  revealPosition(line, 1, false)
}

/**
 * Reads the place of the caret in the field.
 *
 * @remarks
 * The host that keeps a step of the source in the history takes the caret with it, so an undo or a redo can reveal the
 * place of the change (TODO 425). The field is a textarea: the caret is the place the selection starts at, which is the
 * one the author sees when nothing is selected.
 *
 * @returns The offset of the caret from the start of the text.
 */
function caretOffset(): number {
  return field.value?.selectionStart ?? 0
}

defineExpose({ caretOffset, revealLine, revealPosition })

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

  const capitals = canvas.measureText('M')
  const lowercase = canvas.measureText('x')
  const fontAscent = capitals.fontBoundingBoxAscent
  const fontDescent = capitals.fontBoundingBoxDescent
  const xHeight = lowercase.actualBoundingBoxAscent
  let markCenter = lineHeight / 2

  if (fontAscent !== undefined && fontDescent !== undefined && xHeight !== undefined) {
    const halfLeading = (lineHeight - (fontAscent + fontDescent)) / 2
    const halfXHeight = xHeight / 2

    markCenter = halfLeading + fontAscent - halfXHeight
  }

  metrics.value = {
    charWidth: capitals.width,
    lineHeight,
    paddingTop: Number.parseFloat(style.paddingTop),
    paddingLeft: Number.parseFloat(style.paddingLeft),
    markCenter: MathUtils.clamp(markCenter, 0, lineHeight),
  }
}

/**
 * Indents or outdents the lines of the selection, or puts an indentation at the caret.
 *
 * @remarks
 * The edits run from the last line to the first, so the offsets of the lines above stay the ones of the source. Every
 * edit is an insertion over the selected range, so the browser keeps its own undo, and the field reports the new text to
 * the host.
 *
 * @param event The key press of a Tab.
 */
function indentLinesOf(event: KeyboardEvent): void {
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
 * Reads the change of the lines a keystroke asks for, when it asks for one.
 *
 * @remarks
 * The two hotkeys are the ones of the editors: `Alt` and the arrow keys move the lines of the selection over the line
 * beside them, and `Ctrl` with the slash of the layout comments them out (2026-12-08, the owner). The slash is the
 * character the layout gives under `Ctrl`, so the binding is the same chord on every keyboard. A host without a comment
 * prefix has no toggle.
 *
 * @param event The key press of the field.
 *
 * @returns The change, or `undefined` when the keystroke is not one of the two hotkeys.
 */
function blockEditOf(event: KeyboardEvent): LineBlockEdit | undefined {
  const element = field.value

  if (element === null) {
    return undefined
  }

  const { selectionStart: start, selectionEnd: end } = element

  if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
    if (event.key === 'ArrowUp') {
      return moveLinesOf(element.value, start, end, 'up')
    }

    if (event.key === 'ArrowDown') {
      return moveLinesOf(element.value, start, end, 'down')
    }
  }

  if (props.commentPrefix === undefined || !event.ctrlKey || event.altKey || event.metaKey) {
    return undefined
  }

  if (event.key !== '/') {
    return undefined
  }

  return commentToggleOf(element.value, start, end, props.commentPrefix)
}

/**
 * Puts a change of the lines on the field, as one insert, so the browser undoes it in one step.
 *
 * @remarks
 * The field replaces one range of itself with one text: the change is a single step of the native undo of the field, and
 * the scroll stays where the author had it. The selection the change gives back is the one of the author, over the lines
 * they moved or commented.
 *
 * @param change The change to put on the field.
 */
function applyLineEdit(change: LineBlockEdit): void {
  const element = field.value

  if (element === null) {
    return
  }

  const { scrollTop: top } = element

  element.setSelectionRange(change.edit.start, change.edit.end)

  if (change.edit.text === '') {
    document.execCommand('delete')
  } else {
    document.execCommand('insertText', false, change.edit.text)
  }

  element.setSelectionRange(change.selection.start, change.selection.end)
  readSelection()
  element.scrollTop = top
}

/**
 * Keeps the keys of the editing of a source in the field.
 *
 * @remarks
 * The field is a `textarea`, and the browser would use some of these keys for itself: the Tab would leave the field, the
 * arrows with `Alt` would move by words, and the slash with `Ctrl` would open the quick find of the browser. The core
 * takes the three that belong to the editing of the lines: the Tab indents, the arrows move the lines of the selection,
 * and the slash comments them (2026-12-08, the owner).
 *
 * @param event The key press of the field.
 */
function onKeyDown(event: KeyboardEvent): void {
  if (event.key === 'Tab' && !event.altKey && !event.ctrlKey && !event.metaKey) {
    indentLinesOf(event)

    return
  }

  const block = blockEditOf(event)

  if (block !== undefined) {
    event.preventDefault()
    applyLineEdit(block)
  }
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
  readSelection()
  hideDiagnosticPopup()
}

onMounted(() => {
  readScroll()
  measure()
  readSelection()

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
  cancelPopupClose()
})
</script>

<template>
  <div class="editor">
    <!-- the numbers of the lines: a column of their own, so the text of the field keeps its width -->
    <CodeGutter
      :line-count="gutterLines"
      :scroll-top="scrollTop"
      :width="gutterWidth"
      :min-digits="gutterMinDigits"
      :active-lines="activeLines"
    >
      <span
        v-for="line in diagnosticLines"
        :key="line"
        class="diagnostic-dot"
        :style="{ top: diagnosticTopOf(line) }"
      />
    </CodeGutter>
    <div class="field">
      <!-- the colors of the source: the text of the field is transparent, so this layer is what the author reads -->
      <pre
        class="highlight"
        aria-hidden="true"
      ><span class="highlight-text" :style="{ transform: scrollTransform }"><span
        v-for="(segment, index) in renderedSegments"
        :key="index"
        :class="[`segment-${segment.kind}`, { 'segment-error': segment.error }]"
        :data-message="segment.message"
      >{{ segment.text }}</span></span></pre>
      <!-- the marks of the whitespace: a dot for a space, an arrow for a tab, the words left blank -->
      <WhitespaceLayer class="marks" :text="marksText" :transform="scrollTransform" />
      <!-- the guides of the indentation: a line at every tab stop below the indentation of a line -->
      <div v-if="guidesVisible" class="guides" aria-hidden="true">
        <div class="guide-text" :style="{ transform: scrollTransform }">
          <span v-for="guide in guideSpans" :key="guide.key" class="guide" :style="guide.style" />
        </div>
      </div>
      <!-- the faint lines of the line of the cursor: from the end of its text to the end of the field -->
      <div class="caret-line-layer" aria-hidden="true">
        <div v-if="caretLineStyle !== undefined" class="caret-line" :style="caretLineStyle" />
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
        @select="readSelection"
        @keyup="readSelection"
        @mouseup="readSelection"
        @focus="readSelection"
        @paste="onPaste"
        @mousemove="onPointerMove"
        @mouseleave="onPointerLeave"
        @scroll="readScroll"
        @drop.prevent
      ></textarea>
    </div>
    <!-- the popup of the diagnostic under the pointer: it stands over the underlined word, in the place of the window
    (a transformed host would move a fixed box, so it goes to the body), and the pointer can walk from the word into it
    without closing it, so its text is selectable and a later action has a place (2026-12-07, the owner) -->
    <Teleport to="body">
      <div
        v-if="diagnosticPopup !== undefined"
        ref="popup"
        class="diagnostic-popup"
        :class="{ 'is-above': diagnosticPopup.above }"
        :style="{ left: `${diagnosticPopup.left}px`, top: `${diagnosticPopup.top}px` }"
        @pointerenter="cancelPopupClose"
        @pointerleave="schedulePopupClose"
      >
        <p class="diagnostic-popup-message">{{ diagnosticPopup.message }}</p>
      </div>
    </Teleport>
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

// the word a diagnostic marks: the color of its token stays, and a red wavy line goes under it
.segment-error {
  // the piece stands on the row of the line, not only on the box of its glyphs: the vertical padding reaches the top
  // and the bottom of the line box, so the pointer finds the diagnostic anywhere over the text (2026-12-06, the owner:
  // the tooltip went away a pixel below the middle of the word)
  padding-top: 2px;
  padding-bottom: 2px;
  text-decoration: underline wavy $diagnostic-error;
  text-decoration-skip-ink: none;
  text-underline-offset: 2px;
  // the piece takes the pointer of the point, so the field finds the message of its diagnostic under the cursor
  pointer-events: auto;
}

// the mark of a line of a diagnostic in the lane: the dot follows the row of the line
.diagnostic-dot {
  position: absolute;
  left: 2px;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: $diagnostic-error;
  pointer-events: none;
  transform: translateY(-50%);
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

// the popup of a diagnostic: it stands over the underlined word (or under it, when there is no room over it), and the
// pointer can walk from the word into it without closing it, so its text is selectable (2026-12-07, the owner)
.diagnostic-popup {
  position: fixed;
  z-index: 10000;
  max-width: 360px;
  padding: 6px 8px;
  color: $text;
  font-size: 11px;
  line-height: 1.4;
  background: $surface-float;
  border: 1px solid $border-dark;
  border-radius: 3px;
  box-shadow: 0 4px 12px rgba($ink, 0.4);
  pointer-events: auto;
  user-select: text;

  &.is-above {
    transform: translateY(-100%);
  }
}

.diagnostic-popup-message {
  margin: 0;
  white-space: normal;
  word-break: break-word;
}

// the line of the cursor: a faint line at its top and its bottom, from the end of the text of the line to the end of the
// field, the way the editors of the trade show where the cursor stands
.caret-line-layer {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
}

.caret-line {
  position: absolute;
  right: 0;
  box-sizing: border-box;
  border-top: 1px solid rgba($text, 0.2);
  border-bottom: 1px solid rgba($text, 0.2);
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
  color: $syntax-command;
}

.segment-modifier {
  color: $syntax-rooms-alignment;
}

.segment-alignment {
  color: $syntax-rooms-alignment;
}

.segment-variable {
  color: $syntax-rooms-variable;
}

.segment-cursor-name {
  color: $syntax-rooms-cursor-name;
}

.segment-texture {
  color: $syntax-rooms-texture;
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
