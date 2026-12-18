<script setup lang="ts">
import { onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch } from 'vue'
import {
  Annotation,
  Compartment,
  EditorState,
  RangeSet,
  StateEffect,
  StateField,
  type Extension,
  type Range,
} from '@codemirror/state'
import {
  Decoration,
  EditorView,
  GutterMarker,
  ViewPlugin,
  drawSelection,
  gutterLineClass,
  highlightActiveLine,
  highlightWhitespace,
  hoverTooltip,
  keymap,
  lineNumbers,
  placeholder as codePlaceholder,
  tooltips,
  type DecorationSet,
  type KeyBinding,
  type ViewUpdate,
} from '@codemirror/view'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { acceptCompletion, autocompletion, completionKeymap, type CompletionSource } from '@codemirror/autocomplete'
import {
  codeFolding,
  foldEffect,
  foldGutter,
  foldKeymap,
  foldService,
  foldedRanges,
  indentUnit,
  unfoldEffect,
} from '@codemirror/language'
import { diagnosticRangesOf, type CodeDiagnostic, type DiagnosticRange } from '../../modules/editorText/diagnostics.ts'
import {
  aslFoldBlocksOf,
  roomsFoldBlocksOf,
  type FoldBlock,
  type FoldMark,
} from '../../modules/editorText/foldBlocks.ts'
import { INDENT_SIZE, indentChangeOf, type IndentDirection } from '../../modules/editorText/indent.ts'
import { commentToggleOf, moveLinesOf, type LineBlockEdit } from '../../modules/editorText/lineEdits.ts'
import { lineIndicesOfRange } from '../../modules/editorText/lines.ts'

/**
 * The renderers the completion adds to its rows: the type of the `addToOptions` of the autocompletion, which the package
 * does not export on its own.
 */
type CompletionAddToOptions = NonNullable<NonNullable<Parameters<typeof autocompletion>[0]>['addToOptions']>

/**
 * One piece of the text, with the kind of its color.
 */
type CodeSegment = {
  readonly kind: string
  readonly text: string
}

const props = withDefaults(
  defineProps<{
    /**
     * The text of the source.
     */
    readonly text: string
    /**
     * The pieces of the text, with the kind of each, in the order of the text.
     */
    readonly segments: readonly CodeSegment[]
    /**
     * The name of the field, for the screen reader.
     */
    readonly fieldLabel: string
    /**
     * The language of the source: the braces of a `.rooms` source and of a script fold the same way, and the lexer of the
     * language reads them.
     */
    readonly language?: 'rooms' | 'asl'
    /**
     * The number of the lines the gutter numbers, when the host counts them.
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
     * The problems of the source: the words of them are underlined, and a tooltip says the message.
     */
    readonly diagnostics?: readonly CodeDiagnostic[]
    /**
     * The prefix of a line comment of the language of the host, when it has one.
     */
    readonly commentPrefix?: string
    /**
     * The folds the host wants the field to open with: the marks of the blocks the author left collapsed.
     *
     * @remarks
     * The field reads them once, when it is built: a host that keeps the folds of a source hands them back on the next
     * mount (a layout switch, a reload), and the field finds the block of every mark in the text it opens with.
     */
    readonly folds?: readonly FoldMark[]
    /**
     * The source of the completions of the field, when the host has one.
     *
     * @remarks
     * The source knows the language and the level (a `.rooms` source offers the words of the format, the names the
     * source defines and the textures of the level), so it comes from the host: the field only wires it into the list of
     * the code mirror, and takes the keyboard of the list with it (2026-12-10, the owner).
     */
    readonly completionSource?: CompletionSource
    /**
     * The renderers the completion adds to its rows, beside the icon, the name and the detail (the picture of a texture).
     */
    readonly completionAddToOptions?: CompletionAddToOptions
    /**
     * The extensions of the host: a widget that decorates the text of the field of its own (the thumbnails of the
     * textures of a `.rooms` source).
     */
    readonly extraExtensions?: readonly Extension[]
    /**
     * Whether the undo and the redo of the text are the history of the host, and not one of the field.
     *
     * @remarks
     * The source of the `.rooms` editor is a step of the history of the level, and the script panels keep the history
     * of the script: the undo and redo are the buttons of the host, and a history of the field of its own would run
     * beside them, out of step with what the buttons show (2026-12-12, the owner; the script panels followed it with
     * their own history on 2026-12-14). The field keeps no history then, and `Ctrl+Z` asks the host through the `undo`
     * and `redo` events.
     */
    readonly hostHistory?: boolean
  }>(),
  {
    language: 'rooms',
    lineCount: undefined,
    gutterWidth: undefined,
    gutterMinDigits: 0,
    whitespaceVisible: false,
    guidesVisible: false,
    disabled: false,
    readOnly: false,
    placeholder: undefined,
    diagnostics: undefined,
    commentPrefix: undefined,
    hostHistory: false,
  },
)

const emit = defineEmits<{
  'update:text': [text: string]
  /**
   * The lines the caret and the selection touch, from one.
   */
  'update:lines': [lines: readonly number[]]
  /**
   * The marks of the folds of the field, when the author closes or opens a block.
   */
  'update:folds': [folds: readonly FoldMark[]]
  /**
   * The folds of the field before and after a change of its text, when the change did not come from the host.
   */
  'update:edit-folds': [before: readonly FoldMark[], after: readonly FoldMark[]]
  /**
   * The author pressed the undo of the field, which is the undo of the host (a `.rooms` source or a script panel).
   */
  undo: []
  /**
   * The author pressed the redo of the field, which is the redo of the host (a `.rooms` source or a script panel).
   */
  redo: []
}>()

/**
 * The root of the field: the editor of the code mirror mounts into it.
 */
const root = useTemplateRef<HTMLElement>('root')

/**
 * The editor of the field, and the state it holds.
 *
 * @remarks
 * The view is a shallow reference: a reactive proxy would walk into the library, and the editor would read its own state
 * through it (the transactions of the editor are not a reactive value).
 */
