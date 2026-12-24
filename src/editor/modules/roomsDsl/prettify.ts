/**
 * The indentation of one level of a `.rooms` source.
 */
const INDENT = '  '

/**
 * The code tokens and the comment of one line of a `.rooms` source.
 */
type RoomsLineParts = {
  readonly tokens: readonly string[]
  readonly comment?: string
}

/**
 * The end of a quoted word.
 */
type QuotedEnd = {
  readonly next: number
  readonly closed: boolean
}

/**
 * Finds the closing quote of a quoted word.
 *
 * @remarks
 * The backslash keeps the character after it in the word, the way the lexer reads it.
 *
 * @param text The line of the source.
 * @param start The column of the opening quote, from 0.
 * @param quote The quote character that opened the word.
 *
 * @returns The column after the word, and whether its closing quote was found.
 */
function quotedEndOf(text: string, start: number, quote: string): QuotedEnd {
  let next = start + 1

  while (next < text.length) {
    const current = text[next] ?? ''

    if (current === '\\') {
      next = next + 2

      continue
    }

    if (current === quote) {
      return { next: next + 1, closed: true }
    }

    next = next + 1
  }

  return { next, closed: false }
}

/**
 * Finds the end of a plain word.
 *
 * @param text The line of the source.
 * @param start The column of the first character of the word, from 0.
 *
 * @returns The column after the word.
 */
function wordEndOf(text: string, start: number): number {
  let next = start

  while (next < text.length) {
    const current = text[next] ?? ''

    if (
      current === '#' ||
      current === '{' ||
      current === '}' ||
      current === '"' ||
      current === "'" ||
      current.trim() === ''
    ) {
      break
    }

    next = next + 1
  }

  return next
}

/**
 * Splits one line into its code tokens and its comment.
 *
 * @remarks
 * The quotes of a texture name and the escapes in it are kept as the source writes them, and a `#`, a brace or a space
 * inside a quoted name is part of the name, not a comment or a token of its own. A quote without its closing pair keeps
 * the rest of the line in the token, the way the lexer reads it.
 *
 * @param text The line of the source.
 *
 * @returns The tokens of the code and the comment, when the line has one.
 */
function linePartsOf(text: string): RoomsLineParts {
  const tokens: string[] = []
  let comment: string | undefined
  let index = 0

  while (index < text.length) {
    const character = text[index] ?? ''

    if (character === '#') {
      comment = text.slice(index).trimEnd()
      break
    }

    if (character.trim() === '') {
      index = index + 1

      continue
    }

    if (character === '{' || character === '}') {
      tokens.push(character)
      index = index + 1

      continue
    }

    if (character === '"' || character === "'") {
      const word = quotedEndOf(text, index, character)

      if (!word.closed) {
        tokens.push(text.slice(index))

        break
      }

      tokens.push(text.slice(index, word.next))
      index = word.next

      continue
    }

    const next = wordEndOf(text, index)

    tokens.push(text.slice(index, next))
    index = next
  }

  return { tokens, comment }
}

/**
 * The braces of one line, which set the indentation of the lines around it.
 */
type RoomsBraceCounts = {
  readonly leadingCloses: number
  readonly opens: number
  readonly closes: number
}

/**
 * Reads the braces of the tokens of a line.
 *
 * @param tokens The tokens of the line.
 *
 * @returns The leading closing braces and the total opening and closing braces.
 */
function braceCountsOf(tokens: readonly string[]): RoomsBraceCounts {
  let leadingCloses = 0
  let opens = 0
  let closes = 0
  let leading = true

  for (const token of tokens) {
    if (leading && token === '}') {
      leadingCloses = leadingCloses + 1
      closes = closes + 1

      continue
    }

    leading = false

    if (token === '{') {
      opens = opens + 1
    } else if (token === '}') {
      closes = closes + 1
    }
  }

  return { leadingCloses, opens, closes }
}

/**
 * The kind of one formatted line of a `.rooms` source.
 */
