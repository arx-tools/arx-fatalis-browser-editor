import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { diagnosticRangesOf } from '../../../../src/editor/modules/editorText/diagnostics.ts'

void describe('diagnosticRangesOf', () => {
  void it('covers the token of a diagnostic, from its column to its end column', () => {
    assert.deepEqual(
      diagnosticRangesOf('abc\ndef\n', [{ message: 'x', severity: 'error', line: 1, column: 2, endColumn: 4 }]),
      [{ start: 1, end: 3, message: 'x', severity: 'error' }],
    )
  })

  void it('covers the whole line of a diagnostic without an end column', () => {
    assert.deepEqual(diagnosticRangesOf('abc\ndef\n', [{ message: 'x', severity: 'error', line: 2, column: 1 }]), [
      { start: 4, end: 7, message: 'x', severity: 'error' },
    ])
  })

  void it('stops the range at the end of the line', () => {
    assert.deepEqual(
      diagnosticRangesOf('abc\ndef\n', [{ message: 'x', severity: 'error', line: 1, column: 2, endColumn: 99 }]),
      [{ start: 1, end: 3, message: 'x', severity: 'error' }],
    )
  })

  void it('covers nothing of a line the text does not have', () => {
    assert.deepEqual(diagnosticRangesOf('abc\n', [{ message: 'x', severity: 'error', line: 9, column: 1 }]), [])
  })

  void it('covers nothing of a place without a character', () => {
    assert.deepEqual(diagnosticRangesOf('abc\n', [{ message: 'x', severity: 'error', line: 1, column: 99 }]), [])
    assert.deepEqual(diagnosticRangesOf('a\n\nb', [{ message: 'x', severity: 'error', line: 2, column: 1 }]), [])
  })

  void it('reads the place of a text without a line break at the end', () => {
    assert.deepEqual(
      diagnosticRangesOf('abc', [{ message: 'x', severity: 'error', line: 1, column: 1, endColumn: 4 }]),
      [{ start: 0, end: 3, message: 'x', severity: 'error' }],
    )
  })

  void it('keeps the severity of the problem', () => {
    assert.deepEqual(
      diagnosticRangesOf('abc\n', [{ message: 'x', severity: 'warning', line: 1, column: 1, endColumn: 4 }]),
      [{ start: 0, end: 3, message: 'x', severity: 'warning' }],
    )
  })
})