const view = shallowRef<EditorView>()

/**
 * The place the external text of the host comes from, so the change it makes is not written back to the host.
 *
 * @remarks
 * The text of the host and the document of the editor are the same: the editor writes a change to the host, and the host
 * writes the text it builds from that change back. The annotation tells the two apart, or the two would write each
 * other forever.
 */
const external = Annotation.define<boolean>()

/**
 * The offsets of a problem of the source, in the text of the editor.
 *
 * @param text The text of the source.
 * @param diagnostics The problems to read.
 *
 * @returns The places of the problems, in the order of the source.
 */
function placesOfDiagnostics(text: string, diagnostics: readonly CodeDiagnostic[]): readonly DiagnosticRange[] {
  return diagnosticRangesOf(text, diagnostics)
}

/**
 * The decorations of the pieces of the text.
 *
 * @param segments The pieces of the text, in the order of the text.
 *
 * @returns The marks, one for every piece.
 */
function decorationsOfSegments(segments: readonly CodeSegment[]): DecorationSet {
  const ranges: Array<Range<Decoration>> = []
  let at = 0

  for (const segment of segments) {
    const from = at
    const to = at + segment.text.length

    if (to > from) {
      ranges.push(Decoration.mark({ class: `segment-${segment.kind}` }).range(from, to))
    }

    at = to
  }

  return Decoration.set(ranges, true)
}

/**
 * The pieces of the text the host gives, as a decoration of the editor.
 */
const setSegments = StateEffect.define<readonly CodeSegment[]>()

/**
 * The marks of the pieces of the text, kept from the effect the host sends.
 */
const segmentsField = StateField.define<DecorationSet>({
  create: () => {
    return decorationsOfSegments(props.segments)
  },
  update: (decorations, transaction) => {
    for (const effect of transaction.effects) {
      if (effect.is(setSegments)) {
        return decorationsOfSegments(effect.value)
      }
    }

    if (transaction.docChanged) {
      return decorations.map(transaction.changes)
    }

    return decorations
  },
})

/**
 * The problems of the source the host gives, as the places they cover.
 */
const setDiagnostics = StateEffect.define<readonly CodeDiagnostic[]>()

/**
 * The places of the problems, kept from the effect the host sends.
 */
const diagnosticsField = StateField.define<readonly DiagnosticRange[]>({
  create: () => {
    return placesOfDiagnostics(props.text, props.diagnostics ?? [])
  },
  update: (ranges, transaction) => {
    for (const effect of transaction.effects) {
      if (effect.is(setDiagnostics)) {
        return placesOfDiagnostics(transaction.state.doc.toString(), effect.value)
      }
    }

    // a place of a problem names the text it was read from: a text that changed drops them, and the host sends the
    // problems of the new text. Without it a range of the old text stood on the new one, and the next update of the
    // decorations threw at the place of it (2026-12-14, the owner: the reset of the source left the field in an error)
    if (transaction.docChanged) {
      return []
    }

    return ranges
  },
})

/**
 * The underline of the problems of the source.
 */
const diagnosticsDecorations = EditorView.decorations.compute([diagnosticsField], (state) => {
  const ranges = state.field(diagnosticsField)
  const marks = ranges.map((range) => {
    let className = 'segment-error'

    if (range.severity === 'warning') {
      className = 'segment-warning'
    }

    return Decoration.mark({ class: className }).range(range.start, range.end)
  })

  return Decoration.set(marks, true)
})

/**
 * The mark of the numbers of a line a problem covers: the lane of the gutter keeps a dot for it.
 *
 * @remarks
 * The class goes on the element of the number, and the CSS draws the dot in the lane the number keeps at its left. The
 * lane is there without a problem too, so the numbers do not move when one comes.
 */
const diagnosticLineMarker = new (class extends GutterMarker {
  /**
   * The class the element of the line gets.
   */
  readonly elementClass = 'diagnostic-line'
})()

/**
 * The mark of a line a warning covers: the same dot as an error, in the colour of a warning.
 */
const diagnosticWarningLineMarker = new (class extends GutterMarker {
  /**
   * The class the element of the line gets.
   */
  readonly elementClass = 'diagnostic-line diagnostic-line-warning'
})()

/**
 * The lines the problems of the source cover, as the classes of their gutter elements: a line with an error and a
 * warning gets the dot of the error.
 */
const diagnosticLines = gutterLineClass.compute([diagnosticsField], (state) => {
  const byLine = new Map<number, 'error' | 'warning'>()

  for (const range of state.field(diagnosticsField)) {
    const { from } = state.doc.lineAt(range.start)
    const known = byLine.get(from)

    if (known !== 'error') {
      byLine.set(from, range.severity)
    }
  }

  const ranges: Array<Range<GutterMarker>> = [...byLine].map(([from, severity]) => {
    if (severity === 'warning') {
      return diagnosticWarningLineMarker.range(from)
    }

    return diagnosticLineMarker.range(from)
  })

  return RangeSet.of(ranges, true)
})

/**
 * The mark of a line the selection touches: the number of the line is stronger than the rest.
 */
const selectionLineMarker = new (class extends GutterMarker {
  /**
   * The class the element of the line gets.
   */
  readonly elementClass = 'cm-activeLineGutter'
})()

/**
 * The lines the caret and the selection touch, as the classes of their gutter elements.
 *
 * @remarks
 * The highlighter of the code mirror marks the line of the head of the selection only; the field marks every line the
 * selection touches, the way it did before the code mirror (2026-12-09, the owner).
 */
const selectionLines = gutterLineClass.compute(['selection'], (state) => {
  const starts = new Set<number>()

  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number
    const last = state.doc.lineAt(range.to).number

    for (let number = first; number <= last; number++) {
      starts.add(state.doc.line(number).from)
    }
  }

  const ranges = [...starts].map((from) => {
    return selectionLineMarker.range(from)
  })

  return RangeSet.of(ranges, true)
})

/**
 * The tooltip of a problem: its message, over the word it is about.
 */
