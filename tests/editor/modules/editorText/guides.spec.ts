import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  GUIDE_BUFFER_LINES,
  guideLineWindowOf,
  guideSpansOf,
  type TextMetrics,
} from '../../../../src/editor/modules/editorText/guides.ts'
import { whitespaceLinesOf } from '../../../../src/editor/modules/editorText/marks.ts'

/**
 * The measures of the test: a character of six pixels, a line of ten, and a padding of five and seven.
 */
const METRICS: TextMetrics = { charWidth: 6, lineHeight: 10, paddingTop: 5, paddingLeft: 7 }

/**
 * The lines of the test, by their indentation: 4, 6, 0 and 2 columns.
 */
const LINES = whitespaceLinesOf('    a\n      b\nc\n  d')

void describe('guideLineWindowOf', () => {
  void it('reads the window of the top of the text, with the padding counted', () => {
    // the top of the text is the padding: the first line of the window is the one the padding leaves visible
    assert.deepEqual(guideLineWindowOf(100, METRICS, { top: 0, height: 100 }), { first: 0, last: 12 })
  })

  void it('moves the window with the scroll, a buffer of lines beyond both edges', () => {
    assert.equal(GUIDE_BUFFER_LINES, 2)
    assert.deepEqual(guideLineWindowOf(100, METRICS, { top: 50, height: 100 }), { first: 2, last: 17 })
  })

  void it('stops the window at the last line of the text', () => {
    assert.deepEqual(guideLineWindowOf(3, METRICS, { top: 0, height: 100 }), { first: 0, last: 2 })
  })

  void it('reads an empty text as no window', () => {
    assert.deepEqual(guideLineWindowOf(0, METRICS, { top: 0, height: 100 }), { first: 0, last: -1 })
    assert.deepEqual(guideLineWindowOf(-1, METRICS, { top: 0, height: 100 }), { first: 0, last: -1 })
  })

  void it('reads a scroll under the text as a window past the last line', () => {
    // the caller drops a window whose first line is past the last one
    const window = guideLineWindowOf(4, METRICS, { top: 1000, height: 100 })

    assert.ok(window.first > window.last)
  })

  void it('leaves the buffer out when the caller sets it to zero', () => {
    assert.deepEqual(guideLineWindowOf(100, METRICS, { top: 50, height: 100 }, 0), { first: 4, last: 15 })
  })
})

void describe('guideSpansOf', () => {
  void it('draws a span for every run of the window, at its column and line', () => {
    // the blocks of the test: the lines 0-1 and 3 share the first guide, the line 1 has the deeper ones
    assert.deepEqual(guideSpansOf(LINES, METRICS, { top: 0, height: 100 }), [
      { key: '0:0:1', style: { left: '7px', top: '5px', height: '20px' } },
      { key: '0:3:3', style: { left: '7px', top: '35px', height: '10px' } },
      { key: '2:0:1', style: { left: '19px', top: '5px', height: '20px' } },
      { key: '4:1:1', style: { left: '31px', top: '15px', height: '10px' } },
    ])
  })

  void it('reads the guides of the window it is given', () => {
    // the window of the line 3 only: one guide, at the start of the indentation of the line
    assert.deepEqual(guideSpansOf(LINES, METRICS, { top: 35, height: 30 }, 0), [
      { key: '0:3:3', style: { left: '7px', top: '35px', height: '10px' } },
    ])
  })

  void it('reads no guide from an empty text', () => {
    assert.deepEqual(guideSpansOf([], METRICS, { top: 0, height: 100 }), [])
  })

  void it('reads no guide from a window past the text', () => {
    assert.deepEqual(guideSpansOf(LINES, METRICS, { top: 1000, height: 100 }), [])
  })
})
