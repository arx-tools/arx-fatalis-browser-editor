import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  lineColumnOf,
  lineCountOf,
  lineIndicesOfRange,
  offsetLinesOf,
} from '../../../../src/editor/modules/editorText/lines.ts'

void describe('offsetLinesOf', () => {
  void it('keeps the offset of every line', () => {
    assert.deepEqual(offsetLinesOf('a\nbb\n'), [
      { text: 'a', start: 0 },
      { text: 'bb', start: 2 },
    ])

    // an empty text has no line, and a text of one line has one
    assert.deepEqual(offsetLinesOf(''), [])
    assert.deepEqual(offsetLinesOf('a'), [{ text: 'a', start: 0 }])
  })
})

void describe('lineCountOf', () => {
  void it('counts the lines the way the gutter numbers them', () => {
    // a break after the last line does not open a line of its own
    assert.equal(lineCountOf(''), 0)
    assert.equal(lineCountOf('a'), 1)
    assert.equal(lineCountOf('a\nb'), 2)
    assert.equal(lineCountOf('a\nb\n'), 2)
    assert.equal(lineCountOf('\n'), 1)
  })
})

void describe('lineIndicesOfRange', () => {
  void it('reads the line of the caret', () => {
    assert.deepEqual(lineIndicesOfRange('a\nbb\n', 0, 0), [0])
    assert.deepEqual(lineIndicesOfRange('a\nbb\n', 3, 3), [1])
  })

  void it('reads every line a selection covers', () => {
    assert.deepEqual(lineIndicesOfRange('a\nbb\ncc', 0, 6), [0, 1, 2])
    assert.deepEqual(lineIndicesOfRange('a\nbb\ncc', 1, 4), [0, 1])
  })

  void it('leaves out the line a selection ends at its first column', () => {
    // the selection goes through the line break: the second line starts at the end of it, and is not touched
    assert.deepEqual(lineIndicesOfRange('a\nbb\ncc', 0, 2), [0])
    assert.deepEqual(lineIndicesOfRange('a\nbb\ncc', 0, 3), [0, 1])
  })

  void it('reads the line the caret stands on after a break at the end of the text', () => {
    assert.deepEqual(lineIndicesOfRange('a\n', 2, 2), [1])
  })

  void it('reads an empty text as its one line', () => {
    assert.deepEqual(lineIndicesOfRange('', 0, 0), [0])
  })

  void it('reads the last line of a range past the text', () => {
    assert.deepEqual(lineIndicesOfRange('a\nb', 99, 99), [1])
  })

  void it('reads the range the other way around', () => {
    assert.deepEqual(lineIndicesOfRange('a\nb', 3, 0), [0, 1])
  })
})

void describe('lineColumnOf', () => {
  void it('reads the place of an offset in the text', () => {
    assert.deepEqual(lineColumnOf('a\nbb\ncc', 0), { line: 1, column: 1 })
    assert.deepEqual(lineColumnOf('a\nbb\ncc', 1), { line: 1, column: 2 })
    assert.deepEqual(lineColumnOf('a\nbb\ncc', 2), { line: 2, column: 1 })
    assert.deepEqual(lineColumnOf('a\nbb\ncc', 4), { line: 2, column: 3 })
    assert.deepEqual(lineColumnOf('a\nbb\ncc', 5), { line: 3, column: 1 })
    assert.deepEqual(lineColumnOf('a\nbb\ncc', 7), { line: 3, column: 3 })
  })

  void it('reads the empty line after a break at the end of the text', () => {
    assert.deepEqual(lineColumnOf('a\n', 2), { line: 2, column: 1 })
  })

  void it('keeps an offset past the text on the end of it', () => {
    assert.deepEqual(lineColumnOf('a\nb', 99), { line: 2, column: 2 })
    assert.deepEqual(lineColumnOf('a\nb', -1), { line: 1, column: 1 })
  })

  void it('reads an empty text as its one line', () => {
    assert.deepEqual(lineColumnOf('', 0), { line: 1, column: 1 })
  })
})