const diagnosticsTooltip = hoverTooltip((editor, pos) => {
  const range = editor.state.field(diagnosticsField).find((candidate) => {
    return pos >= candidate.start && pos < candidate.end
  })

  if (range === undefined) {
    return null
  }

  return {
    pos: range.start,
    end: range.end,
    above: true,
    create: (): { dom: HTMLElement } => {
      const dom = document.createElement('div')
      const message = document.createElement('p')

      dom.className = 'diagnostic-popup'
      message.className = 'diagnostic-popup-message'
      message.textContent = range.message
      dom.append(message)

      return { dom }
    },
  }
})

/**
 * The braces of the source, as the lexer of its language reads them.
 *
 * @param text The text of the source.
 *
 * @returns The blocks of the braces.
 */
function blocksOf(text: string): readonly FoldBlock[] {
  if (props.language === 'asl') {
    return aslFoldBlocksOf(text)
  }

  return roomsFoldBlocksOf(text)
}

/**
 * The blocks of the source, read again when the text changes.
 */
const foldBlocks = StateField.define<readonly FoldBlock[]>({
  create: (state) => {
    return blocksOf(state.doc.toString())
  },
  update: (value, transaction) => {
    if (transaction.docChanged) {
      return blocksOf(transaction.state.doc.toString())
    }

    return value
  },
})

/**
 * The fold of a block, at the line that opens it.
 *
 * @remarks
 * The block runs from the opening brace to the closing one: the fold hides the part between them, and the closing line
 * stays on the screen. A block on one line has nothing to hide, and the fold of it is left out.
 */
const foldBlocksService = foldService.of((state, lineStart, lineEnd) => {
  const block = state.field(foldBlocks, false)?.find((candidate) => {
    return candidate.openOffset >= lineStart && candidate.openOffset <= lineEnd
  })

  if (block === undefined) {
    return null
  }

  const from = block.openOffset + 1
  // the closing line stays on the screen, the way the editor of the VS Code folds a block: the fold hides the lines
  // between the two braces, and the line of the closing one keeps its number
  const to = state.doc.lineAt(block.closeOffset).from - 1

  if (from >= to) {
    return null
  }

  if (state.doc.lineAt(block.openOffset).number >= state.doc.lineAt(to).number) {
    return null
  }

  return { from, to }
})

/**
 * The marks of the folds the field has collapsed: the line of the opening brace of each, and the text of the line.
 *
 * @param state The state of the editor.
 *
 * @returns The marks, in the order of the source.
 */
function foldMarksOf(state: EditorState): readonly FoldMark[] {
  const marks: FoldMark[] = []

  foldedRanges(state).between(0, state.doc.length, (from) => {
    const line = state.doc.lineAt(from)

    marks.push({ line: line.number, text: line.text })
  })

  return marks
}

/**
 * The signature of the marks of the folds: the text of the opening line of each, in the order of the source.
 *
 * @remarks
 * The line numbers move with the text written above a block, so the signature leaves them out: typing above a collapsed
 * block is not a change of the folds, and the host is not told about it.
 *
 * @param marks The text of the opening line of each fold, in the order of the source.
 *
 * @returns The signature of the marks.
 */
function foldsSignatureOf(marks: readonly FoldMark[]): string {
  return marks
    .map((mark) => {
      return mark.text
    })
    .join('\u{0}')
}

/**
 * Finds the block a mark of a fold is about.
 *
 * @param state The state to read.
 * @param mark The mark to find.
 * @param used The opening offsets of the blocks the marks before it found.
 *
 * @returns The block, or nothing when the text has no such block any more.
 */
function blockOfFoldMark(state: EditorState, mark: FoldMark, used: ReadonlySet<number>): FoldBlock | undefined {
  const blocks = state
    .field(foldBlocks)
    .filter((block) => {
      return !used.has(block.openOffset) && state.doc.lineAt(block.openOffset).text === mark.text
    })
    .toSorted((one, other) => {
      const oneLine = state.doc.lineAt(one.openOffset).number
      const otherLine = state.doc.lineAt(other.openOffset).number

      return Math.abs(oneLine - mark.line) - Math.abs(otherLine - mark.line)
    })

  return blocks[0]
}

/**
 * Builds the effects that close the blocks of the given marks.
 *
 * @param editor The editor the blocks are read from.
 * @param marks The marks whose blocks are closed.
 *
 * @returns The fold effects of the marks the text still has.
 */
function foldEffectsOf(editor: EditorView, marks: readonly FoldMark[]): Array<ReturnType<typeof foldEffect.of>> {
  const used = new Set<number>()
  const effects: Array<ReturnType<typeof foldEffect.of>> = []

  for (const mark of marks) {
    const block = blockOfFoldMark(editor.state, mark, used)

    if (block === undefined) {
      continue
    }

    used.add(block.openOffset)

    const from = block.openOffset + 1
    const to = editor.state.doc.lineAt(block.closeOffset).from - 1

    if (from >= to) {
      continue
    }

    effects.push(foldEffect.of({ from, to }))
  }

  return effects
}

/**
 * Opens the field with the folds the host kept.
 *
 * @remarks
 * The field reads the marks once, on the mount, and finds the block of each by the text of its opening line: a text the
 * author changed since drops the fold, a text that is unchanged brings it back.
 */
function applyFoldsOfHost(): void {
  const editor = view.value
  const marks = props.folds

  if (editor === undefined || marks === undefined || marks.length === 0) {
    return
  }

  const effects = foldEffectsOf(editor, marks)

  if (effects.length > 0) {
    editor.dispatch({ effects })
  }
}

/**
 * The control of the fold of a line: the caret of the gutter, which the pointer of the gutter shows.
 *
 * @param open Whether the block of the line is open (the caret points down) or folded (it points right).
 *
 * @returns The element of the control.
 */
