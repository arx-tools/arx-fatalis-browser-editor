import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  DEFAULT_TAB_SIZE,
  guideRunsOf,
  marksTextOf,
  SPACE_MARK,
  TAB_MARK,
  whitespaceLinesOf,
} from '../../../../src/editor/modules/editorText/marks.ts'

/**
 * The marks of the line at the index of the test.
 *
 * @param text The text to read.
 * @param index The line to read.
 *
 * @returns The marks of the line.
 */
function marksOf(text: string, index = 0): string {
  return whitespaceLinesOf(text)[index]?.marks ?? ''
}

/**
 * The indent of the line at the index of the test.
 *
 * @param text The text to read.
 * @param index The line to read.
 *
 * @returns The width of the leading whitespace, in columns.
 */
function indentOf(text: string, index = 0): number {
  return whitespaceLinesOf(text)[index]?.indent ?? 0
}

void describe('whitespaceLinesOf', () => {
  void it('draws a dot for a space and a blank for a word', () => {
    const text = 'ON CUSTOM {'

    // the marks stand exactly under the columns of the line: the words are blanks, the spaces are dots
    assert.equal(marksOf(text), `  ${SPACE_MARK}      ${SPACE_MARK} `)
    assert.equal(marksOf(text).length, text.length)
    assert.equal(indentOf(text), 0)
  })

  void it('reads the indentation of the spaces', () => {
    assert.equal(indentOf('    SET #x 1'), 4)
    assert.equal(marksOf('    SET #x 1').slice(0, 4), SPACE_MARK.repeat(4))
    assert.equal(indentOf('SET'), 0)
  })

  void it('draws a tab as an arrow and the blanks of its width', () => {
    // a tab at the start of the line is the width of the tab size: the arrow takes the first column
    assert.equal(indentOf('\tSET'), DEFAULT_TAB_SIZE)
    assert.equal(marksOf('\tSET'), `${TAB_MARK}${' '.repeat(DEFAULT_TAB_SIZE - 1)}   `)

    // a tab after a word takes the rest of its width: one column at an odd column, two at an even one
    assert.equal(marksOf('a\tb'), ` ${TAB_MARK} `)
    assert.equal(marksOf('ab\tc'), `  ${TAB_MARK}  `)
    assert.equal(indentOf('a\tb'), 0)
  })

  void it('counts a tab of the indentation by the column it starts from', () => {
    assert.equal(indentOf('  \tSET'), 4)
    assert.equal(indentOf('\t\tSET'), 4)
    assert.equal(indentOf(' \tSET'), 2)
  })

  void it('reads the width of a line of whitespace only', () => {
    assert.equal(indentOf(' '.repeat(3)), 3)
    assert.equal(indentOf('\t'), DEFAULT_TAB_SIZE)
  })

  void it('reads the lines the way the gutter numbers them', () => {
    const lines = whitespaceLinesOf('a\nbb\n')

    assert.equal(lines.length, 2)
    assert.deepEqual(
      lines.map((line) => {
        return line.marks
      }),
      [' ', '  '],
    )

    // an empty text has no line, and a text of one line has one
    assert.deepEqual(whitespaceLinesOf(''), [])
    assert.equal(whitespaceLinesOf('a').length, 1)
    assert.equal(whitespaceLinesOf('a\n\n').length, 2)
  })

  void it('keeps the text of the marks one line per line of the script', () => {
    assert.equal(marksTextOf(whitespaceLinesOf('a b\nc')), ` ${SPACE_MARK} \n `)
  })
})

void describe('guideRunsOf', () => {
  /**
   * The lines of the test, by their indent.
   */
  const lines = whitespaceLinesOf('    a\n      b\nc\n  d')

  void it('draws a guide at every tab stop below the indentation of a line', () => {
    assert.deepEqual(guideRunsOf(lines, 0, 3), [
      { column: 0, firstLine: 0, lastLine: 1 },
      { column: 0, firstLine: 3, lastLine: 3 },
      { column: 2, firstLine: 0, lastLine: 1 },
      { column: 4, firstLine: 1, lastLine: 1 },
    ])
  })

  void it('reads only the window it is given', () => {
    assert.deepEqual(guideRunsOf(lines, 1, 2), [
      { column: 0, firstLine: 1, lastLine: 1 },
      { column: 2, firstLine: 1, lastLine: 1 },
      { column: 4, firstLine: 1, lastLine: 1 },
    ])
  })

  void it('reads a window outside the lines as no guide', () => {
    assert.deepEqual(guideRunsOf(lines, 8, 12), [])
    assert.deepEqual(guideRunsOf([], 0, 10), [])
  })

  void it('stops the guides of a very deep indentation at the limit', () => {
    // a pasted line of hundreds of spaces would draw a guide for every tab stop of it
    const deep = whitespaceLinesOf(`${' '.repeat(200)}SET`)
    const runs = guideRunsOf(deep, 0, 0)

    assert.ok(runs.length > 0)
    assert.ok(
      runs.every((run) => {
        return run.column < 64
      }),
    )
  })
})
