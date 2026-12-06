import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { lineCountOf, offsetLinesOf } from '../../../../src/editor/modules/editorText/lines.ts'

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