function foldControlOf(open: boolean): HTMLElement {
  const control = document.createElement('span')

  let className = 'fold-control fold-control-closed'
  let glyph = '›'
  let title = 'Click to expand the range.'

  if (open) {
    className = 'fold-control fold-control-open'
    glyph = '⌄'
    title = 'Click to collapse the range.'
  }

  control.className = className
  control.textContent = glyph
  control.title = title

  return control
}

/**
 * The guides of the indentation, drawn at the tabs of a line.
 *
 * @param editor The editor to read.
 *
 * @returns The decoration of every visible line that has an indentation.
 */
function guidesOf(editor: EditorView): DecorationSet {
  const ranges: Array<Range<Decoration>> = []

  for (const { from, to } of editor.visibleRanges) {
    for (let pos = from; pos <= to;) {
      const line = editor.state.doc.lineAt(pos)
      let columns = 0

      for (const character of line.text) {
        if (character === ' ') {
          columns = columns + 1

          continue
        }

        if (character === '\t') {
          columns = columns + INDENT_SIZE

          continue
        }

        break
      }

      // the guide of a tab stop below the indentation: one space of a two space level still starts a guide (the rule of the
      // field before the code mirror, 2026-12-04)
      const guides = Math.ceil(columns / INDENT_SIZE)

      if (guides > 0) {
        ranges.push(Decoration.line({ attributes: { style: `--guides: ${guides}` } }).range(line.from))
      }

      pos = line.to + 1
    }
  }

  return Decoration.set(ranges, true)
}

/**
 * The layer of the guides of the indentation, which follows the lines on the screen.
 */
const guidesLayer = ViewPlugin.fromClass(
  class {
    /**
     * The guides of the lines the view shows.
     */
    decorations: DecorationSet

    constructor(editor: EditorView) {
      this.decorations = guidesOf(editor)
    }

    update(update: ViewUpdate): void {
      if (update.docChanged || update.viewportChanged) {
        this.decorations = guidesOf(update.view)
      }
    }
  },
  {
    decorations: (plugin) => {
      return plugin.decorations
    },
  },
)

/**
 * The place the faint lines of the row of the caret start at: the end of the text of the line.
 *
 * @remarks
 * The field marks the row of the caret with a faint line at its top and its bottom, from the end of the text of the
 * row to the end of the field, the way the editors of the trade show where the caret stands. The code mirror draws the
 * class of the row, but its box starts at the left of the content; the plugin measures the end of the text and passes
 * it to the CSS (2026-12-09, the owner).
 */
const activeLineMeasure = ViewPlugin.fromClass(
  class {
    /**
     * The editor the plugin measures.
     */
    private readonly editor: EditorView
    /**
     * Whether the next frame is already asked for.
     */
    private scheduled = false
    /**
     * Whether the plugin is gone: the frame it asked for says nothing any more.
     */
    private gone = false
    /**
     * The measure of the row, bound for the listener of the scroll.
     */
    private readonly measure: () => void

    constructor(editor: EditorView) {
      this.editor = editor
      this.measure = (): void => {
        this.schedule()
      }

      editor.scrollDOM.addEventListener('scroll', this.measure)
      // the plugins are built before the view has its document, and a measure of a row is not allowed during an update:
      // the field measures itself on the frame after the change (2026-12-09)
      this.schedule()
    }

    update(update: ViewUpdate): void {
      if (update.selectionSet || update.docChanged || update.geometryChanged || update.viewportChanged) {
        this.schedule()
      }
    }

    destroy(): void {
      this.gone = true
      this.editor.scrollDOM.removeEventListener('scroll', this.measure)
    }

    /**
     * Asks for a measure on the next frame, once, however many changes come in one.
     */
    schedule(): void {
      if (this.scheduled) {
        return
      }

      this.scheduled = true
      requestAnimationFrame(() => {
        this.scheduled = false

        if (!this.gone) {
          this.mark(this.editor)
        }
      })
    }

    /**
     * Puts the place of the end of the text of the row of the caret on the element of the row.
     *
     * @param editor The editor to measure.
     */
    mark(editor: EditorView): void {
      const line = editor.state.doc.lineAt(editor.state.selection.main.head)
      const { node } = editor.domAtPos(line.from)
      let start = node.parentElement

      if (node.nodeType === Node.ELEMENT_NODE) {
        start = node as HTMLElement
      }

      const dom = start?.closest<HTMLElement>('.cm-line')

      if (dom === null || dom === undefined) {
        return
      }

      const end = editor.coordsAtPos(line.to)

      if (end === null) {
        return
      }

      const rect = dom.getBoundingClientRect()
      const offset = Math.max(0, Math.round(end.left - rect.left))

      dom.style.setProperty('--active-line-from', `${offset.toString()}px`)
    }
  },
)

/**
 * Moves the lines of the selection, as one step of the history.
 *
 * @param editor The editor to change.
 * @param edit The change of the lines.
 *
 * @returns True, which tells the keymap the key was taken.
 */
function applyLineEditOf(editor: EditorView, edit: LineBlockEdit): boolean {
  editor.dispatch({
    changes: { from: edit.edit.start, to: edit.edit.end, insert: edit.edit.text },
    selection: { anchor: edit.selection.start, head: edit.selection.end },
    scrollIntoView: true,
  })

  return true
}

/**
 * Moves the line of the caret over the line beside it.
 *
 * @param editor The editor to change.
 * @param direction Which line the block of the selection goes to.
 *
 * @returns True when the selection had lines to move.
 */
function moveLinesOfSelection(editor: EditorView, direction: 'up' | 'down'): boolean {
  const { from, to } = editor.state.selection.main
  const edit = moveLinesOf(editor.state.doc.toString(), from, to, direction)

  if (edit === undefined) {
    return false
  }

  return applyLineEditOf(editor, edit)
}

/**
 * Toggles the comment of the lines of the selection.
 *
 * @param editor The editor to change.
 *
 * @returns True when the language has a comment and the lines changed.
 */
