import type { RoomsDiagnostic } from './types.ts'

/**
 * The kinds of the tokens of a `.rooms` source.
 *
 * @remarks
 * The language is line based and its words are separated by whitespace, so a token is mostly a word. The two braces are
 * tokens of their own (they open and close a `define` block), and a quoted text is one word, spaces and all.
 */
export type RoomsTokenType = 'word' | 'brace-open' | 'brace-close'

/**
 * One token of a source, with the place it starts at.
 */
export type RoomsToken = {
  readonly type: RoomsTokenType
  readonly value: string
  readonly line: number
  readonly column: number
}

/**
 * The tokens of one line of a source.
 */
export type RoomsLine = {
  readonly line: number
  readonly tokens: readonly RoomsToken[]
}

/**
 * A `# pragma` line of a source: the text after the `#`, and the place of the `#`.
 *
 * @remarks
 * The pragmas are the directives of the format (the tile size of the build); the rest of a comment is left out. The
 * parser reads the text of the pragma, the lexer only finds the lines of them.
 */
export type RoomsPragma = {
  readonly line: number
  readonly column: number
  readonly text: string
}

/**
 * What the lexer reads of a source.
 */
export type RoomsLexResult = {
  readonly lines: readonly RoomsLine[]
  readonly pragmas: readonly RoomsPragma[]
  readonly diagnostics: readonly RoomsDiagnostic[]
}

/**
 * The characters a quoted word can be opened and closed with.
 */
const QUOTES = new Set(['"', "'"])

/**
 * Tells whether a character is whitespace of the source.
 *
 * @param character The character to check.
 *
 * @returns True for a space, a tab and the other separators of the source.
 */
function isWhitespace(character: string): boolean {
  return character.trim() === ''
}

/**
 * The line a quoted word is read from.
 */
type QuotedWordLine = {
  readonly text: string
  readonly lineNumber: number
  readonly diagnostics: RoomsDiagnostic[]
}

/**
 * Reads a quoted word, and the column after its closing quote.
 *
 * @remarks
 * The backslash keeps the character after it in the word, so a filename can hold a quote of its own. The word ends at
 * the closing quote of the same kind it was opened with; a word without one is an error, and the rest of the line is
 * the word (the author sees where the quote was left open).
 *
 * @param line The text of the line, with the collector of its problems.
 * @param start The column of the opening quote, from 0.
 * @param quote The quote character the word was opened with.
 *
 * @returns The word and the column after the token.
 */
function quotedWordOf(
  line: QuotedWordLine,
  start: number,
  quote: string,
): { readonly value: string; readonly next: number } {
  const { text, lineNumber, diagnostics } = line
  let value = ''
  let column = start + 1
  let closed = false

  while (column < text.length) {
    const character = text[column] ?? ''

    if (character === '\\') {
      const escaped = text[column + 1]

      if (escaped === undefined) {
        value = value + character
        column = column + 1

        continue
      }

      value = value + escaped
      column = column + 2

      continue
    }

    if (character === quote) {
      closed = true
      column = column + 1

      break
    }

    value = value + character
    column = column + 1
  }

  if (!closed) {
    diagnostics.push({
      message: 'The quoted text is not closed.',
      line: lineNumber,
      column: start + 1,
      endColumn: text.length + 1,
    })
  }

  return { value, next: column }
}

/**
 * Splits a `.rooms` source into lines of tokens.
 *
 * @remarks
 * A `#` starts a comment that runs to the end of the line, unless it stands in a quoted word. The lines without a token
 * are left out of the result, and the line numbers of the others are the ones of the source.
 *
 * @param source The text of the source.
 *
 * @returns The tokens of the source, one list per line that has one, and the problems of the lexer.
 */
export function lexRooms(source: string): RoomsLexResult {
  const lines: RoomsLine[] = []
  const pragmas: RoomsPragma[] = []
  const diagnostics: RoomsDiagnostic[] = []
  const sourceLines = source.split(/\r?\n/u)

  for (let lineIndex = 0; lineIndex < sourceLines.length; lineIndex = lineIndex + 1) {
    const text = sourceLines[lineIndex] ?? ''
    const lineNumber = lineIndex + 1
    const tokens: RoomsToken[] = []
    let column = 0

    while (column < text.length) {
      const character = text[column] ?? ''

      if (character === '#') {
        const comment = text.slice(column + 1).trim()

        if (comment === 'pragma' || comment.startsWith('pragma ')) {
          pragmas.push({ line: lineNumber, column: column + 1, text: comment })
        }

        break
      }

      if (isWhitespace(character)) {
        column = column + 1

        continue
      }

      if (character === '{' || character === '}') {
        let type: RoomsTokenType = 'brace-open'

        if (character === '}') {
          type = 'brace-close'
        }

        tokens.push({ type, value: character, line: lineNumber, column: column + 1 })
        column = column + 1

        continue
      }

      if (QUOTES.has(character)) {
        const word = quotedWordOf({ text, lineNumber, diagnostics }, column, character)

        tokens.push({ type: 'word', value: word.value, line: lineNumber, column: column + 1 })
        column = word.next

        continue
      }

      const start = column

      while (column < text.length) {
        const next = text[column] ?? ''

        if (next === '#' || next === '{' || next === '}' || QUOTES.has(next) || isWhitespace(next)) {
          break
        }

        column = column + 1
      }

      tokens.push({ type: 'word', value: text.slice(start, column), line: lineNumber, column: start + 1 })
    }

    if (tokens.length > 0) {
      lines.push({ line: lineNumber, tokens })
    }
  }

  return { lines, pragmas, diagnostics }
}