type RoomsFormattedLineKind = 'blank' | 'comment' | 'code'

/**
 * One formatted line of a `.rooms` source, with what the reordering needs.
 */
type RoomsFormattedLine = {
  readonly text: string
  readonly kind: RoomsFormattedLineKind
  readonly tokens: readonly string[]
  readonly isTopLevel: boolean
  readonly depthAfter: number
}

/**
 * Formats the lines of a `.rooms` source to the normalized text, before the reordering.
 *
 * @param text The source to format.
 *
 * @returns The lines of the source, in order, with their kind and depth.
 */
function lineRecordsOf(text: string): RoomsFormattedLine[] {
  const rawLines = text.replaceAll('\r\n', '\n').replaceAll('\r', '\n').split('\n')

  if (rawLines.at(-1) === '') {
    rawLines.pop()
  }

  const records: RoomsFormattedLine[] = []
  let depth = 0
  let blank = false

  for (const rawLine of rawLines) {
    const parts = linePartsOf(rawLine)
    const code = parts.tokens.join(' ')
    const hasContent = parts.tokens.length > 0 || parts.comment !== undefined

    if (!hasContent) {
      if (records.length > 0) {
        blank = true
      }

      continue
    }

    if (blank) {
      records.push({ text: '', kind: 'blank', tokens: [], isTopLevel: false, depthAfter: depth })
      blank = false
    }

    const braces = braceCountsOf(parts.tokens)
    const indent = Math.max(0, depth - braces.leadingCloses)
    const pad = INDENT.repeat(indent)
    let rendered = ''

    if (code !== '' && parts.comment !== undefined) {
      rendered = `${pad}${code} ${parts.comment}`
    } else if (code !== '') {
      rendered = `${pad}${code}`
    } else if (parts.comment !== undefined) {
      rendered = `${pad}${parts.comment}`
    }

    let kind: RoomsFormattedLineKind = 'code'

    if (parts.tokens.length === 0) {
      kind = 'comment'
    }

    const isTopLevel = kind === 'code' && depth === 0

    depth = Math.max(0, depth + braces.opens - braces.closes)
    records.push({ text: rendered, kind, tokens: parts.tokens, isTopLevel, depthAfter: depth })
  }

  return records
}

/**
 * Collapses the empty lines of a range, and trims the ones at its two ends.
 *
 * @param lines The lines to clean.
 *
 * @returns The lines without the edge and the repeated empty ones.
 */
function compactBlanksOf(lines: readonly string[]): string[] {
  const result: string[] = []

  for (const line of lines) {
    if (line === '' && (result.length === 0 || result.at(-1) === '')) {
      continue
    }

    result.push(line)
  }

  while (result.at(-1) === '') {
    result.pop()
  }

  return result
}

/**
 * Reads the header and the comments that directly precede the first statement.
 *
 * @param records The formatted lines of the source.
 * @param firstCode The index of the first line of code.
 *
 * @returns The header lines and the comments of the first statement.
 */
function headerOf(records: readonly RoomsFormattedLine[], firstCode: number): { header: string[]; pending: string[] } {
  let lastBlank = -1

  for (let index = 0; index < firstCode; index = index + 1) {
    if (records[index]?.kind === 'blank') {
      lastBlank = index
    }
  }

  const headerEnd = Math.max(0, lastBlank + 1)
  const header = records.slice(0, headerEnd).map((record) => {
    return record.text
  })
  const pending: string[] = []

  for (let index = headerEnd; index < firstCode; index = index + 1) {
    const record = records[index]

    if (record !== undefined) {
      pending.push(record.text)
    }
  }

  return { header, pending }
}

/**
 * Reads a `define` block, from its header line to its closing brace.
 *
 * @param records The formatted lines of the source.
 * @param start The index of the `define` line.
 *
 * @returns The lines of the block, and the index after it.
 */