function toggleCommentOfSelection(editor: EditorView): boolean {
  if (props.commentPrefix === undefined) {
    return false
  }

  const { from, to } = editor.state.selection.main
  const edit = commentToggleOf(editor.state.doc.toString(), from, to, props.commentPrefix)

  if (edit === undefined) {
    return false
  }

  return applyLineEditOf(editor, edit)
}

/**
 * Indents or outdents the lines of the selection, as one step of the history.
 *
 * @param editor The editor to change.
 * @param direction Which way the lines move.
 *
 * @returns True when the selection had lines to indent.
 */
function indentSelectionOf(editor: EditorView, direction: IndentDirection): boolean {
  const { from, to } = editor.state.selection.main
  const change = indentChangeOf(editor.state.doc.toString(), from, to, direction)

  if (change.edits.length === 0) {
    return false
  }

  editor.dispatch({
    changes: change.edits.map((edit) => {
      return { from: edit.lineStart, to: edit.lineStart + edit.leadingLength, insert: edit.spaces }
    }),
    selection: { anchor: change.selection.start, head: change.selection.end },
    scrollIntoView: true,
  })

  return true
}

/**
 * The Tab of the completion list: it takes the choice under the cursor.
 *
 * @remarks
 * The list of the choices is accepted with Enter, the way the code mirror has it, and the author of a source types with
 * Tab as well: the Tab of the list takes the choice, and a Tab without a list falls through to the indentation of the
 * field below it (2026-12-14, the owner: the Tab indented the whole line at the end of a completion).
 */
const completionTabKeymap = keymap.of([{ key: 'Tab', run: acceptCompletion }])

/**
 * The keys of the editing of a source: the lines of a selection, its comment, its indentation, and the undo.
 */
const codeKeymap = keymap.of([
  {
    key: 'Alt-ArrowUp',
    run: (editor: EditorView): boolean => {
      return moveLinesOfSelection(editor, 'up')
    },
  },
  {
    key: 'Alt-ArrowDown',
    run: (editor: EditorView): boolean => {
      return moveLinesOfSelection(editor, 'down')
    },
  },
  { key: 'Mod-/', run: toggleCommentOfSelection },
  {
    key: 'Tab',
    run: (editor: EditorView): boolean => {
      return indentSelectionOf(editor, 'in')
    },
  },
  {
    key: 'Shift-Tab',
    run: (editor: EditorView): boolean => {
      return indentSelectionOf(editor, 'out')
    },
  },
])

/**
 * The lines of the caret and of the selection, from one.
 *
 * @param state The state of the editor.
 *
 * @returns The lines, from the smallest, without a repeat.
 */
function linesOfSelection(state: EditorState): readonly number[] {
  const text = state.doc.toString()
  const lines = new Set<number>()

  for (const range of state.selection.ranges) {
    for (const index of lineIndicesOfRange(text, range.from, range.to)) {
      lines.add(index + 1)
    }
  }

  return [...lines].toSorted((one, other) => {
    return one - other
  })
}

/**
 * The signature of the folds the host has seen, so a keystroke above a block does not send them again.
 */
let lastFoldSignature: string | undefined

/**
 * Whether the field is opening the folds of the host: the marks it would send back are the ones it got.
 */
let applyingFolds = false

/**
 * Says the text, the lines and the folds of the editor to its host, when the author changes them.
 */
const updateListener = EditorView.updateListener.of((update) => {
  const fromTheHost = update.transactions.some((transaction) => {
    return transaction.annotation(external) === true
  })

  const folds = foldMarksOf(update.state)

  if (!fromTheHost && update.docChanged) {
    emit('update:text', update.state.doc.toString())
    emit('update:edit-folds', foldMarksOf(update.startState), folds)
  }

  if (update.docChanged || update.selectionSet) {
    emit('update:lines', linesOfSelection(update.state))
  }

  const signature = foldsSignatureOf(folds)

  if (!applyingFolds && signature !== lastFoldSignature) {
    lastFoldSignature = signature
    emit('update:folds', folds)
  }
})

/**
 * The settings of the field a host may change while the editor runs.
 */
const settings = new Compartment()

/**
 * Reads the extension of a switch that is on.
 *
 * @param on Whether the switch is on.
 * @param extension The extension the switch turns on.
 *
 * @returns The extension, or nothing when the switch is off.
 */
function extensionsOfSwitch(on: boolean, extension: Extension): Extension[] {
  if (!on) {
    return []
  }

  return [extension]
}

/**
 * Reads the extension of the completions of the field.
 *
 * @param source The source the host gives, or nothing when it has no completions.
 * @param addToOptions The renderers the rows of the list take, or nothing when the host has none.
 *
 * @returns The extension of the list, or nothing when the host has no source.
 */
function extensionsOfCompletion(
  source: CompletionSource | undefined,
  addToOptions: CompletionAddToOptions | undefined,
): Extension[] {
  if (source === undefined) {
    return []
  }

  if (addToOptions === undefined) {
    return [autocompletion({ override: [source] })]
  }

  return [autocompletion({ override: [source], addToOptions })]
}

/**
 * The extensions of the settings, from the props of the moment.
 *
 * @returns The extensions of the field.
 */
function settingsOf(): Extension[] {
  const base: Extension[] = [
    EditorView.editable.of(!props.disabled),
    EditorState.readOnly.of(props.readOnly || props.disabled),
    codePlaceholder(props.placeholder ?? ''),
    EditorView.contentAttributes.of({ 'aria-label': props.fieldLabel }),
  ]
  const whitespace = extensionsOfSwitch(props.whitespaceVisible, highlightWhitespace())
  const guides = extensionsOfSwitch(props.guidesVisible, guidesLayer)

  return [...base, ...whitespace, ...guides]
}

/**
 * The keys of the undo and the redo of the host, when the field keeps no history of its own.
 *
 * @remarks
 * The keys are the ones of the history of the code mirror (`Mod-z`, `Mod-y`, `Mod-Shift-z`), and they say the same two
 * words the buttons of the host do: the field reads them first, so the keys of the base keymap never see them.
 */
