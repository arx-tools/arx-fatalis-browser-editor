import { aslTokensOf, type AslToken } from './tokens.ts'

/**
 * The indentation of one level of an ASL script, and the width of a tab.
 */
const INDENT = '  '

/**
 * Tells whether a token is only whitespace.
 *
 * @param token The token to read.
 *
 * @returns True when the token carries no text.
 */
function isWhitespaceToken(token: AslToken): boolean {
  return token.kind === 'plain' && token.text.replaceAll('\u{0}', '').trim() === ''
}

/**
 * Removes the leading and trailing whitespace tokens of a line.
 *
 * @param tokens The tokens of the line.
 *
 * @returns The content tokens, without the whitespace around them.
 */
function contentTokensOf(tokens: readonly AslToken[]): readonly AslToken[] {
  let start = 0

  while (start < tokens.length && isWhitespaceToken(tokens[start] ?? { kind: 'plain', text: '' })) {
    start = start + 1
  }

  let end = tokens.length

  while (end > start && isWhitespaceToken(tokens[end - 1] ?? { kind: 'plain', text: '' })) {
    end = end - 1
  }

  return tokens.slice(start, end)
}

/**
 * Reads the text of the content tokens, with the tabs of the code turned into spaces.
 *
 * @remarks
 * A string, a comment and an interpolation keep their own text, tabs included.
 *
 * @param tokens The content tokens of a line.
 *
 * @returns The text of the line without its indentation.
 */
function contentTextOf(tokens: readonly AslToken[]): string {
  const parts: string[] = []

  for (const token of tokens) {
    if (token.kind === 'plain') {
      parts.push(token.text.replaceAll('\t', '  ').replaceAll('\u{0}', ''))

      continue
    }

    parts.push(token.text)
  }

  return parts.join('')
}

/**
 * The braces of one line, which set the depth of the lines around it.
 */
type BraceCounts = {
  /**
   * The closing braces at the start of the line, which take the indentation of the line one level back.
   */
  readonly leadingCloses: number
  readonly opens: number
  readonly closes: number
}

/**
 * Reads the braces of the content tokens of a line.
 *
 * @param tokens The content tokens of the line.
 *
 * @returns The leading closing braces and the total opening and closing braces.
 */
function braceCountsOf(tokens: readonly AslToken[]): BraceCounts {
  let leadingCloses = 0
  let opens = 0
  let closes = 0
  let leading = true

  for (const token of tokens) {
    if (leading && isWhitespaceToken(token)) {
      continue
    }

    if (token.kind === 'punctuation' && token.text === '}') {
      closes = closes + 1

      if (leading) {
        leadingCloses = leadingCloses + 1
      }

      continue
    }

    leading = false

    if (token.kind === 'punctuation' && token.text === '{') {
      opens = opens + 1
    }
  }

  return { leadingCloses, opens, closes }
}

/**
 * Tells whether a line starts an event block.
 *
 * @param tokens The content tokens of the line.
 *
 * @returns True when the first token is the `ON` of an event block.
 */
function isEventStartOf(tokens: readonly AslToken[]): boolean {
  const first = tokens[0]

  return first?.kind === 'event' && first.text.toLowerCase() === 'on'
}

/**
 * Formats an ASL script with 2-space indentation.
 *
 * @remarks
 * The lines keep their content: the formatter only sets their indentation from the braces, turns tabs into spaces, and
 * drops the whitespace around the lines. The runs of empty lines collapse to one, and the empty lines at the two ends
 * go away. The strings, the comments, the labels, the interpolations and the variable sigils stay as they are. The
 * result is the same when the formatter runs again on it.
 *
 * @param text The script to format.
 *
 * @returns The formatted script.
 */
export function prettifyAslOf(text: string): string {
  const finalNewline = text.endsWith('\n') || text.endsWith('\r')
  const rawLines = text.replaceAll('\r\n', '\n').replaceAll('\r', '\n').split('\n')

  if (rawLines.at(-1) === '') {
    rawLines.pop()
  }

  const lines: string[] = []
  let depth = 0
  let blank = false
  let inEventBlock = false

  for (const rawLine of rawLines) {
    const tokens = contentTokensOf(aslTokensOf(rawLine))

    if (tokens.length === 0) {
      if (lines.length > 0) {
        blank = true
      }

      continue
    }

    if (blank) {
      lines.push('')
      blank = false
    }

    const depthBefore = depth
    const braces = braceCountsOf(tokens)
    const indent = Math.max(0, depth - braces.leadingCloses)

    lines.push(`${INDENT.repeat(indent)}${contentTextOf(tokens)}`)
    depth = Math.max(0, depth + braces.opens - braces.closes)

    if (depthBefore === 0 && depth > 0 && isEventStartOf(tokens)) {
      inEventBlock = true
    }

    const closesEventBlock = inEventBlock && depth === 0

    if (closesEventBlock && depthBefore > 0) {
      inEventBlock = false
      blank = true
    }
  }

  if (lines.length === 0) {
    return ''
  }

  const formatted = lines.join('\n')

  if (finalNewline) {
    return `${formatted}\n`
  }

  return formatted
}
