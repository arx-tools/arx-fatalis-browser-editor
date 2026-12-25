import { offsetLinesOf, type OffsetLine } from './lines.ts'

/**
 * The width of one indentation level of the texts, in columns.
 *
 * @remarks
 * The ASL scripts and the `.rooms` sources are written with two spaces per level, and the editors indent and outdent the
 * lines by this many columns (TODO 381, the owner, 2026-12-05).
 */
export const INDENT_SIZE = 2

/**
 * The leading whitespace of a line.
 */
export type LineIndent = {
  /**
   * How many characters the leading whitespace takes (a tab is one character).
   */
  readonly characters: number
  /**
   * How wide the leading whitespace is, in columns (a tab counts by its tab stop).
   */
  readonly columns: number
}

/**
 * Reads the leading whitespace of a line.
 *
 * @param line The text of the line.
 * @param tabSize The width of a tab, in columns.
 *
 * @returns The characters and the width of the whitespace at the start of the line.
 */
export function leadingIndentOf(line: string, tabSize: number = INDENT_SIZE): LineIndent {
  let characters = 0
  let columns = 0

  for (const character of line) {
    if (character === '\t') {
      columns = columns + (tabSize - (columns % tabSize))
      characters = characters + 1

      continue
    }

    if (character !== ' ') {
      break
    }

    columns = columns + 1
    characters = characters + 1
  }

  return { characters, columns }
}

/**
 * Reads the indentation level above the one of a line.
 *
 * @remarks
 * The levels are the multiples of {@link INDENT_SIZE}: a line at one space jumps to two, a line at two to four, and a
 * line at three to four as well (the line is lined up with the level it is under).
 *
 * @param columns The width of the indentation of the line.
 * @param size The width of a level, in columns.
 *
 * @returns The width of the next level.
 */
export function nextIndentColumnsOf(columns: number, size: number = INDENT_SIZE): number {
  return (Math.floor(columns / size) + 1) * size
}

/**
 * Reads the indentation level below the one of a line.
 *
 * @param columns The width of the indentation of the line.
 * @param size The width of a level, in columns.
 *
 * @returns The width of the level below, which is zero at the first level.
 */
export function previousIndentColumnsOf(columns: number, size: number = INDENT_SIZE): number {
  return Math.max((Math.ceil(columns / size) - 1) * size, 0)
}

/**
 * Which way the indentation of the lines goes.
 */
export type IndentDirection = 'in' | 'out'

/**
 * One line whose indentation changes.
 */
export type IndentEdit = {
  /**
   * The offset of the line's first character in the text of the edit.
   */
  readonly lineStart: number
  /**
   * How many characters of the leading whitespace the edit takes (a tab is one character).
   */
  readonly leadingLength: number
  /**
   * The whitespace that takes its place.
   */
  readonly spaces: string
  /**
   * How many characters the line grows (or shrinks) by.
   */
  readonly delta: number
}

/**
 * The lines the selection touches, and what their indentation takes.
 */
export type IndentChange = {
  /**
   * The first and the last line the selection touches, as indices of the lines of the text.
   */
  readonly firstLine: number
  readonly lastLine: number
  /**
   * The edits of the lines whose indentation changes, in the order of the lines.
   */
  readonly edits: readonly IndentEdit[]
  /**
   * The selection after the edits, in the text they leave.
   */
  readonly selection: {
    readonly start: number
    readonly end: number
  }
}

/**
 * Reads the index of the line an offset is in.
 *
 * @param lines The lines of the text.
 * @param offset The offset to read.
 *
 * @returns The index of the last line that starts at or before the offset.
 */
function lineIndexOf(lines: ReadonlyArray<{ readonly start: number }>, offset: number): number {
  let index = 0

  for (let line = 0; line < lines.length; line++) {
    if ((lines[line]?.start ?? 0) <= offset) {
      index = line
    } else {
      break
    }
  }

  return index
}

/**
 * Reads the text of the lines, without their line ends.
 *
 * @param text The text of the script.
 * @param lines The lines of the text.
 *
 * @returns The text of every line.
 */
function lineTextsOf(text: string, lines: ReadonlyArray<{ readonly start: number }>): string[] {
  return lines.map((line, index) => {
    const next = lines[index + 1]?.start

    if (next === undefined) {
      return text.slice(line.start)
    }

    // the start of the next line is one past the newline of this one
    return text.slice(line.start, next - 1)
  })
}

