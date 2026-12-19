import { RangeSet, StateEffect, StateField, type Extension, type Range, type StateEffectType } from '@codemirror/state'
import { Decoration, EditorView, GutterMarker, gutterLineClass, hoverTooltip } from '@codemirror/view'
import { diagnosticRangesOf, type CodeDiagnostic, type DiagnosticRange } from '../../modules/editorText/diagnostics.ts'

/**
 * The text and the problems of the host when the field is built.
 */
export type DiagnosticsInitial = {
  /**
   * The text of the source.
   */
  readonly text: string
  /**
   * The problems of the source.
   */
  readonly diagnostics: readonly CodeDiagnostic[]
}

/**
 * The diagnostics of the field: the places, the underline, the gutter marks, the tooltip and the effect of the host.
 */
export type DiagnosticsLayer = {
  /**
   * The field of the places of the problems.
   */
  readonly field: StateField<readonly DiagnosticRange[]>
  /**
   * The underline of the problems.
   */
  readonly decorations: Extension
  /**
   * The gutter marks of the lines of the problems.
   */
  readonly lines: Extension
  /**
   * The tooltip of a problem.
   */
  readonly tooltip: Extension
  /**
   * The effect of the host that sends the problems of a text.
   */
  readonly diagnosticsEffect: StateEffectType<readonly CodeDiagnostic[]>
}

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
 * Builds the diagnostics of the field: the places, the underline, the gutter marks and the tooltip of the problems.
 *
 * @param initial The text and the problems of the host when the field is built.
 *
 * @returns The pieces of the field and the effect that sends its problems.
 */
export function createDiagnosticsLayer(initial: () => DiagnosticsInitial): DiagnosticsLayer {
  /**
   * The problems of the source the host gives, as the places they cover.
   */
  const diagnosticsEffect = StateEffect.define<readonly CodeDiagnostic[]>()

  /**
   * The places of the problems, kept from the effect the host sends.
   */
  const diagnosticsField = StateField.define<readonly DiagnosticRange[]>({
    create: () => {
      const { text, diagnostics } = initial()

      return placesOfDiagnostics(text, diagnostics)
    },
    update: (ranges, transaction) => {
      for (const effect of transaction.effects) {
        if (effect.is(diagnosticsEffect)) {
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

  return {
    field: diagnosticsField,
    decorations: diagnosticsDecorations,
    lines: diagnosticLines,
    tooltip: diagnosticsTooltip,
    diagnosticsEffect,
  }
}