function defineBlockOf(records: readonly RoomsFormattedLine[], start: number): { block: string[]; next: number } {
  const block: string[] = []
  let index = start

  while (index < records.length) {
    const inner = records[index]

    if (inner === undefined) {
      index = index + 1

      continue
    }

    block.push(inner.text)
    index = index + 1

    if (inner.kind === 'code' && inner.depthAfter === 0) {
      break
    }
  }

  return { block, next: index }
}

/**
 * Reorders the formatted lines of a `.rooms` source.
 *
 * @remarks
 * The pragma lines go to the top, then the `define` blocks, then everything else. A comment block directly before a
 * moved statement travels with it, and the comments at the top of the file before the first statement stay at the top.
 * One empty line separates the define blocks from each other, and one follows the last define when anything comes
 * after it. No other empty line is added.
 *
 * @param records The formatted lines of the source.
 *
 * @returns The lines in the order of the formatter.
 */
function reorderedLinesOf(records: readonly RoomsFormattedLine[]): string[] {
  const firstCode = records.findIndex((record) => {
    return record.kind === 'code'
  })

  if (firstCode === -1) {
    return compactBlanksOf(
      records.map((record) => {
        return record.text
      }),
    )
  }

  const { header, pending } = headerOf(records, firstCode)
  const pragmaUnits: string[][] = []
  const defineUnits: string[][] = []
  const rest: string[] = []
  let index = firstCode

  while (index < records.length) {
    const record = records[index]

    if (record === undefined) {
      index = index + 1

      continue
    }

    if (record.kind === 'blank') {
      rest.push(...pending, '')
      pending.length = 0
      index = index + 1

      continue
    }

    if (record.kind === 'comment') {
      pending.push(record.text)
      index = index + 1

      continue
    }

    if (record.isTopLevel && record.tokens[0] === 'pragma') {
      pragmaUnits.push([...pending, record.text])
      pending.length = 0
      index = index + 1

      continue
    }

    if (record.isTopLevel && record.tokens[0] === 'define') {
      const unit = defineBlockOf(records, index)

      defineUnits.push([...pending, ...unit.block])
      pending.length = 0
      index = unit.next

      continue
    }

    rest.push(...pending, record.text)
    pending.length = 0
    index = index + 1
  }

  rest.push(...pending)

  const restLines = compactBlanksOf(rest)
  const lines: string[] = [...header]

  for (const unit of pragmaUnits) {
    lines.push(...unit)
  }

  if (pragmaUnits.length > 0 && (defineUnits.length > 0 || restLines.length > 0)) {
    lines.push('')
  }

  for (let at = 0; at < defineUnits.length; at = at + 1) {
    const unit = defineUnits[at]

    if (unit === undefined) {
      continue
    }

    if (at > 0) {
      lines.push('')
    }

    lines.push(...unit)
  }

  if (defineUnits.length > 0 && restLines.length > 0) {
    lines.push('')
  }

  lines.push(...restLines)

  return lines
}

/**
 * Formats a `.rooms` source.
 *
 * @remarks
 * The formatter puts one space between the tokens, indents the lines of a `define` block by two spaces per level,
 * trims the trailing whitespace and collapses a run of empty lines to one. The top-level order is: the header
 * comments, the `pragma` lines, the `define` blocks, then the rest. A comment block directly before a moved statement
 * travels with it. One empty line follows the pragma lines, one separates the define blocks, and one follows the last
 * define when the rest holds something; no other empty line is added. The comments keep their text, the quoted names
 * keep their quotes and escapes, and the old `custom textures` spelling stays as the author wrote it. The result is
 * the same when the formatter runs again on it.
 *
 * @param text The source to format.
 *
 * @returns The formatted source.
 */
export function prettifyRoomsOf(text: string): string {
  const finalNewline = text.endsWith('\n') || text.endsWith('\r')
  const lines = reorderedLinesOf(lineRecordsOf(text))

  if (lines.length === 0) {
    return ''
  }

  const formatted = lines.join('\n')

  if (finalNewline) {
    return `${formatted}\n`
  }

  return formatted
}