const hostHistoryKeymap = [
  {
    key: 'Mod-z',
    run: (): boolean => {
      emit('undo')

      return true
    },
  },
  {
    key: 'Mod-y',
    run: (): boolean => {
      emit('redo')

      return true
    },
  },
  {
    key: 'Mod-Shift-z',
    run: (): boolean => {
      emit('redo')

      return true
    },
  },
]

/**
 * The keys of the field: the base keymap, and the history of the code mirror when the host owns the undo of the text.
 *
 * @returns The keys of the field, in the order of their precedence.
 */
function baseKeymapOf(): KeyBinding[] {
  if (props.hostHistory) {
    // the undo and the redo of the text are the ones of the host: the keys of the code mirror would run beside them
    return [...completionKeymap, ...defaultKeymap, ...foldKeymap]
  }

  return [...completionKeymap, ...defaultKeymap, ...historyKeymap, ...foldKeymap]
}

/**
 * The extensions of the editor: the numbers of the lines, their folds, the colors, the guides and the keys.
 */
const extensions = [
  lineNumbers(),
  foldGutter({ markerDOM: foldControlOf }),
  codeFolding({ placeholderText: '...' }),
  foldBlocksService,
  foldBlocks,
  ...extensionsOfSwitch(!props.hostHistory, history()),
  drawSelection(),
  highlightActiveLine(),
  activeLineMeasure,
  indentUnit.of('  '),
  EditorState.tabSize.of(INDENT_SIZE),
  segmentsField,
  EditorView.decorations.from(segmentsField),
  diagnosticsField,
  diagnosticsDecorations,
  diagnosticLines,
  selectionLines,
  diagnosticsTooltip,
  // the message of a problem stands over the widgets of the dock too: a widget of the same dock that paints above the
  // field would cover a box placed inside it (2026-12-09, the owner)
  tooltips({ parent: document.body }),
  ...extensionsOfCompletion(props.completionSource, props.completionAddToOptions),
  // the list of the choices comes before the keys of the field: the Tab of an open list takes the choice, and the Tab
  // of a closed one is the indent of the line
  completionTabKeymap,
  codeKeymap,
  ...(props.extraExtensions ?? []),
  ...extensionsOfSwitch(props.hostHistory, keymap.of(hostHistoryKeymap)),
  keymap.of(baseKeymapOf()),
  settings.of(settingsOf()),
  updateListener,
]

/**
 * Reads the text of the host into the editor, when the host changes it.
 *
 * @param text The new text of the host.
 */
function readTextOfHost(text: string): void {
  const editor = view.value

  if (editor === undefined || editor.state.doc.toString() === text) {
    return
  }

  editor.dispatch({
    changes: { from: 0, to: editor.state.doc.length, insert: text },
    annotations: external.of(true),
  })
}

watch(
  () => {
    return props.text
  },
  (text) => {
    readTextOfHost(text)
  },
)

watch(
  () => {
    return props.segments
  },
  (segments) => {
    view.value?.dispatch({ effects: setSegments.of(segments) })
  },
)

watch(
  () => {
    return props.diagnostics
  },
  (diagnostics) => {
    view.value?.dispatch({ effects: setDiagnostics.of(diagnostics ?? []) })
  },
)

watch(
  [
    (): boolean => {
      return props.disabled
    },
    (): boolean => {
      return props.readOnly
    },
    (): string | undefined => {
      return props.placeholder
    },
    (): string => {
      return props.fieldLabel
    },
    (): boolean => {
      return props.whitespaceVisible
    },
    (): boolean => {
      return props.guidesVisible
    },
  ],
  (): void => {
    view.value?.dispatch({ effects: settings.reconfigure(settingsOf()) })
  },
)

onMounted(() => {
  if (root.value === null) {
    return
  }

  const editor = new EditorView({
    state: EditorState.create({ doc: props.text, extensions }),
    parent: root.value,
  })

  view.value = editor
  // the place the e2e reads the text and the caret of the field through, the way a test of a field reads its value: the
  // document of the editor is a code mirror state, and a test has no handle on it (TODO 443)
  ;(editor.contentDOM as HTMLElement & { __arxEditorView?: EditorView }).__arxEditorView = editor

  // the folds of the host come after the state is on the screen, so the blocks are read from the text the field opened
  applyingFolds = true
  applyFoldsOfHost()
  applyingFolds = false
  lastFoldSignature = foldsSignatureOf(foldMarksOf(editor.state))

  emit('update:lines', linesOfSelection(editor.state))
})

onBeforeUnmount(() => {
  view.value?.destroy()
  view.value = undefined
})

/**
 * Reads the place of the caret in the field.
 *
 * @returns The offset of the caret from the start of the text.
 */
function caretOffset(): number {
  return view.value?.state.selection.main.head ?? 0
}

/**
 * Puts the caret on a place of the source, and scrolls the field so the line stands in the middle of it.
 *
 * @param line The line to reveal, from one.
 * @param column The column of the line to put the caret on, from one; the end of the line when it is past it.
 * @param focus True to take the keyboard (the jump of a problem); false to only move the caret and the scroll, and let
 * the field go (the face of the level, which must not keep the keys out of the 3D view).
 */
function revealPosition(line: number, column = 1, focus = true): void {
  const editor = view.value

  if (editor === undefined) {
    return
  }

  const { doc } = editor.state
  const number = Math.min(Math.max(line, 1), doc.lines)
  const lineOfSource = doc.line(number)
  const offset = lineOfSource.from + Math.min(Math.max(column - 1, 0), lineOfSource.length)

  editor.dispatch({
    selection: { anchor: offset },
    effects: EditorView.scrollIntoView(offset, { y: 'center' }),
  })

  if (focus) {
    editor.focus()
  } else {
    editor.contentDOM.blur()
  }
}

/**
 * Puts the caret on the start of a line of the source, without taking the keyboard.
 *
 * @param line The line to reveal, from one.
 */
function revealLine(line: number): void {
  revealPosition(line, 1, false)
}

