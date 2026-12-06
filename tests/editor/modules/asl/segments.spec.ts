import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { aslSegmentsOf } from '../../../../src/editor/modules/asl/segments.ts'

/**
 * The text the segments of a script draw.
 *
 * @param text The text of the script.
 *
 * @returns The text of the pieces, in order.
 */
function drawnOf(text: string): string {
  return aslSegmentsOf(text)
    .map((segment) => {
      return segment.text
    })
    .join('')
}

void describe('aslSegmentsOf', () => {
  void it('covers the text without a gap, line ends and all', () => {
    // the layer of the colors is what the author reads under the field: a text that it drops moves the rest of its lines
    const texts = ['', 'SET #x 1', 'SET #x 1\n', '\n', 'a\n\nb', 'a\r\nb']

    assert.deepEqual(
      texts.map((text) => {
        return drawnOf(text)
      }),
      texts,
    )
  })

  void it('draws the tokens of every line with the prefix of the language', () => {
    const segments = aslSegmentsOf('SET #x 1 // note')
    const kinds = segments.map((segment) => {
      return segment.kind
    })

    assert.ok(kinds.includes('asl-command'))
    assert.ok(kinds.includes('asl-variable'))
    assert.ok(kinds.includes('asl-number'))
    assert.ok(kinds.includes('asl-comment'))
    assert.ok(
      kinds.every((kind) => {
        return kind.startsWith('asl-')
      }),
    )
  })

  void it('gives a line end a piece of its own', () => {
    const lineEnds = aslSegmentsOf('SET\nSET').filter((segment) => {
      return segment.text === '\n'
    })

    assert.deepEqual(
      lineEnds.map((segment) => {
        return segment.kind
      }),
      ['asl-plain'],
    )
  })

  void it('reads an empty text as no piece', () => {
    assert.deepEqual(aslSegmentsOf(''), [])
  })
})
