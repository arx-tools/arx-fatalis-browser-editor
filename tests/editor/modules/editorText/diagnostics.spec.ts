import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  diagnosticLinesOf,
  diagnosticRangesOf,
  segmentsWithDiagnosticsOf,
} from '../../../../src/editor/modules/editorText/diagnostics.ts'

void describe('diagnosticRangesOf', () => {
  void it('covers the token of a diagnostic, from its column to its end column', () => {
    assert.deepEqual(diagnosticRangesOf('abc\ndef\n', [{ message: 'x', line: 1, column: 2, endColumn: 4 }]), [
      { start: 1, end: 3, message: 'x' },
    ])
  })

  void it('covers the whole line of a diagnostic without an end column', () => {
    assert.deepEqual(diagnosticRangesOf('abc\ndef\n', [{ message: 'x', line: 2, column: 1 }]), [
      { start: 4, end: 7, message: 'x' },
    ])
  })

  void it('stops the range at the end of the line', () => {
    assert.deepEqual(diagnosticRangesOf('abc\ndef\n', [{ message: 'x', line: 1, column: 2, endColumn: 99 }]), [
      { start: 1, end: 3, message: 'x' },
    ])
  })

  void it('covers nothing of a line the text does not have', () => {
    assert.deepEqual(diagnosticRangesOf('abc\n', [{ message: 'x', line: 9, column: 1 }]), [])
  })

  void it('covers nothing of a place without a character', () => {
    assert.deepEqual(diagnosticRangesOf('abc\n', [{ message: 'x', line: 1, column: 99 }]), [])
    assert.deepEqual(diagnosticRangesOf('a\n\nb', [{ message: 'x', line: 2, column: 1 }]), [])
  })

  void it('reads the place of a text without a line break at the end', () => {
    assert.deepEqual(diagnosticRangesOf('abc', [{ message: 'x', line: 1, column: 1, endColumn: 4 }]), [
      { start: 0, end: 3, message: 'x' },
    ])
  })
})

void describe('segmentsWithDiagnosticsOf', () => {
  void it('splits the piece of the text at the diagnostic', () => {
    const segments = [{ kind: 'plain', text: 'room add oops' }]
    const pieces = segmentsWithDiagnosticsOf(segments, 'room add oops', [
      { message: 'x', line: 1, column: 10, endColumn: 14 },
    ])

    assert.deepEqual(pieces, [
      { kind: 'plain', text: 'room add ', error: false },
      { kind: 'plain', text: 'oops', error: true, message: 'x' },
    ])
  })

  void it('cuts a diagnostic that spans two pieces of the colors', () => {
    const segments = [
      { kind: 'command', text: 'abc' },
      { kind: 'string', text: 'def' },
    ]
    const pieces = segmentsWithDiagnosticsOf(segments, 'abcdef', [{ message: 'x', line: 1, column: 2, endColumn: 6 }])

    assert.deepEqual(pieces, [
      { kind: 'command', text: 'a', error: false },
      { kind: 'command', text: 'bc', error: true, message: 'x' },
      { kind: 'string', text: 'de', error: true, message: 'x' },
      { kind: 'string', text: 'f', error: false },
    ])
  })

  void it('keeps the pieces as they are without a diagnostic', () => {
    const segments = [
      { kind: 'command', text: 'abc' },
      { kind: 'string', text: 'def' },
    ]
    const pieces = segmentsWithDiagnosticsOf(segments, 'abcdef', [])

    assert.deepEqual(pieces, [
      { kind: 'command', text: 'abc', error: false },
      { kind: 'string', text: 'def', error: false },
    ])
  })

  void it('covers the text of the pieces without a gap, with or without a diagnostic', () => {
    const text = 'define room {\n  floor arx wall.jpg\n}'
    const segments = [{ kind: 'plain', text }]
    const pieces = segmentsWithDiagnosticsOf(segments, text, [{ message: 'x', line: 2, column: 3, endColumn: 8 }])

    assert.equal(
      pieces
        .map((piece) => {
          return piece.text
        })
        .join(''),
      text,
    )
    assert.ok(
      pieces.some((piece) => {
        return piece.error
      }),
    )
  })
})

void describe('diagnosticLinesOf', () => {
  void it('reads the lines without a duplicate, in order', () => {
    assert.deepEqual(
      diagnosticLinesOf([
        { message: 'a', line: 3, column: 1 },
        { message: 'b', line: 1, column: 2 },
        { message: 'c', line: 3, column: 5 },
      ]),
      [1, 3],
    )
  })
})
