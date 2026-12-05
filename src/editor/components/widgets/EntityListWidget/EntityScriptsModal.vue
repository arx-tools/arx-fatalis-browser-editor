<script setup lang="ts">
import { RotateCcw } from 'lucide-vue-next'
import { computed, nextTick, onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch } from 'vue'
import Modal from '../../Modal.vue'
import RowActionButton from '../../RowActionButton.vue'
import { readDataFile } from '../../../modules/level/source/dataDir.ts'
import { entityScriptPathsOf } from '../../../modules/level/entities/interactiveModel/paths.ts'
import type { EntityRow } from '../../../modules/level/entities/entityRows.ts'
import {
  createScriptEditWriter,
  normalizeScriptTextOf,
  scriptEditKeyOf,
  scriptEditStore,
  scriptMarkOf,
  type ScriptEdit,
  type ScriptEditWriter,
  type ScriptMark,
} from '../../../modules/asl/scriptEdits.ts'
import {
  clearAllPanelHighlightsOf,
  lineCountOf,
  panelTextOf,
  setPanelHighlightsOf,
  textPointOf,
} from '../../../modules/asl/scriptHighlights.ts'
import { indentChangeOf, INDENT_SIZE } from '../../../modules/asl/indent.ts'
import { guideRunsOf, marksTextOf, whitespaceLinesOf, type WhitespaceLine } from '../../../modules/asl/whitespace.ts'

/**
 * The scripts of an entity, and the editor of them.
 *
 * @remarks
 * The game keeps two scripts for an entity: the one beside its model (the **main** script), and the one in a folder of
 * the four digit identifier of the instance (the **instance** script). The dialog shows them side by side, each in a
 * panel of its own that scrolls, so the author reads the ASL of an entity without leaving the editor (2026-12-03, the
 * owner).
 *
 * The panels are **editors**: a `contenteditable` holds the text, and the browser keeps its own undo (`Ctrl+Z`), so the
 * undo of the field is the undo of the text and not the undo of the level (2026-12-04, the owner: the two must not be
 * mixed). The colors of the language stay: the tokens are painted with the CSS Custom Highlight API, which does not
 * touch the nodes of the field (TODO 374, 381).
 *
 * The text goes into the browser storage as the author types it ({@link scriptEditStore}), a record for the level and
 * the path, so a reload of the page does not lose the work. The file of the data directory is the baseline of the
 * **Edited** mark: the mark says the text of the panel is not the one of the game any more. A panel can be reverted to
 * the file, which forgets the record.
 *
 * The data directory is the source of a panel: a session without one, or without the file, says which path it looked
 * for instead of showing an empty panel, and the editor starts from an empty text (the file the export creates).
 */
const props = defineProps<{
  /**
   * The row of the entity the dialog belongs to.
   */
  readonly row: EntityRow
  /**
   * The fingerprint of the scene of the level, which the records of the edits are keyed by.
   *
   * @remarks
   * A dialog of a level that is not loaded has no fingerprint, and then nothing is stored: the panels still edit the
   * text of the session, the marks compare it to the file.
   */
  readonly levelFingerprint: string | undefined
}>()

const emit = defineEmits<{
  close: []
}>()

/**
 * The two panels of the dialog, by their key.
 */
type PanelKey = 'main' | 'instance'

/**
 * The state of one panel.
 */
type Panel = {
  /**
   * The text of the file of the data directory, with newline line ends.
   */
  readonly fileText: string
  /**
   * Whether the data directory has the file.
   *
   * @remarks
   * A file the data directory does not have is not an error: the exported archive creates the file when it carries the
   * text of the panel.
   */
  readonly found: boolean
  /**
   * The text of the editor.
   */
  readonly text: string
}

/**
 * A file of a script, as the data directory gave it.
 */
type ScriptFile = {
  /**
   * The text of the file, with the line ends of the editor.
   */
  readonly text: string
  /**
   * Whether the data directory has the file.
   */
  readonly found: boolean
}

/**
 * The decoder of the game's scripts, which are ISO 8859-15, not UTF-8 (2026-12-03, the owner).
 */
const decoder = new TextDecoder('iso-8859-15')

/**
 * The path of the two scripts of the entity.
 */
const paths = computed(() => {
  return entityScriptPathsOf({ identifier: props.row.identifier, name: props.row.name })
})

/**
 * The key of the record of each panel, when the level has a fingerprint.
 */
const records = computed<{ readonly main: string; readonly instance: string } | undefined>(() => {
  const fingerprint = props.levelFingerprint

  if (fingerprint === undefined) {
    return undefined
  }

  return {
    main: scriptEditKeyOf(fingerprint, paths.value.main),
    instance: scriptEditKeyOf(fingerprint, paths.value.instance),
  }
})

/**
 * The text of the editor, the file behind it and the export, by the panel.
 */
