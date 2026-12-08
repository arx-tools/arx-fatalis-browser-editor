import { offsetLinesOf } from './lines.ts'

/**
 * One replacement in a text: a range of it, and the text that takes its place.
 */
type TextEdit = {
  /**
   * The offset the replacement starts at.
   */
  readonly start: number
  /**
   * The offset it ends at (the first character it leaves alone).
   */
  readonly end: number
  /**
   * The text that takes the place of the range.
   */
  readonly text: string
}

/**
 * A change the editor makes to the lines the selection touches.
 */
export type LineBlockEdit = {
  /**
   * The text after the change.
   */
  readonly text: string
  /**
   * The one replacement the change makes, so the browser can undo it in one step.
   *
   * @remarks
   * The editor replaces this range of the field with `edit.text` as one insert, which is what keeps the native undo of
   * the field: a change made with several inserts would be several steps to undo. A move of lines is one range from the
   * first line it touches to the last, and a comment toggle is the range of the first prefixed line to the last.
   */
  readonly edit: {
    readonly start: number
    readonly end: number
    readonly text: string
  }
  /**
   * The selection after the change, in the text it leaves.
   */
  readonly selection: {
    readonly start: number
    readonly end: number
  }
}

/**
 * The direction a block of lines moves.
 */
export type LineMoveDirection = 'up' | 'down'

/**
 * Reads the lines of a text, with the empty line the caret stands on after a break at the end of it.
 *
 * @remarks
 * The lines of a source are what the gutter numbers, and a text that ends with a line break has the empty line after it:
 * the caret can stand there, and a move of lines has to take that line into account. The lines joined with newlines give
 * the text back exactly.
 *
 * @param text The text to read.
 *
 * @returns The text of the lines.
 */
function rowsOf(text: string): string[] {
  const rows = offsetLinesOf(text).map((line) => {
    return line.text
  })

  if (text.endsWith('\n')) {
    rows.push('')
  }

  return rows
}

/**
 * Reads where the lines of a text start.
 *
 * @param rows The text of the lines.
 *
 * @returns The offset of the first character of every line.
 */
function startsOf(rows: readonly string[]): number[] {
  const starts: number[] = []
  let start = 0

  for (const row of rows) {
    starts.push(start)
    start = start + row.length + 1
  }

  return starts
}

/**
 * Reads the index of the line an offset is in.
 *
 * @param starts The offsets the lines start at.
 * @param offset The offset to read.
 *
 * @returns The index of the last line that starts at or before the offset.
 */
function lineIndexOf(starts: readonly number[], offset: number): number {
  let index = 0

  for (const [at, start] of starts.entries()) {
    if (start > offset) {
      break
    }

    index = at
  }

  return index
}

/**
 * Reads the first and the last line a selection touches.
 *
 * @remarks
 * A selection that ends at the first column of a line does not touch that line, so a move or a comment does not take it
 * along (the rule of the editors). A caret is the line it stands on.
 *
 * @param starts The offsets the lines start at.
 * @param start The offset the selection starts at.
 * @param end The offset it ends at.
 *
 * @returns The indices of the two lines.
 */
function touchedLinesOf(
  starts: readonly number[],
  start: number,
  end: number,
): { readonly first: number; readonly last: number } {
  const first = lineIndexOf(starts, start)
  const endLine = lineIndexOf(starts, end)
  let last = endLine

  if (endLine > first && end === (starts[endLine] ?? 0)) {
    last = endLine - 1
  }

  return { first, last }
}

/**
 * Reads the indentation of a line, in characters.
 *
 * @param line The text of the line.
 *
 * @returns How many characters the leading whitespace takes.
 */
function indentOf(line: string): number {
  return line.length - line.trimStart().length
}

/**
 * Applies replacements to a text, from the last one to the first, so the offsets of the others stay valid.
 *
 * @param text The text to change.
 * @param edits The replacements, in the order of the text.
 *
 * @returns The text after the replacements.
 */
function applyEditsOf(text: string, edits: readonly TextEdit[]): string {
  let result = text

  for (const edit of edits.toReversed()) {
    result = `${result.slice(0, edit.start)}${edit.text}${result.slice(edit.end)}`
  }

  return result
}

/**
 * Reads where an offset of a text lands after a set of replacements.
 *
 * @param edits The replacements, in the order of the text.
 * @param offset The offset in the text before them.
 *
 * @returns The offset in the text after them.
 */
function shiftedOffsetOf(edits: readonly TextEdit[], offset: number): number {
  let shift = 0

  for (const edit of edits) {
    // an offset at the start of a replacement stays before it (a caret at the first column of a commented line), and one
    // past it follows the text
    if (offset > edit.start && offset >= edit.end) {
      shift = shift + edit.text.length - (edit.end - edit.start)

      continue
    }

    if (offset <= edit.start) {
      break
    }

    // the offset is inside the range the edit takes: it goes to the start of the range, where its line starts now
    return edit.start + shift
  }

  return offset + shift
}

/**
 * Reads the change a set of replacements makes, in the shape the editor applies it with one insert.
 *
 * @param text The text before the replacements.
 * @param edits The replacements, in the order of the text.
 * @param start The offset the selection starts at.
 * @param end The offset it ends at.
 *
 * @returns The change, or `undefined` when there is nothing to replace.
 */
