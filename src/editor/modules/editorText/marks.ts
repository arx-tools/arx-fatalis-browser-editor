import { offsetLinesOf } from './lines.ts'

/**
 * The tab size the editors read their texts with.
 *
 * @remarks
 * The two texts of the editor (the ASL scripts and the `.rooms` sources) are indented with two spaces, and a tab counts
 * by the same stop: the tab is counted in columns from the start of the line, the way the browsers lay a `tab-size` of
 * 2 out (TODO 381).
 */
export const DEFAULT_TAB_SIZE = 2

/**
 * The dot a space is drawn with in the layer of the marks.
 */
export const SPACE_MARK = '·'

/**
 * The arrow the start of a tab is drawn with in the layer of the marks.
 */
export const TAB_MARK = '→'

/**
 * The most indent guides a line can have.
 *
 * @remarks
 * A line of a pasted text can lead with hundreds of spaces, and a guide per 2 columns would be hundreds of lines of the
 * layer for no one to see: the guides stop at the width this many tabs make.
 */
const MAX_GUIDE_TABS = 32

/**
 * One line of a script, as the layer of the marks draws it.
 */
export type WhitespaceLine = {
  /**
   * The characters the line is drawn with: a dot for every space, an arrow and blanks for a tab, a blank for every
   * other character.
   *
   * @remarks
   * The text of the marks has one character for every **column** of the line, so it stands exactly under the text of the
   * panel: the spaces are the dots, the tabs are the arrows and the fill of them, and the words are blanks (the panel
   * draws the words itself).
   */
  readonly marks: string
  /**
   * How wide the whitespace at the start of the line is, in columns.
   *
   * @remarks
   * A tab counts by its width at the column it starts from, so a tab at the start of the line is the width of
   * {@link DEFAULT_TAB_SIZE}. The guides of the indentation are the columns below this width.
   */
  readonly indent: number
}

/**
 * The prefix the marks of a line get, up to the first character that is not whitespace.
 *
 * @param line The line to read.
 * @param tabSize The width of a tab, in columns.
 *
 * @returns The marks of the leading whitespace, its width in columns, and the number of the characters it takes.
 */
function leadingOf(
  line: string,
  tabSize: number = DEFAULT_TAB_SIZE,
): { readonly prefix: string; readonly indent: number; readonly length: number } {
  let prefix = ''
  let column = 0
  let length = 0

  for (const character of line) {
    if (character === '\t') {
      const width = tabSize - (column % tabSize)

      prefix = `${prefix}${TAB_MARK}${' '.repeat(width - 1)}`
      column = column + width
      length = length + 1

      continue
    }

    if (character !== ' ') {
      break
    }

    prefix = `${prefix}${SPACE_MARK}`
    column = column + 1
    length = length + 1
  }

  return { prefix, indent: column, length }
}

/**
 * Draws one line of a script for the layer of the marks.
 *
 * @param line The line to read.
 * @param tabSize The width of a tab, in columns.
 *
 * @returns The marks of the line, and the width of its indentation.
 */
function lineOf(line: string, tabSize: number = DEFAULT_TAB_SIZE): WhitespaceLine {
  const { prefix, indent, length } = leadingOf(line, tabSize)
  let marks = prefix

  // the words of the line are blanks in the layer: the panel draws them, this layer draws only what is not there
  for (const character of line.slice(length)) {
    if (character === '\t') {
      // the column of the tab is the one the marks of the line reached so far
      const column = marks.length
      const width = tabSize - (column % tabSize)

      marks = `${marks}${TAB_MARK}${' '.repeat(width - 1)}`

      continue
    }

    if (character === ' ') {
      marks = `${marks}${SPACE_MARK}`

      continue
    }

    marks = `${marks} `
  }

  return { marks, indent }
}

/**
 * Reads the lines of a script for the layer of the marks.
 *
 * @remarks
 * The lines follow the rule of {@link offsetLinesOf}: a break after the last line does not open a line of its own, so the
 * marks stand under the lines the gutter numbers. The text of the marks is one character for every column, so a line of
 * it is as wide as the line of the panel is (the layer has the same font as the text).
 *
 * @param text The text of the script, with newline line ends.
 * @param tabSize The width of a tab, in columns.
 *
 * @returns The lines of the marks, in order.
 */
export function whitespaceLinesOf(text: string, tabSize: number = DEFAULT_TAB_SIZE): WhitespaceLine[] {
  return offsetLinesOf(text).map((line) => {
    return lineOf(line.text, tabSize)
  })
}

/**
 * Reads the text the layer of the marks is drawn with.
 *
 * @param lines The lines the marks were read from, in the order of the script.
 *
 * @returns The text of the layer, one line per line of the script.
 */
export function marksTextOf(lines: readonly WhitespaceLine[]): string {
  return lines
    .map((line) => {
      return line.marks
    })
    .join('\n')
}

/**
 * A run of the lines an indent guide is drawn through.
 */
export type GuideRun = {
  /**
   * The column of the guide, counted from the first character of the line.
   */
  readonly column: number
  /**
   * The first and the last line of the run, as indices of the lines of the script.
   */
  readonly firstLine: number
  readonly lastLine: number
}

/**
 * Reads the runs of the indent guides of the lines of a window.
 *
 * @remarks
 * A guide stands at every tab stop below the indentation of a line, and it runs through the lines that are indented past
 * it: the consecutive lines of a block share one line of the guide, so the layer draws one element for a block and not
 * one for every line of it.
 *
 * @param lines The lines of the marks of the panel.
 * @param firstLine The first line of the window to read.
 * @param lastLine The last line of the window to read.
 * @param tabSize The width of a tab, in columns.
 *
 * @returns The runs of the guides, in the order of their column, and then of their line.
 */
export function guideRunsOf(
  lines: readonly WhitespaceLine[],
  firstLine: number,
  lastLine: number,
  tabSize: number = DEFAULT_TAB_SIZE,
): GuideRun[] {
  const start = Math.max(firstLine, 0)
  const end = Math.min(lastLine, lines.length - 1)

  if (start > end) {
    return []
  }

  const runs: GuideRun[] = []
  let deepest = 0

  for (let index = start; index <= end; index++) {
    const indent = lines[index]?.indent ?? 0

    if (indent > deepest) {
      deepest = indent
    }
  }

  const limit = Math.min(deepest, MAX_GUIDE_TABS * tabSize)

  for (let column = 0; column < limit; column = column + tabSize) {
    let runStart: number | undefined

    for (let index = start; index <= end + 1; index++) {
      const has = index <= end && (lines[index]?.indent ?? 0) > column

      if (has && runStart === undefined) {
        runStart = index
      }

      if (!has && runStart !== undefined) {
        runs.push({ column, firstLine: runStart, lastLine: index - 1 })
        runStart = undefined
      }
    }
  }

  return runs
}
