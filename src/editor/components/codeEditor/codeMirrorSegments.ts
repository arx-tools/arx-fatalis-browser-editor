import { StateEffect, StateField, type Extension, type Range, type StateEffectType } from '@codemirror/state'
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view'

/**
 * One piece of the text, with the kind of its color.
 */
export type CodeSegment = {
  readonly kind: string
  readonly text: string
}

/**
 * The pieces of the text the host gives, as the decorations of the field.
 */
export type SegmentsLayer = {
  /**
   * The field of the marks of the pieces, and their decoration in the field.
   */
  readonly extension: readonly Extension[]
  /**
   * The effect of the host that sends the pieces of a text.
   */
  readonly setSegments: StateEffectType<readonly CodeSegment[]>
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
 * Builds the pieces of the text the host gives, as the decorations of the field.
 *
 * @param segmentsOf The pieces of the text the host gives when the field is built.
 *
 * @returns The field of the pieces and the effect that sends its pieces.
 */
export function createSegmentsLayer(segmentsOf: () => readonly CodeSegment[]): SegmentsLayer {
  /**
   * The pieces of the text the host gives, as a decoration of the editor.
   */
  const segmentsEffect = StateEffect.define<readonly CodeSegment[]>()

  /**
   * The marks of the pieces of the text, kept from the effect the host sends.
   */
  const segmentsField = StateField.define<DecorationSet>({
    create: () => {
      return decorationsOfSegments(segmentsOf())
    },
    update: (decorations, transaction) => {
      for (const effect of transaction.effects) {
        if (effect.is(segmentsEffect)) {
          return decorationsOfSegments(effect.value)
        }
      }

      if (transaction.docChanged) {
        return decorations.map(transaction.changes)
      }

      return decorations
    },
  })

  return {
    extension: [segmentsField, EditorView.decorations.from(segmentsField)],
    setSegments: segmentsEffect,
  }
}
