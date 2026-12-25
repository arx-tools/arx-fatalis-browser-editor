<script setup lang="ts">
import { onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch } from 'vue'
import { Annotation, Compartment, EditorState, RangeSet, type Extension } from '@codemirror/state'
import {
  EditorView,
  GutterMarker,
  drawSelection,
  gutterLineClass,
  highlightActiveLine,
  highlightWhitespace,
  keymap,
  lineNumbers,
  placeholder as codePlaceholder,
  tooltips,
  type KeyBinding,
} from '@codemirror/view'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { completionKeymap, type CompletionSource } from '@codemirror/autocomplete'
import { codeFolding, foldGutter, foldKeymap, indentUnit } from '@codemirror/language'
import type { CodeDiagnostic } from '../../modules/editorText/diagnostics.ts'
import type { FoldMark } from '../../modules/editorText/foldBlocks.ts'
import { INDENT_SIZE, indentChangeOf, type IndentDirection } from '../../modules/editorText/indent.ts'
import { commentToggleOf, moveLinesOf, type LineBlockEdit } from '../../modules/editorText/lineEdits.ts'
import { lineIndicesOfRange } from '../../modules/editorText/lines.ts'
import { createDiagnosticsLayer } from './codeMirrorDiagnostics.ts'
import { completionExtensionOf, completionTabKeymap, type CompletionAddToOptions } from './codeMirrorCompletion.ts'
import { createFoldLayer } from './codeMirrorFolds.ts'
import { createSegmentsLayer, type CodeSegment } from './codeMirrorSegments.ts'
import { guidesLayer } from './codeMirrorGuides.ts'
import { activeLineMeasure } from './codeMirrorActiveLine.ts'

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
 * The diagnostics of the field: the places, the underline, the gutter marks and the tooltip of the problems.
 */
const diagnosticsLayer = createDiagnosticsLayer(() => {
  return { text: props.text, diagnostics: props.diagnostics ?? [] }
})

/**
 * The folds of the field: the blocks of the language, the service, the marks and the effects of them.
 */
const foldLayer = createFoldLayer(() => {
  return props.language
})

/**
 * The pieces of the text the host gives, as the decorations of the field.
 */
const segmentsLayer = createSegmentsLayer(() => {
  return props.segments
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
 * Indents the editor: with a selection, the lines of it; with only a caret, the caret itself.
 *
 * @remarks
 * A Tab with only a caret writes one indentation level at the caret, so an empty line gets its indentation where the
 * caret stands. With a selection the lines of it are indented or outdented, the way the editors do; a Shift+Tab with
 * only a caret outdents the line of the caret.
 *
 * @param editor The editor to change.
 * @param direction Which way the lines move.
 *
 * @returns True when the editor changed.
 */
function indentOf(editor: EditorView, direction: IndentDirection): boolean {
  const { from, to } = editor.state.selection.main

  if (direction === 'in' && from === to) {
    const spaces = ' '.repeat(INDENT_SIZE)

    editor.dispatch({
      changes: { from, insert: spaces },
      selection: { anchor: from + spaces.length },
      scrollIntoView: true,
    })

    return true
  }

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
      return indentOf(editor, 'in')
    },
  },
  {
    key: 'Shift-Tab',
    run: (editor: EditorView): boolean => {
      return indentOf(editor, 'out')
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

  const folds = foldLayer.marksOf(update.state)

  if (!fromTheHost && update.docChanged) {
    emit('update:text', update.state.doc.toString())
    emit('update:edit-folds', foldLayer.marksOf(update.startState), folds)
  }

  if (update.docChanged || update.selectionSet) {
    emit('update:lines', linesOfSelection(update.state))
  }

  const signature = foldLayer.signatureOf(folds)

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
  foldGutter({ markerDOM: foldLayer.controlOf }),
  codeFolding({ placeholderText: '...' }),
  foldLayer.service,
  foldLayer.field,
  ...extensionsOfSwitch(!props.hostHistory, history()),
  drawSelection(),
  highlightActiveLine(),
  activeLineMeasure,
  indentUnit.of('  '),
  EditorState.tabSize.of(INDENT_SIZE),
  ...segmentsLayer.extension,
  diagnosticsLayer.field,
  diagnosticsLayer.decorations,
  diagnosticsLayer.lines,
  selectionLines,
  diagnosticsLayer.tooltip,
  // the message of a problem stands over the widgets of the dock too: a widget of the same dock that paints above the
  // field would cover a box placed inside it (2026-12-09, the owner)
  tooltips({ parent: document.body }),
  ...completionExtensionOf(props.completionSource, props.completionAddToOptions),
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
    view.value?.dispatch({ effects: segmentsLayer.setSegments.of(segments) })
  },
)

watch(
  () => {
    return props.diagnostics
  },
  (diagnostics) => {
    view.value?.dispatch({ effects: diagnosticsLayer.diagnosticsEffect.of(diagnostics ?? []) })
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
  foldLayer.applyOfHost(editor, props.folds)
  applyingFolds = false
  lastFoldSignature = foldLayer.signatureOf(foldLayer.marksOf(editor.state))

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

  foldLayer.setOf(editor, marks)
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

<style scoped lang="scss" src="./codeMirrorEditor.scss"></style>