/**
 * Writes a text over a range of the source, for a change the user made outside the keyboard of the field.
 *
 * @remarks
 * The texture picker writes the name of a texture this way: the change of the source is one transaction of the code
 * mirror, so the history of the field keeps it, and the listener of the text rebuilds the level the way it does for a
 * keystroke (2026-12-12, the owner).
 *
 * @param from The offset of the first character to replace.
 * @param to The offset after the last character to replace.
 * @param text The text to write.
 * @param focus Whether the field takes the keyboard after the write (the texture picker keeps it).
 */
function replaceRange(from: number, to: number, text: string, focus = true): void {
  const editor = view.value

  if (editor === undefined) {
    return
  }

  editor.dispatch({
    changes: { from, to, insert: text },
    selection: { anchor: from + text.length },
  })

  if (focus) {
    editor.focus()
  }
}

/**
 * Closes the blocks of the given marks, and opens the others.
 *
 * @remarks
 * The undo and the redo of a source step put back the folds the step kept. A mark whose block the text does not hold
 * any more is left out, the way the mount leaves it out.
 *
 * @param marks The folds to put back on the source.
 */
function setFolds(marks: readonly FoldMark[]): void {
  const editor = view.value

  if (editor === undefined) {
    return
  }

  const unfold: Array<ReturnType<typeof unfoldEffect.of>> = []

  foldedRanges(editor.state).between(0, editor.state.doc.length, (from, to) => {
    unfold.push(unfoldEffect.of({ from, to }))
  })

  if (unfold.length > 0) {
    editor.dispatch({ effects: unfold })
  }

  const effects = foldEffectsOf(editor, marks)

  if (effects.length > 0) {
    editor.dispatch({ effects })
  }
}

defineExpose({ caretOffset, replaceRange, revealLine, revealPosition, setFolds })
</script>

<template>
  <div
    ref="root"
    class="CodeMirrorEditor"
    :style="{
      '--code-gutter-min-digits': gutterMinDigits,
      '--code-gutter-width': gutterWidth ?? '0px',
    }"
  />
</template>

<style scoped lang="scss">
@use '../../palette' as *;

