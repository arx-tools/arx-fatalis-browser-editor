/**
 * One line of a text, with the offset it starts at.
 */
export type OffsetLine = {
  /**
   * The text of the line, without the line break.
   */
  readonly text: string
  /**
   * The offset of the first character of the line in the text.
   */
  readonly start: number
}

/**
 * Splits a text into lines, keeping the offset of each one.
 *
 * @remarks
 * A break after the last line does not open a line of its own, so a file that ends with a line break has the lines the
 * file has. The line ends of the text are newlines.
 *
 * @param text The text to read.
 *
 * @returns The lines, in order.
 */
export function offsetLinesOf(text: string): OffsetLine[] {
  if (text === '') {
    return []
  }

  const parts = text.split('\n')

  if (parts.length > 1 && parts.at(-1) === '') {
    parts.pop()
  }

  const lines: OffsetLine[] = []
  let start = 0

  for (const line of parts) {
    lines.push({ text: line, start })
    start = start + line.length + 1
  }

  return lines
}

/**
 * Counts the lines of a text, the way the gutter numbers them.
 *
 * @remarks
 * A break after the last line does not open a line of its own, so a text that ends with a line break has the lines the
 * gutter shows for it.
 *
 * @param text The text to read.
 *
 * @returns The number of the lines.
 */
export function lineCountOf(text: string): number {
  return offsetLinesOf(text).length
}

/**
 * Reads the lines a range of a text touches.
 *
 * @remarks
 * The range is the offsets the selection covers (`[start, end)`); a collapsed range is the line of the caret. The line
 * the range ends at its first column is not touched: the selection stops before its first character (the rule of the
 * indentation of a selection). A text that ends with a line break has the line the caret stands on after it, and an
 * empty text has its one line.
 *
 * @param text The text to read.
 * @param start The offset the range starts at.
 * @param end The offset it ends at.
 *
 * @returns The indices of the lines, from the smallest, from zero.
 */
export function lineIndicesOfRange(text: string, start: number, end: number): number[] {
  const lines = offsetLinesOf(text)
  const starts = lines.map((line) => {
    return line.start
  })

  if (text.endsWith('\n')) {
    starts.push(text.length)
  }

  if (starts.length === 0) {
    starts.push(0)
  }

  const from = Math.max(0, Math.min(start, end, text.length))
  const to = Math.max(0, Math.min(Math.max(start, end), text.length))
  let first = 0

  for (const [index, lineStart] of starts.entries()) {
    if (lineStart <= from) {
      first = index
    } else {
      break
    }
  }

  let last = first

  for (let index = first; index < starts.length; index = index + 1) {
    if ((starts[index] ?? 0) < to) {
      last = index
    } else {
      break
    }
  }

  const indices: number[] = []

  for (let index = first; index <= last; index = index + 1) {
    indices.push(index)
  }

  return indices
}

/**
 * Reads the line and the column of an offset of a text.
 *
 * @remarks
 * The offset is a place of the caret: a text that ends with a line break has the empty line after it, and the caret at
 * the end of the text stands on that line (`lineIndicesOfRange` counts it the same way). An offset past the text goes to
 * its end, and an empty text has its one line.
 *
 * @param text The text to read.
 * @param offset The offset from the start of the text.
 *
 * @returns The line and the column, both from one.
 */
export function lineColumnOf(text: string, offset: number): { readonly line: number; readonly column: number } {
  const lines = offsetLinesOf(text)
  const starts = lines.map((line) => {
    return line.start
  })

  if (text.endsWith('\n')) {
    starts.push(text.length)
  }

  if (starts.length === 0) {
    return { line: 1, column: 1 }
  }

  const place = Math.max(0, Math.min(offset, text.length))
  let index = 0

  for (const [at, start] of starts.entries()) {
    if (start <= place) {
      index = at
    } else {
      break
    }
  }

  return { line: index + 1, column: place - (starts[index] ?? 0) + 1 }
}