const panels = shallowRef<{ readonly main: Panel; readonly instance: Panel }>({
  main: { fileText: '', found: false, text: '' },
  instance: { fileText: '', found: false, text: '' },
})

/**
 * What the dialog has to say of the files.
 */
const state = shallowRef<'loading' | 'ready'>('loading')

/**
 * The writer of the records of this dialog: a keystroke waits, the close of the dialog writes it.
 */
const writer: ScriptEditWriter = createScriptEditWriter(scriptEditStore)

/**
 * The tooltip of the mark of an edited script.
 *
 * @remarks
 * The file of the data directory is the original of the game: the mark says the text of the panel is not that one any
 * more, so the export of the level is the way the text goes back to the game (2026-12-05, the owner).
 */
const EDITED_TOOLTIP = 'The code differs from the original script that can be found in the pak files'

/**
 * The panel the browser is composing a character into, if any.
 *
 * @remarks
 * A composition (an IME, a dead key) changes the text in steps, and a highlight built in the middle of it disturbs the
 * field: the text is read when the composition ends.
 */
let composingPanel: PanelKey | undefined

/**
 * The panels whose colors wait for the next frame.
 */
const waitingHighlights = new Set<PanelKey>()

/**
 * The frame the waiting panels are colored in, while one is asked for.
 */
let highlightFrame: number | undefined

const mainEditable = useTemplateRef<HTMLElement>('mainEditable')
const instanceEditable = useTemplateRef<HTMLElement>('instanceEditable')
const mainCode = useTemplateRef<HTMLElement>('mainCode')
const instanceCode = useTemplateRef<HTMLElement>('instanceCode')
const mainMarks = useTemplateRef<HTMLElement>('mainMarks')
const instanceMarks = useTemplateRef<HTMLElement>('instanceMarks')

/**
 * Reads the element of a panel.
 *
 * @param key The panel to read.
 *
 * @returns The element of the text, or `undefined` while the dialog is not mounted.
 */
function editableOf(key: PanelKey): HTMLElement | undefined {
  if (key === 'main') {
    return mainEditable.value ?? undefined
  }

  return instanceEditable.value ?? undefined
}

/**
 * Reads the box that scrolls a panel.
 *
 * @param key The panel to read.
 *
 * @returns The element of the scroll box, or `undefined` while the dialog is not mounted.
 */
function codeOf(key: PanelKey): HTMLElement | undefined {
  if (key === 'main') {
    return mainCode.value ?? undefined
  }

  return instanceCode.value ?? undefined
}

/**
 * Reads the layer of the marks of a panel.
 *
 * @param key The panel to read.
 *
 * @returns The element of the marks, or `undefined` while the dialog is not mounted.
 */
function marksOf(key: PanelKey): HTMLElement | undefined {
  if (key === 'main') {
    return mainMarks.value ?? undefined
  }

  return instanceMarks.value ?? undefined
}

/**
 * The lines of the marks of the two panels.
 *
 * @remarks
 * A line of the marks is one character for every column of the line of the script: a dot for a space, an arrow for a
 * tab, a blank for every other character. The layer of the marks stands under the text of the field, so the dots and
 * the arrows read the whitespace of the script without the text being split into elements (2026-12-04, the owner).
 */
type WhitespacePanels = {
  readonly main: readonly WhitespaceLine[]
  readonly instance: readonly WhitespaceLine[]
}

const whitespace = shallowRef<WhitespacePanels>({ main: [], instance: [] })

/**
 * The measures of the text of a panel, which place the marks and the guides.
 */
type TextMetrics = {
  /**
   * The width of one character of the font, in pixels.
   */
  readonly charWidth: number
  /**
   * The height of one line, in pixels.
   */
  readonly lineHeight: number
  readonly paddingTop: number
  readonly paddingLeft: number
}

/**
 * The measures of the field, read from its computed style.
 */
const metrics = shallowRef<TextMetrics | undefined>(undefined)

/**
 * How far a panel is scrolled, and how tall its window is.
 */
type ScrollState = {
  readonly top: number
  readonly height: number
}

/**
 * The scroll of the two panels.
 */
const scrollState = shallowRef<{ readonly main: ScrollState; readonly instance: ScrollState }>({
  main: { top: 0, height: 0 },
  instance: { top: 0, height: 0 },
})

/**
 * A line of a guide of the indentation, as the layer of the guides draws it.
 */
type GuideSpan = {
  readonly key: string
  readonly style: {
    readonly left: string
    readonly top: string
    readonly height: string
  }
}

/**
 * How many lines the guides are read beyond the window.
 *
 * @remarks
 * The window is read at the frame of a scroll, and a line that comes in from under the edge gets its guide before it is
 * on the screen.
 */
const GUIDE_BUFFER_LINES = 2

/**
 * The panels whose scroll waits for the next frame.
 */
const waitingScrolls = new Set<PanelKey>()