// the field fills the widget it is in: the editor of the code mirror is the box, and its scroller is what moves
.CodeMirrorEditor {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  margin: var(--code-field-margin, 0);
  background: $surface-app;

  :deep(.cm-editor) {
    width: 100%;
    height: 100%;
    color: $text;
    background: $surface-app;
    font-family: monospace;
    font-size: var(--code-font-size, 12px);
    line-height: var(--code-line-height, 1.5);
    outline: none;
  }

  :deep(.cm-scroller) {
    font-family: inherit;
    line-height: inherit;
  }

  :deep(.cm-content) {
    padding: var(--code-padding, 0);
    caret-color: $text;
  }

  // the base theme of the code mirror keeps 6px on the left and 2px on the right of every line, so its caret is not cut
  // at the edge; the field keeps the inset in the padding of the content, and the two added up to a gap between the
  // gutter and the text (2026-12-10, the owner: the text started too far from the gutter)
  :deep(.cm-editor .cm-line) {
    padding: 0;
  }

  // the numbers of the lines: the column of the gutter, in the look of the field
  :deep(.cm-gutters) {
    color: var(--code-gutter-color, #{$syntax-gutter});
    background: var(--code-gutter-background, #{$surface-app});
    border-right: var(--code-gutter-border, 1px solid #{$border-dark});
  }

  // the numbers keep the side padding of the field, and no top or bottom one: the code mirror lays the column out with
  // the rows themselves, and a spacer of its own has a height of zero, which a vertical padding would grow into a row
  // (2026-12-09, the owner: the numbers were a line under the text). The left side keeps the lane of the diagnostics:
  // the dot of a problem stands in it, at the left of the number, the way the field drew it (14 px lane, 2 px in)
  :deep(.cm-lineNumbers .cm-gutterElement) {
    position: relative;
    padding: 0 6px 0 22px;
  }

  // the width of the numbers: the host may keep room for more digits than the draft has (`gutterMinDigits`), and the
  // `.rooms` editor measures the gutter itself (`gutterWidth`); the code mirror widens the column when the numbers need
  // more room than the two ask for
  :deep(.cm-lineNumbers) {
    min-width: max(var(--code-gutter-width, 0px), calc(var(--code-gutter-min-digits, 0) * 1ch + 28px));
  }

  // the dot of a problem, in the lane the numbers keep at their left: the middle of the row of the number
  :deep(.cm-lineNumbers .cm-gutterElement.diagnostic-line::before) {
    position: absolute;
    top: 50%;
    left: 10px;
    width: 4px;
    height: 4px;
    background: $diagnostic-error;
    border-radius: 50%;
    content: '';
    transform: translateY(-50%);
  }

  :deep(.cm-lineNumbers .cm-gutterElement.diagnostic-line-warning::before) {
    background: $diagnostic-warning;
  }

  // the control of a fold: a caret in the strip the gutter keeps for it, which the pointer shows
  :deep(.cm-foldGutter) {
    width: 1.4em;
  }

  :deep(.fold-control) {
    cursor: pointer;
    color: $text-muted;
    font-size: 13px;
  }

  :deep(.fold-control-open) {
    opacity: 0;
  }

  :deep(.cm-foldGutter:hover .fold-control-open) {
    opacity: 1;
  }

  :deep(.fold-control-closed) {
    opacity: 1;
  }

  // the place of the folded text: a graphic of its own at the end of the line that opens it
  :deep(.cm-foldPlaceholder) {
    margin-left: 3px;
    padding: 0 3px;
    color: $syntax-gutter;
    background: $surface-widget;
    border: 1px solid $border-dark;
    border-radius: 3px;
    font-size: 10px;
    line-height: 1.4;
  }

  // the hint of an empty field: a sample of the language, and not a text of the field
  //
  // The sample is more than one row. In the flow of the line it made the row of the caret as tall as the sample, and the
  // two markers of the row stood at the top and the bottom of the sample (2026-12-13, the owner). It draws over the
  // field from the first row instead, and the row keeps the height of one line.
  :deep(.cm-line) {
    position: relative;
  }

  :deep(.cm-placeholder) {
    position: absolute;
    top: 0;
    left: 0;
  }

  // the guide of a line: a line at every tab stop below its indentation, from its start to the end of the indentation.
  // The image is not repeated: the stops past the indentation would draw a line under the text too (2026-12-09)
  :deep(.cm-line[style*='--guides']) {
    background-image: repeating-linear-gradient(to right, $syntax-guide 0 1px, transparent 1px 2ch);
    background-repeat: no-repeat;
    background-size: calc(var(--guides) * 2ch) 100%;
  }

  // the row of the caret: a faint line at its top and its bottom, from the end of the text of the row (the measure of
  // the plugin), the way the field drew it (2026-12-06, the owner)
  //
  // The two lines are pseudo elements and not the background of the row: the guides of the indentation are a
  // `background-image` of the line too, and the two sets of layers were drawn in each other's place (the vertical
  // guide of an indented row appeared at its end, 2026-12-13, the owner). The background of the line stays the one of
  // the guides, and the markers of the row sit on the pseudo elements, which take no place in the layout.
  :deep(.cm-activeLine) {
    position: relative;
    background-color: transparent;

    &::before,
    &::after {
      position: absolute;
      right: 0;
      left: var(--active-line-from, 0px);
      height: 1px;
      background: rgba($text, 0.2);
      content: '';
      pointer-events: none;
    }

    &::before {
      top: 0;
    }

    &::after {
      bottom: 0;
    }
  }

  :deep(.cm-activeLineGutter) {
    color: $text;
    background: transparent;
  }

  // the colors of the tokens of the two languages: one class per kind of the highlighter of a host
  :deep(.segment-comment) {
    color: $syntax-comment;
  }

  :deep(.segment-string) {
    color: $syntax-string;
  }

  :deep(.segment-number) {
    color: $syntax-number;
  }

  :deep(.segment-keyword) {
    color: $syntax-command;
  }

  :deep(.segment-source) {
    color: $syntax-command;
  }

  :deep(.segment-modifier) {
    color: $syntax-rooms-alignment;
  }

  :deep(.segment-alignment) {
    color: $syntax-rooms-alignment;
  }

  :deep(.segment-variable) {
    color: $syntax-rooms-variable;
  }

  :deep(.segment-cursor-name) {
    color: $syntax-rooms-cursor-name;
  }

  :deep(.segment-texture) {
    color: $syntax-rooms-texture;
  }

  :deep(.segment-brace) {
    color: $syntax-punctuation;
  }

  :deep(.segment-asl-comment) {
    color: $syntax-comment;
    font-style: italic;
  }

  :deep(.segment-asl-command) {
    color: $syntax-command;
  }

  :deep(.segment-asl-event) {
    color: $syntax-event;
  }

  :deep(.segment-asl-flow) {
    color: $syntax-flow;
  }

  :deep(.segment-asl-variable) {
    color: $syntax-variable;
  }

  :deep(.segment-asl-string) {
    color: $syntax-string;
  }

  :deep(.segment-asl-number) {
    color: $syntax-number;
  }

  :deep(.segment-asl-label) {
    color: $syntax-label;
  }

  :deep(.segment-asl-flag) {
    color: $syntax-flag;
  }

  :deep(.segment-asl-operator) {
    color: $syntax-operator;
  }

  :deep(.segment-asl-punctuation) {
    color: $syntax-punctuation;
  }

  :deep(.segment-asl-interpolation) {
    color: $syntax-interpolation;
  }

  // the word a problem marks: the color of its token stays, and a wavy line goes under it, red for an error and orange
  // for a warning (2026-12-10, the owner)
  :deep(.segment-error),
  :deep(.segment-warning) {
    text-decoration-line: underline;
    text-decoration-style: wavy;
    text-decoration-skip-ink: none;
    text-underline-offset: 2px;
    pointer-events: auto;
  }

  :deep(.segment-error) {
    text-decoration-color: $diagnostic-error;
  }

  :deep(.segment-warning) {
    text-decoration-color: $diagnostic-warning;
  }

  // the dot of a space: one dot per cell of the monospace font, in the color of the marks of the host (`1ch` is the
  // width of a character, so a run of spaces gets a dot under every one of them). The dot is 2px at the 12px font (the
  // ink of the `·` glyph of the field before the code mirror: 2x2, and the VS Code shows the same), and it scales with
  // the font. The box of the gradient is one cell, not a square: a circle in a tall box grew with the box (2026-12-10,
  // the owner: 2.8px was too big, 1px too thin)
  :deep(.cm-highlightSpace) {
    background: radial-gradient(
        circle at 50% 55%,
        var(--code-marks-color, #{$syntax-guide}) 0.083em,
        transparent 0.083em
      )
      repeat-x;
    background-size: 1ch 100%;
    background-position: 0 0;
  }

  // the arrow of a tab: the glyph of the code mirror, in the color of the marks of the field (the default one is a gray
  // of its own, and the arrow stood apart from the dots)
  :deep(.cm-highlightTab) {
    background: var(--code-marks-color, #{$syntax-guide});
    mask-image: url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='200' height='20'><path stroke='black' stroke-width='1' fill='none' d='M1 10H196L190 5M190 15L196 10M197 4L197 16'/></svg>");
    mask-size: auto 100%;
    mask-position: right 90%;
    mask-repeat: no-repeat;
  }

  // the selection and the caret: the accent is the color of the author's hand, the way the field of the trade draws it.
  // The `cm-editor` prefix is there for the rules of the theme of the code mirror, which carry a class of their own
  :deep(.cm-editor .cm-selectionBackground) {
    background: rgba($accent, 0.25);
  }

  :deep(.cm-editor.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground) {
    background: rgba($accent, 0.32);
  }

  :deep(.cm-editor .cm-cursor) {
    border-left-color: $text;
    border-left-width: 2px;
  }
}
</style>
