import { aslTokensOf, type AslTokenKind } from './tokens.ts'

/**
 * A piece of a script, with the kind of its token.
 */
export type AslSegment = {
  /**
   * The class the piece is drawn with: the kind of the token, under the prefix of the language.
   */
  readonly kind: string
  /**
   * The text of the piece, the way the script writes it.
   */
  readonly text: string
}

/**
 * The prefix of the classes of the script.
 *
 * @remarks
 * The `.rooms` editor gives its own segments a class without a prefix, and the palette of the two languages meets in one
 * class otherwise (both have a comment, a string and a number): the prefix keeps the colors of the two editors apart.
 */
const SEGMENT_PREFIX = 'asl-'

/**
 * The class of a kind of token.
 *
 * @param kind The kind of the token.
 *
 * @returns The name of the class, without the `segment-` prefix the layer adds.
 */
function segmentKindOf(kind: AslTokenKind): string {
  return `${SEGMENT_PREFIX}${kind}`
}

/**
 * Reads the segments of a script, line by line.
 *
 * @remarks
 * The pieces cover the text without a gap and without an overlap, line ends and all: the layer of the colors is what the
 * author reads under the field, so a piece that dropped a character would move the rest of its line off the field. A
 * line end is a piece of its own, and the tokenizer of the language reads the line without it.
 *
 * @param text The text of the script, with newline line ends.
 *
 * @returns The pieces of the text, in order.
 */
export function aslSegmentsOf(text: string): AslSegment[] {
  const segments: AslSegment[] = []

  for (const [index, line] of text.split('\n').entries()) {
    if (index > 0) {
      segments.push({ kind: `${SEGMENT_PREFIX}plain`, text: '\n' })
    }

    for (const token of aslTokensOf(line)) {
      segments.push({ kind: segmentKindOf(token.kind), text: token.text })
    }
  }

  return segments
}
