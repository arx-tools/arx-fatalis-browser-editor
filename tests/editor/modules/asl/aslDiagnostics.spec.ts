import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { aslDiagnosticsOf } from '../../../../src/editor/modules/asl/aslDiagnostics.ts'

void describe('aslDiagnosticsOf', () => {
  void it('accepts the letters of ISO 8859-15', () => {
    assert.deepEqual(aslDiagnosticsOf('SET #x "€éŠ"\n'), [])
  })

  void it('marks an unknown character at its line and column', () => {
    const [problem] = aslDiagnosticsOf('SET #x "😀"\nSET #y "¤"\n')

    assert.deepEqual(problem, {
      severity: 'error',
      line: 1,
      column: 9,
      endColumn: 11,
      message: 'The character "😀" is not in ISO 8859-15 and is left out at export.',
    })

    const second = aslDiagnosticsOf('SET #x "😀"\nSET #y "¤"\n')[1]

    assert.equal(second?.line, 2)
    assert.equal(second?.column, 9)
    assert.equal(second?.endColumn, 10)
  })
})
