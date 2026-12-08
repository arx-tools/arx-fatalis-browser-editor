import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { commentToggleOf, moveLinesOf } from '../../../../src/editor/modules/editorText/lineEdits.ts'

void describe('moveLinesOf', () => {
  void it('moves the line of the caret over the one below it, and keeps the column', () => {
    const change = moveLinesOf('abc\ndef\nghi', 1, 1, 'down')

    assert.equal(change?.text, 'def\nabc\nghi')
    assert.deepEqual(change?.edit, { start: 0, end: 7, text: 'def\nabc' })
    assert.deepEqual(change?.selection, { start: 5, end: 5 })
  })

  void it('moves the line of the caret over the one above it', () => {
    const change = moveLinesOf('abc\ndef\nghi', 5, 5, 'up')

    assert.equal(change?.text, 'def\nabc\nghi')
    assert.deepEqual(change?.edit, { start: 0, end: 7, text: 'def\nabc' })
    assert.deepEqual(change?.selection, { start: 1, end: 1 })
  })

  void it('moves the lines of a selection, and keeps them selected', () => {
    const change = moveLinesOf('a\nb\nc\nd', 2, 5, 'down')

    assert.equal(change?.text, 'a\nd\nb\nc')
    assert.deepEqual(change?.selection, { start: 4, end: 7 })
  })

  void it('does not take the line a selection ends at its first column', () => {
    // the selection is the first line and the newline of the second, not the second line
    const change = moveLinesOf('a\nb', 0, 2, 'down')

    assert.equal(change?.text, 'b\na')
    assert.deepEqual(change?.selection, { start: 2, end: 3 })
  })

  void it('does not move the first line up, nor the last one down', () => {
    assert.equal(moveLinesOf('a\nb', 0, 0, 'up'), undefined)
    assert.equal(moveLinesOf('a\nb', 2, 2, 'down'), undefined)
  })

  void it('moves the line above the empty line a text ends with', () => {
    const change = moveLinesOf('a\nb\n', 2, 2, 'down')

    assert.equal(change?.text, 'a\n\nb')
  })

  void it('has nothing to move in an empty text', () => {
    assert.equal(moveLinesOf('', 0, 0, 'down'), undefined)
  })
})

void describe('commentToggleOf', () => {
  void it('puts the prefix after the indentation of the lines', () => {
    const change = commentToggleOf('  room add 1\n  with light', 0, 23, '#')

    assert.equal(change?.text, '  # room add 1\n  # with light')
    assert.deepEqual(change?.selection, { start: 0, end: 27 })
  })

  void it('takes the prefix off the lines of a block that is all commented', () => {
    const change = commentToggleOf('# a\n# b', 0, 7, '#')

    assert.equal(change?.text, 'a\nb')
  })

  void it('takes the prefix off a line that has no space after it', () => {
    const change = commentToggleOf('#a', 0, 2, '#')

    assert.equal(change?.text, 'a')
  })

  void it('comments every line of a mixed block', () => {
    const change = commentToggleOf('# a\nb', 0, 5, '#')

    assert.equal(change?.text, '# # a\n# b')
  })

  void it('leaves the blank lines as they are', () => {
    const change = commentToggleOf('a\n\nb', 0, 4, '#')

    assert.equal(change?.text, '# a\n\n# b')
  })

  void it('keeps the selection over the commented lines', () => {
    const change = commentToggleOf('a\nb', 0, 3, '#')

    assert.equal(change?.text, '# a\n# b')
    assert.deepEqual(change?.selection, { start: 0, end: 7 })
  })

  void it('has nothing to comment without a prefix, or on blank lines', () => {
    assert.equal(commentToggleOf('a', 0, 1, ''), undefined)
    assert.equal(commentToggleOf('\n\n', 0, 2, '#'), undefined)
  })
})
