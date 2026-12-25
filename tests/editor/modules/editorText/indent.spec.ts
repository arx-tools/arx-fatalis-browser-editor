import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  indentChangeOf,
  leadingIndentOf,
  nextIndentColumnsOf,
  previousIndentColumnsOf,
} from '../../../../src/editor/modules/editorText/indent.ts'

/**
 * Reads the text the edits leave, the way the editor applies them: the last line first, so the offsets of the earlier
 * lines stay the ones of the text the change was read from.
 *
 * @param text The text before the edits.
 * @param change The change to apply.
 *
 * @returns The text after the edits.
 */
function appliedOf(text: string, change: ReturnType<typeof indentChangeOf>): string {
  let result = text

  for (const edit of change.edits.toReversed()) {
    result = `${result.slice(0, edit.lineStart)}${edit.spaces}${result.slice(edit.lineStart + edit.leadingLength)}`
  }

  return result
}

void describe('leadingIndentOf', () => {
  void it('reads the spaces at the start of a line', () => {
    assert.deepEqual(leadingIndentOf('    SET'), { characters: 4, columns: 4 })
    assert.deepEqual(leadingIndentOf('SET'), { characters: 0, columns: 0 })
    assert.deepEqual(leadingIndentOf(''), { characters: 0, columns: 0 })
  })

  void it('counts a tab by its tab stop', () => {
    assert.deepEqual(leadingIndentOf('\tSET'), { characters: 1, columns: 2 })
    assert.deepEqual(leadingIndentOf('  \tSET'), { characters: 3, columns: 4 })
    assert.deepEqual(leadingIndentOf(' \t SET'), { characters: 3, columns: 3 })
  })
})

void describe('the indentation levels', () => {
  void it('moves a line to the level above it', () => {
    assert.equal(nextIndentColumnsOf(0), 2)
    assert.equal(nextIndentColumnsOf(1), 2)
    assert.equal(nextIndentColumnsOf(2), 4)
    assert.equal(nextIndentColumnsOf(3), 4)
    assert.equal(nextIndentColumnsOf(4), 6)
    assert.equal(nextIndentColumnsOf(6), 8)
  })

  void it('moves a line to the level below it', () => {
    assert.equal(previousIndentColumnsOf(0), 0)
    assert.equal(previousIndentColumnsOf(1), 0)
    assert.equal(previousIndentColumnsOf(2), 0)
    assert.equal(previousIndentColumnsOf(3), 2)
    assert.equal(previousIndentColumnsOf(4), 2)
    assert.equal(previousIndentColumnsOf(6), 4)
  })
})

void describe('indentChangeOf', () => {
  void it('indents the lines a selection touches, by one level', () => {
    const text = ' IF a\n TIMER b\nc'
    const end = 12
    const change = indentChangeOf(text, 0, end, 'in')

    assert.equal(change.firstLine, 0)
    assert.equal(change.lastLine, 1)
    assert.deepEqual(change.edits, [
      { lineStart: 0, leadingLength: 1, spaces: '  ', delta: 1 },
      { lineStart: 6, leadingLength: 1, spaces: '  ', delta: 1 },
    ])
    assert.equal(appliedOf(text, change), '  IF a\n  TIMER b\nc')
    assert.deepEqual(change.selection, { start: 0, end: end + 2 })
  })

  void it('keeps the selection over the lines, so a second press works', () => {
    const text = ' IF a\n TIMER b\nc'
    const first = indentChangeOf(text, 0, 12, 'in')
    const second = indentChangeOf(appliedOf(text, first), first.selection.start, first.selection.end, 'in')

    assert.equal(appliedOf(appliedOf(text, first), second), '    IF a\n    TIMER b\nc')
  })

  void it('outdents the lines a selection touches, by one level', () => {
    const text = '    IF a\n      TIMER b'
    const change = indentChangeOf(text, 0, text.length, 'out')

    assert.equal(appliedOf(text, change), '  IF a\n    TIMER b')
  })

  void it('does not touch the line a selection ends at its first column', () => {
    // the selection goes from the first line to the start of the second one: the newline of the first is selected, but
    // the second line is not touched
    const text = ' a\n b'
    const change = indentChangeOf(text, 0, 3, 'in')

    assert.equal(change.lastLine, 0)
    assert.deepEqual(change.edits, [{ lineStart: 0, leadingLength: 1, spaces: '  ', delta: 1 }])
    assert.equal(appliedOf(text, change), '  a\n b')
  })

  void it('lines a line of a tab up with the spaces of its level', () => {
    const text = '\ta'
    const change = indentChangeOf(text, 2, 2, 'in')

    assert.deepEqual(change.edits, [{ lineStart: 0, leadingLength: 1, spaces: ' '.repeat(4), delta: 3 }])
    assert.equal(appliedOf(text, change), '    a')
    // the caret after the line goes with the text
    assert.deepEqual(change.selection, { start: 5, end: 5 })
  })

  void it('does nothing at the first level, and keeps the selection', () => {
    const change = indentChangeOf('a\nb', 0, 1, 'out')

    assert.deepEqual(change.edits, [])
    assert.deepEqual(change.selection, { start: 0, end: 1 })
  })

  void it('keeps a caret before the indentation at the start of the line', () => {
    const text = '  a'
    const change = indentChangeOf(text, 0, 0, 'out')

    assert.equal(appliedOf(text, change), 'a')
    assert.deepEqual(change.selection, { start: 0, end: 0 })
  })

  void it('takes the empty line after the last line break as the line of the caret', () => {
    const text = '  room add 100\n'

    // the caret at the end of the text stands on the empty line after the break, not on the line before it
    const outdent = indentChangeOf(text, text.length, text.length, 'out')
    const indent = indentChangeOf(text, text.length, text.length, 'in')

    assert.deepEqual(outdent.edits, [])
    assert.equal(appliedOf(text, indent), '  room add 100\n  ')
  })

  void it('takes the caret with the text it is in', () => {
    const text = 'IF a\nIF b'
    const change = indentChangeOf(text, 2, 7, 'in')

    // the caret after "IF" moves by the two spaces of the first line, and the end by both lines
    assert.deepEqual(change.selection, { start: 4, end: 11 })
    assert.equal(appliedOf(text, change), '  IF a\n  IF b')
  })
})