/**
 * The frame the scroll of the panels is read in, while one is asked for.
 */
let scrollFrame: number | undefined

/**
 * Reads the measures of the field.
 *
 * @remarks
 * The marks and the guides are placed by the width of a character and the height of a line, and neither is a constant of
 * the language: the font of the editor and its size are the ones of the panel. The canvas measures the font the field
 * computes, so a change of the palette or of the stylesheet is read here.
 */
function measure(): void {
  const element = editableOf('main') ?? editableOf('instance')

  if (element === undefined) {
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
 * Reads how far a panel is scrolled.
 *
 * @param key The panel to read.
 */
function readScrollOf(key: PanelKey): void {
  const code = codeOf(key)

  if (code === undefined) {
    return
  }

  scrollState.value = { ...scrollState.value, [key]: { top: code.scrollTop, height: code.clientHeight } }
}

/**
 * Asks for the scroll of a panel to be read in the next frame.
 *
 * @param key The panel that scrolled.
 */
function onScrollOf(key: PanelKey): void {
  waitingScrolls.add(key)

  if (scrollFrame !== undefined) {
    return
  }

  scrollFrame = requestAnimationFrame(() => {
    scrollFrame = undefined

    const waiting = [...waitingScrolls]

    waitingScrolls.clear()

    for (const panel of waiting) {
      readScrollOf(panel)
    }
  })
}

/**
 * Reads the guides of the window of a panel.
 *
 * @param lines The lines of the marks of the panel.
 * @param measured The measures of the field.
 * @param scroll How far the panel is scrolled.
 *
 * @returns The spans of the guides, at the place of the characters of the indentation.
 */
function guideSpansOf(lines: readonly WhitespaceLine[], measured: TextMetrics, scroll: ScrollState): GuideSpan[] {
  if (lines.length === 0) {
    return []
  }

  const first = Math.max(Math.floor((scroll.top - measured.paddingTop) / measured.lineHeight) - GUIDE_BUFFER_LINES, 0)
  const last = Math.min(
    Math.ceil((scroll.top + scroll.height - measured.paddingTop) / measured.lineHeight) + GUIDE_BUFFER_LINES,
    lines.length - 1,
  )

  return guideRunsOf(lines, first, last).map((run) => {
    const columnOffset = run.column * measured.charWidth
    const lineOffset = run.firstLine * measured.lineHeight
    const lineCount = run.lastLine - run.firstLine + 1

    return {
      key: `${run.column}:${run.firstLine}:${run.lastLine}`,
      style: {
        left: `${Math.round(measured.paddingLeft + columnOffset)}px`,
        top: `${Math.round(measured.paddingTop + lineOffset)}px`,
        height: `${Math.round(lineCount * measured.lineHeight)}px`,
      },
    }
  })
}

/**
 * Writes the marks of a panel.
 *
 * @param key The panel to write.
 * @param text The text of the editor.
 */
function updateWhitespaceOf(key: PanelKey, text: string): void {
  const lines = whitespaceLinesOf(text)

  whitespace.value = { ...whitespace.value, [key]: lines }

  const marks = marksOf(key)

  if (marks !== undefined) {
    marks.textContent = marksTextOf(lines)
  }
}

/**
 * Reads the offset of a point of the field in the text of the field.
 *
 * @param editable The element of the field.
 * @param node The node the point is in.
 * @param offset The offset in that node.
 *
 * @returns The offset in the text, from the first character of the script.
 */
function textOffsetOf(editable: HTMLElement, node: Node, offset: number): number {
  const range = document.createRange()

  range.selectNodeContents(editable)
  range.setEnd(node, offset)

  return range.toString().length
}

/**
 * Reads the selection of a panel, in the offsets of the text of the field.
 *
 * @param editable The element of the field.
 *
 * @returns The offsets of the two ends, or `undefined` when the selection is not in the field.
 */
function selectionOffsetsOf(editable: HTMLElement): { readonly start: number; readonly end: number } | undefined {
  const selection = globalThis.getSelection()

  if (selection === null || selection.rangeCount === 0) {
    return undefined
  }

  const range = selection.getRangeAt(0)

  if (!editable.contains(range.startContainer) || !editable.contains(range.endContainer)) {
    return undefined
  }

  return {
    start: textOffsetOf(editable, range.startContainer, range.startOffset),
    end: textOffsetOf(editable, range.endContainer, range.endOffset),
  }
}

/**
 * Sets the selection of a panel to a range of the text of the field.
 *
 * @param editable The element of the field.
 * @param start The offset the selection starts at.
 * @param end The offset it ends at.
 */
function setSelectionOf(editable: HTMLElement, start: number, end: number): void {
  const { spans } = panelTextOf(editable)
  const from = textPointOf(spans, start)
  const to = textPointOf(spans, end)

  if (from === undefined || to === undefined) {
    return
  }

  const range = document.createRange()

  range.setStart(from.node, from.offset)
  range.setEnd(to.node, to.offset)

  const selection = globalThis.getSelection()

  if (selection === null) {
    return
  }

  selection.removeAllRanges()
  selection.addRange(range)
}

/**
 * Reads the whitespace the line of the caret starts with.
 *
 * @param editable The element of the field.
 *
 * @returns The characters the line starts with, or an empty string when the caret is not in the field.
 */
function leadingWhitespaceAtOf(editable: HTMLElement): string {
  const offsets = selectionOffsetsOf(editable)

  if (offsets === undefined) {
    return ''
  }

  const { text } = panelTextOf(editable)
  const lineStart = text.lastIndexOf('\n', offsets.start - 1) + 1

  return /^[\t ]*/u.exec(text.slice(lineStart))?.[0] ?? ''
}

/**
 * Indents or outdents the lines of the selection.
 *
 * @remarks
 * The edits go from the last line to the first, so the offsets of the lines above stay the ones of the text the change
 * was read from. The browser makes each of them a step of its own undo (a field has no transaction), and the selection
 * is put back over the lines, so the next press works on the same ones (2026-12-05, the owner).
 *
 * @param editable The element of the field.
 * @param change The change to apply.
 */
function applyIndentChangeOf(editable: HTMLElement, change: ReturnType<typeof indentChangeOf>): void {
  for (const edit of change.edits.toReversed()) {
    setSelectionOf(editable, edit.lineStart, edit.lineStart + edit.leadingLength)
    document.execCommand('insertText', false, edit.spaces)
  }

  setSelectionOf(editable, change.selection.start, change.selection.end)
}

/**
 * Keeps Tab in the field: it indents the selected lines, and moves the caret by an indentation level.
 *
 * @remarks
 * A Tab on a selection indents every line it touches to the next level (even a selection of one line), and a Shift+Tab
 * outdents them (the lines of the first level stay at the start of the line). A Tab on a caret is the indentation of
 * the caret, and a Shift+Tab of one line outdents that line (the way the editors do it, 2026-12-05, the owner).
 *
 * @param key The panel of the field.
 * @param event The key press.
 */
function onKeyDownOf(key: PanelKey, event: KeyboardEvent): void {
  if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) {
    return
  }

  event.preventDefault()

  const editable = editableOf(key)

  if (editable === undefined) {
    return
  }

  const offsets = selectionOffsetsOf(editable)

  if (offsets === undefined) {
    return
  }

  const { text } = panelTextOf(editable)
  let direction: 'in' | 'out' = 'in'

  if (event.shiftKey) {
    direction = 'out'
  }

  const change = indentChangeOf(text, offsets.start, offsets.end, direction)

  // a Tab on a caret puts the indentation at the caret; a selection, even of one line, indents the lines
  if (!event.shiftKey && offsets.start === offsets.end) {
    document.execCommand('insertText', false, ' '.repeat(INDENT_SIZE))

    return
  }

  if (change.edits.length === 0) {
    return
  }

  applyIndentChangeOf(editable, change)
}

/**
 * Reads the file of a script from the data directory.
 *
 * @param path The path of the script inside the data directory.
 *
 * @returns The text of the file, and whether the directory has it.
 */
async function readScriptOf(path: string): Promise<ScriptFile> {
  try {
    const bytes = await readDataFile(path)

    if (bytes === undefined) {
      return { text: '', found: false }
    }

    return { text: normalizeScriptTextOf(decoder.decode(bytes)), found: true }
  } catch {
    // a data directory that is not readable is a directory without the file: the panel starts empty, and the path says
    // where it looked
    return { text: '', found: false }
  }
}

/**
 * Builds the state of a panel from its file and its record.
 *
 * @remarks
 * A record that holds the text of the file says nothing (the author typed and undid the whole of it): it is dropped, so
 * the entity list does not mark a row the dialog shows the file for.
 *
 * @param file The file of the data directory.
 * @param recordKey The key of the record of the panel, when the level has a fingerprint.
 *
 * @returns The state of the panel.
 */
function panelOf(file: ScriptFile, recordKey: string | undefined): Panel {
  if (recordKey === undefined) {
    return { fileText: file.text, found: file.found, text: file.text }
  }

  const edit = scriptEditStore.readOf(recordKey)

  if (edit === undefined) {
    return { fileText: file.text, found: file.found, text: file.text }
  }

  if (edit.text === file.text) {
    writer.forgetOf(recordKey)

    return { fileText: file.text, found: file.found, text: file.text }
  }

  return { fileText: file.text, found: file.found, text: edit.text }
}

/**
 * Puts the text of a panel into its element and colors it.
 *
 * @param key The panel to write.
 * @param text The text of the editor.
 */
function showTextOf(key: PanelKey, text: string): void {
  const element = editableOf(key)

  if (element === undefined) {
    return
  }

  element.textContent = text
  setPanelHighlightsOf(key, element, text)
  updateWhitespaceOf(key, text)
}

/**
 * Colors a panel right away, from the text of the dialog.
 *
 * @param key The panel to color.
 */
function applyHighlightsOf(key: PanelKey): void {
  const element = editableOf(key)

  if (element === undefined) {
    return
  }

  setPanelHighlightsOf(key, element, panels.value[key].text)
}

/**
 * Asks for the colors of a panel in the next frame.
 *
 * @remarks
 * A keystroke changes the text on every key: the colors of the frame are built once, from the last text, and the caret
 * does not wait for them.
 *
 * @param key The panel to color.
 */
function scheduleHighlightsOf(key: PanelKey): void {
  waitingHighlights.add(key)

  if (highlightFrame !== undefined) {
    return
  }

  highlightFrame = requestAnimationFrame(() => {
    highlightFrame = undefined

    const waiting = [...waitingHighlights]

    waitingHighlights.clear()

    for (const panel of waiting) {
      applyHighlightsOf(panel)
    }
  })
}

/**
 * Reads the two scripts of the entity, with the records of the edits.
 */
async function load(): Promise<void> {
  // a row that changes while the dialog is open writes what the panel before it waited on
  writer.flush()
  state.value = 'loading'

  const [main, instance] = await Promise.all([readScriptOf(paths.value.main), readScriptOf(paths.value.instance)])
  const next = {
    main: panelOf(main, records.value?.main),
    instance: panelOf(instance, records.value?.instance),
  }

  panels.value = next
  state.value = 'ready'

  // the field is in the page after the render of the state: the texts go into it then, and the colors after them
  await nextTick()

  showTextOf('main', next.main.text)
  showTextOf('instance', next.instance.text)

  // the guides stand in the window the panel shows, not in the one of the row before it
  readScrollOf('main')
  readScrollOf('instance')
}

watch(
  () => {
    return [props.row.index, props.levelFingerprint] as const
  },
  () => {
    load().catch(() => {
      state.value = 'ready'
    })
  },
  { immediate: true },
)

/**
 * Says what a panel marks.
 *
 * @param panel The state of the panel.
 *
 * @returns The marks of the panel.
 */
function markOf(panel: Panel): ScriptMark {
  let edit: ScriptEdit | undefined

  if (panel.text !== panel.fileText) {
    edit = { text: panel.text }
  }

  let fileText: string | undefined

  if (panel.found) {
    fileText = panel.fileText
  }

  return scriptMarkOf(edit, fileText)
}

/**
 * The marks of the two panels.
 */
const marks = computed<{ readonly main: ScriptMark; readonly instance: ScriptMark }>(() => {
  return { main: markOf(panels.value.main), instance: markOf(panels.value.instance) }
})

/**
 * The numbers of the lines of the two panels.
 */
const lineCounts = computed<{ readonly main: number; readonly instance: number }>(() => {
  return { main: lineCountOf(panels.value.main.text), instance: lineCountOf(panels.value.instance.text) }
})

/**
 * The guides of the indentation of the two panels, for the lines their window shows.
 *
 * @remarks
 * A guide is a line of a pixel at a tab stop below the indentation of a line, and a block of lines shares one: the layer
 * of the guides gets one span for a block, for the lines of the window (the file of a script has thousands of lines, and
 * the ones above and below the window have no guide on the screen). The marks of the whitespace are not here: they are a
 * text under the field, whose every line is one character for every column of the script.
 */
const guides = computed<{ readonly main: readonly GuideSpan[]; readonly instance: readonly GuideSpan[] }>(() => {
  const measured = metrics.value

  if (measured === undefined) {
    return { main: [], instance: [] }
  }

  return {
    main: guideSpansOf(whitespace.value.main, measured, scrollState.value.main),
    instance: guideSpansOf(whitespace.value.instance, measured, scrollState.value.instance),
  }
})

/**
 * Tells whether a panel can be reverted to its file.
 *
 * @param key The panel to read.
 *
 * @returns True when the text of the editor differs from the file.
 */
function canRevertOf(key: PanelKey): boolean {
  return panels.value[key].text !== panels.value[key].fileText
}

/**
 * Writes the record of a panel, or forgets it when the text is the file's.
 *
 * @param key The panel to save.
 * @param text The text of the editor.
 */
function saveOf(key: PanelKey, text: string): void {
  const recordKey = records.value?.[key]

  if (recordKey === undefined) {
    return
  }

  const panel = panels.value[key]

  if (panel.found && text === panel.fileText) {
    writer.forgetOf(recordKey)

    return
  }

  writer.saveOf(recordKey, { text })
}

/**
 * Takes the text of a panel from its element.
 *
 * @param key The panel to read.
 * @param text The text the element holds.
 */
function updateTextOf(key: PanelKey, text: string): void {
  const panel = panels.value[key]

  if (text === panel.text) {
    return
  }

  panels.value = { ...panels.value, [key]: { ...panel, text } }
  updateWhitespaceOf(key, text)
  scheduleHighlightsOf(key)
  saveOf(key, text)
}

/**
 * Reads the text of a panel after an edit.
 *
 * @param key The panel the browser edited.
 */
function onInputOf(key: PanelKey): void {
  if (composingPanel === key) {
    return
  }

  const element = editableOf(key)

  if (element === undefined) {
    return
  }

  updateTextOf(key, element.textContent ?? '')
}

/**
 * Takes the caret into the field from a click in the empty part of the panel.
 *
 * @remarks
 * The layers of the marks and the guides are as tall as the script, so the field is too (not the window of the panel):
 * the part of the box under a short script, or beside its longest line, is not the field. A click there used to reach
 * the stretched field, and it focuses the text at the end, which is where a short script is written (2026-12-04).
 *
 * @param key The panel the click is in.
 * @param event The click of the box.
 */
function onCodeClickOf(key: PanelKey, event: MouseEvent): void {
  const code = codeOf(key)
  const editable = editableOf(key)

  if (code === undefined || editable === undefined) {
    return
  }

  const { target } = event

  // a click in the text or in the numbers of the lines is theirs, not the box's
  if (!(target instanceof Node) || editable.contains(target) || !code.contains(target)) {
    return
  }

  if (target instanceof Element && target.closest('.gutter') !== null) {
    return
  }

  editable.focus()

  const selection = globalThis.getSelection()

  if (selection === null) {
    return
  }

  const range = document.createRange()

  range.selectNodeContents(editable)
  range.collapse(false)
  selection.removeAllRanges()
  selection.addRange(range)
}

/**
 * Keeps the line breaks of the field as newlines, and takes the indentation of the line along.
 *
 * @remarks
 * The browser would put a block (a `div`) or a `br` into the field for a press of Enter, and the text of the script is
 * a text with newlines: the break is inserted as one, and the field stays a text the editor can read whole. The new
 * line starts with the whitespace of the line the break is on, the way the editors do it (2026-12-05, the owner).
 *
 * @param key The panel of the field.
 * @param event The input the browser is about to make.
 */
function onBeforeInputOf(key: PanelKey, event: InputEvent): void {
  if (event.inputType !== 'insertParagraph' && event.inputType !== 'insertLineBreak') {
    return
  }

  event.preventDefault()

  const editable = editableOf(key)
  let indent = ''

  if (editable !== undefined) {
    indent = leadingWhitespaceAtOf(editable)
  }

  document.execCommand('insertLineBreak')

  if (indent !== '') {
    document.execCommand('insertText', false, indent)
  }
}

/**
 * Inserts a pasted text as it is, without the markup of the clipboard.
 *
 * @remarks
 * The clipboard of a browser carries HTML beside the plain text (a copy of a page, a table), and a `contenteditable` would
 * put that markup into the script. The plain text goes in, a line at a time: the engines do not all take a newline in an
 * `insertText`.
 *
 * @param event The paste the browser is about to make.
 */
function onPasteOf(event: ClipboardEvent): void {
  event.preventDefault()

  const text = normalizeScriptTextOf(event.clipboardData?.getData('text/plain') ?? '')

  for (const [index, line] of text.split('\n').entries()) {
    if (index > 0) {
      document.execCommand('insertLineBreak')
    }

    if (line !== '') {
      document.execCommand('insertText', false, line)
    }
  }
}

/**
 * Keeps a drop of another page out of the field.
 *
 * @remarks
 * A drop carries the markup of the page it came from, and the script is plain text: the drop is not taken at all, so the
 * field stays the text the tokenizer can read. Moving a text inside the field is the drag of the browser's own editing.
 *
 * @param event The drop the browser is about to make.
 */
function onDropOf(event: DragEvent): void {
  event.preventDefault()
}

/**
 * Marks the panel a composition is going into.
 *
 * @param key The panel of the field.
 */
function onCompositionStartOf(key: PanelKey): void {
  composingPanel = key
}

/**
 * Reads the panel a composition ended in.
 *
 * @param key The panel of the field.
 */
function onCompositionEndOf(key: PanelKey): void {
  composingPanel = undefined
  onInputOf(key)
}

/**
 * Reverts a panel to the file of the data directory.
 *
 * @remarks
 * It is the way back of an edit the author does not want: the record goes, and the panel shows the file again. A file
 * the data directory does not have is an empty text, which is what the panel goes back to.
 *
 * @param key The panel to revert.
 */
function revertOf(key: PanelKey): void {
  const panel = panels.value[key]

  if (panel.text === panel.fileText) {
    return
  }

  const recordKey = records.value?.[key]

  if (recordKey !== undefined) {
    writer.forgetOf(recordKey)
  }

  panels.value = { ...panels.value, [key]: { ...panel, text: panel.fileText } }

  const element = editableOf(key)

  if (element !== undefined) {
    element.textContent = panel.fileText
    setPanelHighlightsOf(key, element, panel.fileText)
  }

  updateWhitespaceOf(key, panel.fileText)
}

/**
 * Writes what the dialog waits on (the page is going away).
 */
function flush(): void {
  writer.flush()
}

onMounted(() => {
  // a reload of the page is not a close of the dialog: the keystroke of the last second goes with it
  globalThis.addEventListener('beforeunload', flush)

  measure()
  readScrollOf('main')
  readScrollOf('instance')
})

onBeforeUnmount(() => {
  globalThis.removeEventListener('beforeunload', flush)

  if (highlightFrame !== undefined) {
    cancelAnimationFrame(highlightFrame)
    highlightFrame = undefined
  }

  if (scrollFrame !== undefined) {
    cancelAnimationFrame(scrollFrame)
    scrollFrame = undefined
  }

  writer.stop()
  clearAllPanelHighlightsOf()
})
</script>

<template>
  <Modal :title="`Scripts of ${row.entityName}`" wider @close="emit('close')">
    <div class="scripts" :data-state="state" :data-entity="row.index">
      <section class="panel" data-panel="main">
        <header>
          <div class="titles">
            <h3>Main script</h3>
            <p class="path" data-script-path="main">{{ paths.main }}</p>
          </div>
          <div class="marks">
            <span v-if="marks.main.edited" class="mark is-edited" data-mark="edited" v-tooltip="EDITED_TOOLTIP">
              Edited
            </span>
            <span v-if="!panels.main.found" class="mark is-missing" data-mark="missing">Not in the data directory</span>
            <RowActionButton
              class="revert"
              label="Revert to the data directory"
              :disabled="!canRevertOf('main')"
              muted
              @click="revertOf('main')"
            >
              <RotateCcw :size="14" />
            </RowActionButton>
          </div>
        </header>
        <div
          ref="mainCode"
          class="code"
          data-script="main"
          @scroll.passive="onScrollOf('main')"
          @click="onCodeClickOf('main', $event)"
        >
          <div class="gutter" aria-hidden="true" v-memo="[lineCounts.main]">
            <span v-for="number in lineCounts.main" :key="number" class="number">{{ number }}</span>
          </div>
          <div class="field">
            <pre ref="mainMarks" class="whitespace" data-marks="main" aria-hidden="true"></pre>
            <div class="guides" data-guides="main" aria-hidden="true">
              <span v-for="guide in guides.main" :key="guide.key" class="guide" :style="guide.style" />
            </div>
            <div
              ref="mainEditable"
              class="text"
              data-editable="main"
              :contenteditable="state === 'ready'"
              role="textbox"
              aria-multiline="true"
              aria-label="The main script"
              spellcheck="false"
              autocorrect="off"
              autocapitalize="off"
              @input="onInputOf('main')"
              @keydown="onKeyDownOf('main', $event)"
              @beforeinput="onBeforeInputOf('main', $event)"
              @paste="onPasteOf"
              @drop="onDropOf"
              @compositionstart="onCompositionStartOf('main')"
              @compositionend="onCompositionEndOf('main')"
            ></div>
          </div>
        </div>
      </section>
      <section class="panel" data-panel="instance">
        <header>
          <div class="titles">
            <h3>Instance script</h3>
            <p class="path" data-script-path="instance">{{ paths.instance }}</p>
          </div>
          <div class="marks">
            <span v-if="marks.instance.edited" class="mark is-edited" data-mark="edited" v-tooltip="EDITED_TOOLTIP">
              Edited
            </span>
            <span v-if="!panels.instance.found" class="mark is-missing" data-mark="missing">
              Not in the data directory
            </span>
            <RowActionButton
              class="revert"
              label="Revert to the data directory"
              :disabled="!canRevertOf('instance')"
              muted
              @click="revertOf('instance')"
            >
              <RotateCcw :size="14" />
            </RowActionButton>
          </div>
        </header>
        <div
          ref="instanceCode"
          class="code"
          data-script="instance"
          @scroll.passive="onScrollOf('instance')"
          @click="onCodeClickOf('instance', $event)"
        >
          <div class="gutter" aria-hidden="true" v-memo="[lineCounts.instance]">
            <span v-for="number in lineCounts.instance" :key="number" class="number">{{ number }}</span>
          </div>
          <div class="field">
            <pre ref="instanceMarks" class="whitespace" data-marks="instance" aria-hidden="true"></pre>
            <div class="guides" data-guides="instance" aria-hidden="true">
              <span v-for="guide in guides.instance" :key="guide.key" class="guide" :style="guide.style" />
            </div>
            <div
              ref="instanceEditable"
              class="text"
              data-editable="instance"
              :contenteditable="state === 'ready'"
              role="textbox"
              aria-multiline="true"
              aria-label="The instance script"
              spellcheck="false"
              autocorrect="off"
              autocapitalize="off"
              @input="onInputOf('instance')"
              @keydown="onKeyDownOf('instance', $event)"
              @beforeinput="onBeforeInputOf('instance', $event)"
              @paste="onPasteOf"
              @drop="onDropOf"
              @compositionstart="onCompositionStartOf('instance')"
              @compositionend="onCompositionEndOf('instance')"
            ></div>
          </div>
        </div>
      </section>
    </div>
  </Modal>
</template>

<style scoped lang="scss">
@use '../../../palette' as *;

.scripts {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  height: min(60vh, 560px);
  padding: 10px;
}

.panel {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;

  // the header takes no line under it: the border of the panels says where the text starts (2026-12-04, the owner)
  header {
    display: flex;
    flex: none;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
    padding: 0 2px 6px;
  }

  .titles {
    min-width: 0;
  }

  h3 {
    margin: 0;
    color: $text;
    font-size: 12px;
    font-weight: 600;
  }

  .path {
    margin: 3px 0 0;
    color: $text-muted;
    font-family: monospace;
    font-size: 10px;
    overflow-wrap: anywhere;
  }

  // the marks and the revert of the panel: the author sees what the dialog holds, and the way back to the file
  .marks {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
  }

  .mark {
    padding: 1px 6px;
    font-size: 10px;
    line-height: 1.5;
    white-space: nowrap;
    border: 1px solid;
    border-radius: 999px;
  }

  .is-edited {
    color: $accent;
    border-color: rgba($accent, 0.45);
  }

  .is-pending {
    color: $danger-muted;
    border-color: rgba($danger-muted, 0.45);
  }

  .is-missing {
    color: $text-muted;
    border-color: $border-dark;
  }

  // the script: the numbers of the lines in a gutter of their own, and the text beside it, in one scroll box so the two
  // stay in step: the gutter sticks to the left while the text scrolls sideways (TODO 374)
  .code {
    display: flex;
    flex: 1;
    // the items keep their own height: the field is as tall as the script (the layers of the marks and the guides are
    // placed in the coordinates of the whole text, not of the window the panel shows), and the gutter as tall as its
    // numbers (2026-12-04, the owner: the aids stopped at the line the window ended at)
    align-items: flex-start;
    min-height: 0;
    margin: 6px 0 0;
    overflow: auto;
    border: 1px solid $border-dark;
    border-radius: 3px;
    background: $surface-app;
    // the number of the line is the mark of the text under it, not text of its own
    user-select: none;

    // the panel the author is typing in says so, so the two fields of the dialog are told apart
    &:focus-within {
      border-color: $accent;
    }
  }

  .gutter {
    position: sticky;
    left: 0;
    z-index: 1;
    flex: none;
    padding: 6px 6px 6px 8px;
    color: $syntax-gutter;
    font-family: monospace;
    font-size: 11px;
    line-height: 1.35;
    text-align: right;
    background: $surface-app;
    border-right: 1px solid $border-dark;
    user-select: none;

    .number {
      display: block;
      min-width: 4ch;
    }
  }

  // the field: it grows to the width of its longest line, so the click in it lands where the caret goes, and a long line
  // scrolls the box of the panel (the text does not wrap: a script is read a line at a time)
  .field {
    position: relative;
    flex: 1 0 auto;
    min-width: 0;
  }

  // the whitespace of the script: a layer under the text, with the same font and padding, whose every line is one
  // character for every column of the line of the script (a dot for a space, an arrow for a tab, a blank for the words)
  .whitespace {
    position: absolute;
    inset: 0;
    margin: 0;
    padding: 6px 8px 6px 6px;
    overflow: hidden;
    color: $syntax-whitespace;
    font-family: monospace;
    font-size: 11px;
    line-height: 1.35;
    white-space: pre;
    pointer-events: none;
    user-select: none;
  }

  // the guides of the indentation: a pixel wide, at the tab stops below the indentation of a line, for the lines the
  // window of the panel shows (the layer is read again when the panel scrolls)
  .guides {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
    user-select: none;
  }

  .guide {
    position: absolute;
    width: 1px;
    background: $syntax-guide;
  }

  // the text stands over the marks and the guides: the layer draws what the text does not (the whitespace), the text
  // draws the words and their colors
  .text {
    position: relative;
    z-index: 1;
    margin: 0;
    padding: 6px 8px 6px 6px;
    color: $text;
    font-family: monospace;
    font-size: 11px;
    line-height: 1.35;
    white-space: pre;
    tab-size: 2;
    user-select: text;
    outline: none;
    caret-color: $text;
  }
}
</style>