/**
 * Reads the lines of the text for the indentation.
 *
 * @remarks
 * A text that ends with a line break has an empty line after it for the caret: the indentation must move that line, not
 * the line before it. `offsetLinesOf` leaves the empty line out, so the indentation adds it, the way the line of an
 * offset and the lines of a selection count it.
 *
 * @param text The text to read.
 *
 * @returns The lines, with the empty line after the last line break.
 */
function indentationLinesOf(text: string): OffsetLine[] {
  const lines = offsetLinesOf(text)

  if (text.endsWith('\n')) {
    return [...lines, { text: '', start: text.length }]
  }

  return lines
}

/**
 * Reads what the indentation of the selected lines takes.
 *
 * @remarks
 * The lines are indented to the next level (or outdented to the one below), by **spaces**: a line at one space becomes
 * two, and a line the author wrote with a tab takes the spaces of the level it lands on. The selection follows the lines
 * it touched, so a second press of the key works on the same lines (2026-12-05, the owner).
 *
 * A selection that ends at the first column of a line does not touch that line, so its indentation is not changed (the
 * rule of the editors).
 *
 * @param text The text of the script.
 * @param start The offset the selection starts at.
 * @param end The offset the selection ends at.
 * @param direction Whether the lines go in or out.
 *
 * @returns The edits of the lines, and the selection after them.
 */
export function indentChangeOf(text: string, start: number, end: number, direction: IndentDirection): IndentChange {
  const lines = indentationLinesOf(text)

  if (lines.length === 0) {
    return { firstLine: 0, lastLine: 0, edits: [], selection: { start, end } }
  }

  const firstLine = lineIndexOf(lines, start)
  const endLine = lineIndexOf(lines, end)
  let lastLine = endLine

  // a selection that ends at the first column of a line does not touch that line
  if (endLine > firstLine && end === (lines[endLine]?.start ?? 0)) {
    lastLine = endLine - 1
  }

  const lineTexts = lineTextsOf(text, lines)
  const lineIndents = lineTexts.map((line) => {
    return leadingIndentOf(line)
  })
  const edits: IndentEdit[] = []
  const targets = new Map<number, number>()
  let total = 0

  for (let index = firstLine; index <= lastLine; index++) {
    const line = lines[index]

    if (line === undefined) {
      continue
    }

    const leading = lineIndents[index] ?? { characters: 0, columns: 0 }
    let target = previousIndentColumnsOf(leading.columns)

    if (direction === 'in') {
      target = nextIndentColumnsOf(leading.columns)
    }

    const current = text.slice(line.start, line.start + leading.characters)
    const spaces = ' '.repeat(target)

    targets.set(index, target)

    if (target === leading.columns && !current.includes('\t')) {
      continue
    }

    edits.push({
      lineStart: line.start,
      leadingLength: leading.characters,
      spaces,
      delta: spaces.length - leading.characters,
    })
    total = total + (spaces.length - leading.characters)
  }

  /**
   * Reads where an offset of the old text lands in the new one.
   *
   * @param offset The offset in the old text.
   * @param line The line the offset is in.
   * @param before How many characters the lines before this one add to the text.
   *
   * @returns The offset in the new text.
   */
  function shiftedOffsetOf(offset: number, line: number, before: number): number {
    const lineStart = lines[line]?.start ?? 0
    const leading = lineIndents[line] ?? { characters: 0, columns: 0 }
    const target = targets.get(line) ?? leading.columns

    // an offset at or before the start of the line is not moved by the indentation of the line
    if (offset <= lineStart) {
      return offset + before
    }

    // an offset inside the whitespace the edit takes goes to the new whitespace of the line
    if (offset < lineStart + leading.characters) {
      return lineStart + before + Math.min(offset - lineStart, target)
    }

    return offset + before + (target - leading.characters)
  }

  const endLineStart = lines[endLine]?.start ?? text.length
  let beforeEnd = 0

  for (const edit of edits) {
    if (edit.lineStart < endLineStart) {
      beforeEnd = beforeEnd + edit.delta
    }
  }

  const newLength = text.length + total

  return {
    firstLine,
    lastLine,
    edits,
    selection: {
      start: Math.max(Math.min(shiftedOffsetOf(start, firstLine, 0), newLength), 0),
      end: Math.max(Math.min(shiftedOffsetOf(end, endLine, beforeEnd), newLength), 0),
    },
  }
}