function changeOf(text: string, edits: readonly TextEdit[], start: number, end: number): LineBlockEdit | undefined {
  const first = edits[0]
  const last = edits.at(-1)

  if (first === undefined || last === undefined) {
    return undefined
  }

  const nextText = applyEditsOf(text, edits)
  let delta = 0

  for (const edit of edits) {
    delta = delta + edit.text.length - (edit.end - edit.start)
  }

  const length = last.end - first.start + delta

  return {
    text: nextText,
    edit: { start: first.start, end: last.end, text: nextText.slice(first.start, first.start + length) },
    selection: {
      start: shiftedOffsetOf(edits, start),
      end: shiftedOffsetOf(edits, end),
    },
  }
}

/**
 * Reads the change of moving the lines of a selection up or down, over the line beside them.
 *
 * @remarks
 * The cursor and the selected lines stay together: the block swaps with the line above it (or below it) and the
 * selection follows the block, so a second press moves the same lines again. The first line of the text can not move up
 * and the last one can not move down. The block is one replacement of the field, so the browser undoes the move in one
 * step (2026-12-08, the owner: `Alt` and the arrow keys, the way every editor does it).
 *
 * @param text The text to move in.
 * @param start The offset the selection starts at.
 * @param end The offset it ends at.
 * @param direction Which way the lines go.
 *
 * @returns The change, or `undefined` when the block can not move.
 */
export function moveLinesOf(
  text: string,
  start: number,
  end: number,
  direction: LineMoveDirection,
): LineBlockEdit | undefined {
  const rows = rowsOf(text)

  if (rows.length === 0) {
    return undefined
  }

  const starts = startsOf(rows)
  const { first, last } = touchedLinesOf(starts, start, end)

  if (direction === 'up' && first === 0) {
    return undefined
  }

  if (direction === 'down' && last === rows.length - 1) {
    return undefined
  }

  const block = rows.slice(first, last + 1)
  const moved = [...rows]
  let low: number

  if (direction === 'up') {
    // the line above the block goes under it, and the block takes the place of the two
    low = first - 1
    moved.splice(low, block.length + 1, ...block, rows[low] ?? '')
  } else {
    // the line under the block goes above it
    low = first
    moved.splice(low, block.length + 1, rows[last + 1] ?? '', ...block)
  }

  const high = low + block.length
  const newStarts = startsOf(moved)

  /**
   * Reads where an offset of the old text lands in the new one.
   *
   * @remarks
   * The end of a selection that stands on the first column of a line is the end of the line above it: the selection
   * covers the block and the newline after it, so the end goes with the block and not with the line under it, which the
   * move takes above the block (2026-12-08, the owner: the block of a selection ends where the line under it starts).
   *
   * @param offset The offset in the old text.
   * @param isEnd Whether the offset is the end of the selection.
   * @returns The offset in the new text.
   */
  function movedOffsetOf(offset: number, isEnd: boolean): number {
    let line = lineIndexOf(starts, offset)
    let column = offset - (starts[line] ?? 0)

    if (isEnd && column === 0 && line > 0) {
      line = line - 1
      column = (rows[line] ?? '').length
    }

    let target = line

    if (direction === 'up' && line >= first && line <= last) {
      target = line - 1
    } else if (direction === 'up' && line === first - 1) {
      target = last
    } else if (direction === 'down' && line >= first && line <= last) {
      target = line + 1
    } else if (direction === 'down' && line === last + 1) {
      target = first
    }

    const targetStart = newStarts[target] ?? 0

    return targetStart + Math.min(column, (moved[target] ?? '').length)
  }

  return {
    text: moved.join('\n'),
    edit: {
      start: starts[low] ?? 0,
      end: (starts[high] ?? 0) + (rows[high] ?? '').length,
      text: moved.slice(low, high + 1).join('\n'),
    },
    selection: {
      start: movedOffsetOf(start, false),
      end: movedOffsetOf(end, true),
    },
  }
}

/**
 * Reads the change of putting the comment of the language on the lines of a selection, or taking it off.
 *
 * @remarks
 * The lines that are not blank get the prefix after their indentation, or lose it (with the one space the toggle puts
 * after it): a blank line is left as it is, so the shape of the block stays. A block that is **all** commented loses the
 * prefix, and a block that is not (or is mixed) gets it on every line, which is what the editors do (2026-12-08, the
 * owner). The comment is the prefix of the language of the source: `#` in a `.rooms` file, `//` in a script.
 *
 * @param text The text to change.
 * @param start The offset the selection starts at.
 * @param end The offset it ends at.
 * @param prefix The prefix of a line comment of the language.
 *
 * @returns The change, or `undefined` when there is no line to comment.
 */
export function commentToggleOf(text: string, start: number, end: number, prefix: string): LineBlockEdit | undefined {
  const rows = rowsOf(text)

  if (prefix === '' || rows.length === 0) {
    return undefined
  }

  const starts = startsOf(rows)
  const { first, last } = touchedLinesOf(starts, start, end)
  const lines: number[] = []

  for (let at = first; at <= last; at = at + 1) {
    const row = rows[at]

    if (row === undefined || row.trim() === '') {
      continue
    }

    lines.push(at)
  }

  if (lines.length === 0) {
    return undefined
  }

  const commented = lines.every((at) => {
    const row = rows[at] ?? ''

    return row.startsWith(prefix, indentOf(row))
  })
  const edits: TextEdit[] = []

  for (const at of lines) {
    const row = rows[at] ?? ''
    const indent = indentOf(row)
    const from = (starts[at] ?? 0) + indent

    if (!commented) {
      edits.push({ start: from, end: from, text: `${prefix} ` })

      continue
    }

    // the toggle puts the prefix and a space on the line, and takes back the one space it finds
    let { length } = prefix

    if (row.charAt(indent + prefix.length) === ' ') {
      length = length + 1
    }

    edits.push({ start: from, end: from + length, text: '' })
  }

  return changeOf(text, edits, start, end)
}
