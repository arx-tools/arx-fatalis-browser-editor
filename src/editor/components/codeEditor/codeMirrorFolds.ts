import { StateField, type EditorState, type Extension } from '@codemirror/state'
import { foldEffect, foldService, foldedRanges, unfoldEffect } from '@codemirror/language'
import type { EditorView } from '@codemirror/view'
import { t } from '../../modules/i18n/i18n.ts'
import {
  aslFoldBlocksOf,
  roomsFoldBlocksOf,
  type FoldBlock,
  type FoldMark,
} from '../../modules/editorText/foldBlocks.ts'

/**
 * The namespace of the SVG of the fold control.
 */
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'

/**
 * The language of the source of the field: the braces of a `.rooms` source and of a script fold the same way.
 */
export type FoldLanguage = 'rooms' | 'asl'

/**
 * The folds of the field: the blocks, the service, the marks and the effects of them.
 */
export type FoldLayer = {
  /**
   * The blocks of the source, read again when the text changes.
   */
  readonly field: StateField<readonly FoldBlock[]>
  /**
   * The fold of a block, at the line that opens it.
   */
  readonly service: Extension
  /**
   * The marks of the folds the field has collapsed.
   */
  readonly marksOf: (state: EditorState) => readonly FoldMark[]
  /**
   * The signature of the marks of the folds.
   */
  readonly signatureOf: (marks: readonly FoldMark[]) => string
  /**
   * Opens the field with the folds the host kept.
   */
  readonly applyOfHost: (editor: EditorView, marks: readonly FoldMark[] | undefined) => void
  /**
   * Closes the blocks of the given marks, and opens the others.
   */
  readonly setOf: (editor: EditorView, marks: readonly FoldMark[]) => void
  /**
   * The control of the fold of a line: the caret of the gutter.
   */
  readonly controlOf: (open: boolean) => HTMLElement
}

/**
 * Builds the folds of the field: the blocks of the language, the service, the marks and the effects of them.
 *
 * @param languageOf The language of the source of the field.
 *
 * @returns The pieces of the folds of the field.
 */
export function createFoldLayer(languageOf: () => FoldLanguage): FoldLayer {
  /**
   * The braces of the source, as the lexer of its language reads them.
   *
   * @param text The text of the source.
   *
   * @returns The blocks of the braces.
   */
  function blocksOf(text: string): readonly FoldBlock[] {
    if (languageOf() === 'asl') {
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
   *
   * @param editor The editor of the field.
   * @param marks The marks the host kept.
   */
  function applyFoldsOfHost(editor: EditorView, marks: readonly FoldMark[] | undefined): void {
    if (marks === undefined || marks.length === 0) {
      return
    }

    const effects = foldEffectsOf(editor, marks)

    if (effects.length > 0) {
      editor.dispatch({ effects })
    }
  }

  /**
   * Closes the blocks of the given marks, and opens the others.
   *
   * @param editor The editor of the field.
   * @param marks The folds to put back on the source.
   */
  function setFoldsOf(editor: EditorView, marks: readonly FoldMark[]): void {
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

  /**
   * The control of the fold of a line: the caret of the gutter, which the pointer of the gutter shows.
   *
   * @param open Whether the block of the line is open (the caret points down) or folded (it points right).
   *
   * @returns The element of the control.
   */
  function foldControlOf(open: boolean): HTMLElement {
    const control = document.createElement('span')
    const icon = document.createElementNS(SVG_NAMESPACE, 'svg')
    const path = document.createElementNS(SVG_NAMESPACE, 'path')

    let className = 'fold-control fold-control-closed'
    let pathData = 'M4.25 2.5L7.75 6L4.25 9.5'
    let title = t('codeEditor.foldExpand')

    if (open) {
      className = 'fold-control fold-control-open'
      pathData = 'M2.5 4.25L6 7.75L9.5 4.25'
      title = t('codeEditor.foldCollapse')
    }

    icon.setAttribute('viewBox', '0 0 12 12')
    icon.setAttribute('width', '12')
    icon.setAttribute('height', '12')
    icon.setAttribute('aria-hidden', 'true')
    path.setAttribute('d', pathData)
    path.setAttribute('fill', 'none')
    path.setAttribute('stroke', 'currentColor')
    path.setAttribute('stroke-width', '1.5')
    path.setAttribute('stroke-linecap', 'round')
    path.setAttribute('stroke-linejoin', 'round')
    icon.append(path)

    control.className = className
    control.title = title
    control.append(icon)

    return control
  }

  return {
    field: foldBlocks,
    service: foldBlocksService,
    marksOf: foldMarksOf,
    signatureOf: foldsSignatureOf,
    applyOfHost: applyFoldsOfHost,
    setOf: setFoldsOf,
    controlOf: foldControlOf,
  }
}
