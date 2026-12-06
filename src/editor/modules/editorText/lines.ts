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
