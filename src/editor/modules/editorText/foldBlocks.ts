import { lexRooms } from '../../../generator/roomsDsl/lexer.ts'
import { aslLinesOf } from '../asl/tokens.ts'
import { offsetLinesOf } from './lines.ts'

/**
 * A brace of a source, with the place it stands at.
 *
 * @remarks
 * The fold of a source is read from its braces: a `{` opens a block, and the `}` that closes it ends the block. The
 * lexers of the languages already know the braces that are not in a string or a comment, so this module does not scan
 * the text again: it pairs the braces the lexers give it.
 */
export type FoldBrace = {
  /**
   * The offset of the brace from the start of the text.
   */
  readonly offset: number
  /**
   * True for a `{`, false for a `}`.
   */
  readonly open: boolean
}

/**
 * One block of a source that can be folded: a `{` and the `}` that closes it.
 *
 * @remarks
 * The block is a range of the text, from the opening brace to the closing one. A host that folds reads the range from
 * the `{` to the `}`: the content the author does not see is the part between them, and the two braces stay on the
 * screen (the fold hides the lines after the opening one, and the closing line stays).
 */
export type FoldBlock = {
  /**
   * The offset of the opening `{`.
   */
  readonly openOffset: number
  /**
   * The offset of the closing `}`.
   */
  readonly closeOffset: number
}

/**
 * Pairs the braces of a source into the blocks they make.
 *
 * @remarks
 * The braces are read in the order of the text, and a stack keeps the ones that are still open: a `}` closes the last
 * one, which is what makes a block inside another one a block of its own. A `}` without an open brace before it is a
 * mistake of the source and it is left out; a `{` that the text does not close ends at the end of the text, so the
 * author can fold a block they are still writing.
 *
 * The blocks come from the smallest opening brace: a host that asks for the block of a line takes the first one that
 * starts on it (the outer block of a line that opens two of them).
 *
 * @param braces The braces of the source, in the order of the text.
 * @param textLength The length of the text, which ends the blocks the source does not close.
 *
 * @returns The blocks, by the offset of their opening brace.
 */
export function foldBlocksOf(braces: readonly FoldBrace[], textLength: number): FoldBlock[] {
  const opens: number[] = []
  const blocks: FoldBlock[] = []

  for (const brace of braces) {
    if (brace.open) {
      opens.push(brace.offset)

      continue
    }

    const open = opens.pop()

    if (open === undefined) {
      continue
    }

    blocks.push({ openOffset: open, closeOffset: brace.offset })
  }

  for (const open of opens) {
    blocks.push({ openOffset: open, closeOffset: textLength })
  }

  return blocks.toSorted((one, other) => {
    return one.openOffset - other.openOffset
  })
}

/**
 * Reads the blocks of a `.rooms` source.
 *
 * @remarks
 * The lexer of the language gives the braces of the source, and it has already left out the ones a `#` comment and a
 * quoted word hide. The places of the tokens are the columns of their lines, and the lines are the ones of the text.
 *
 * @param source The source to read.
 *
 * @returns The blocks, by the offset of their opening brace.
 */
export function roomsFoldBlocksOf(source: string): FoldBlock[] {
  const starts = offsetLinesOf(source)
  const braces: FoldBrace[] = []

  for (const line of lexRooms(source).lines) {
    const start = starts[line.line - 1]?.start ?? 0

    for (const token of line.tokens) {
      if (token.type === 'brace-open' || token.type === 'brace-close') {
        braces.push({ offset: start + token.column - 1, open: token.type === 'brace-open' })
      }
    }
  }

  return foldBlocksOf(braces, source.length)
}

/**
 * Reads the blocks of an ASL source.
 *
 * @remarks
 * The tokens of a line cover it without a gap (the spaces are tokens of their own), so the place of a brace is the
 * length of the tokens before it. The tokenizer leaves out the braces of a `//` comment and a quoted string, which is
 * what the fold reads. The lines of the script are the ones of its text.
 *
 * @param source The source to read.
 *
 * @returns The blocks, by the offset of their opening brace.
 */
export function aslFoldBlocksOf(source: string): FoldBlock[] {
  const starts = offsetLinesOf(source)
  const braces: FoldBrace[] = []

  for (const [at, tokens] of aslLinesOf(source).entries()) {
    const start = starts[at]?.start ?? 0
    let column = 0

    for (const token of tokens) {
      if (token.kind === 'punctuation' && (token.text === '{' || token.text === '}')) {
        braces.push({ offset: start + column, open: token.text === '{' })
      }

      column = column + token.text.length
    }
  }

  return foldBlocksOf(braces, source.length)
}

/**
 * The mark of a fold the author left open: the line of the opening brace, and the text of that line.
 *
 * @remarks
 * A host stores the marks, so the folds of a source come back after the layout is rearranged or the page is reloaded.
 * The text of the line is what a later open compares: the line number moves with the text written above the block, the
 * text of the opening line stays.
 */
export type FoldMark = {
  /**
   * The line of the opening brace, from one.
   */
  readonly line: number
  /**
   * The text of the line of the opening brace.
   */
  readonly text: string
}
