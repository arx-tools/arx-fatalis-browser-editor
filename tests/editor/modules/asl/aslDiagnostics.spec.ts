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

  void it('marks an unknown command', () => {
    assert.deepEqual(aslDiagnosticsOf('ON INIT {\n  SATANGULAR ON\n}\n'), [
      {
        severity: 'error',
        line: 2,
        column: 3,
        endColumn: 13,
        message: 'Unknown command "SATANGULAR".',
      },
    ])
  })

  void it('marks only the unknown token of a command split by a space', () => {
    assert.deepEqual(aslDiagnosticsOf('ON INIT {\n  ACC EPT\n}\n'), [
      {
        severity: 'error',
        line: 2,
        column: 3,
        endColumn: 6,
        message: 'Unknown command "ACC".',
      },
    ])
  })

  void it('does not mark the known commands, labels, comments or NUL-only lines', () => {
    assert.deepEqual(aslDiagnosticsOf('>>label\n// ACC EPT\nON INIT {\n  IF (x) ACCEPT\n}\n\0'), [])
  })

  void it('accepts the parentheses and the braceless IF of the engine', () => {
    assert.deepEqual(
      aslDiagnosticsOf('ON INIT {\n  IF( #x == 1 )\n    ACCEPT\n  IF ( #y == 2 ){\n    ACCEPT\n  }\n}\n'),
      [],
    )
  })

  void it('marks an event name with an opening brace but without a space', () => {
    assert.deepEqual(aslDiagnosticsOf('ON INIT{\n  ACCEPT\n}\n'), [
      {
        severity: 'error',
        line: 1,
        column: 4,
        endColumn: 8,
        message: 'The event name and the opening brace need a space between them.',
      },
    ])
  })

  void it('accepts the opening brace of an event on the next line', () => {
    assert.deepEqual(aslDiagnosticsOf('ON INIT\n{\n  ACCEPT\n}\n'), [])
  })

  void it('marks an event without an opening brace', () => {
    assert.deepEqual(aslDiagnosticsOf('ON INIT\n  ACCEPT\n'), [
      {
        severity: 'error',
        line: 1,
        column: 4,
        endColumn: 8,
        message: 'Missing opening "{" after the event.',
      },
    ])
  })

  void it('marks a missing closing brace', () => {
    assert.deepEqual(aslDiagnosticsOf('ON INIT {\n  ACCEPT\n'), [
      {
        severity: 'error',
        line: 1,
        column: 9,
        endColumn: 10,
        message: 'Missing closing "}".',
      },
    ])
  })

  void it('marks a missing closing parenthesis', () => {
    assert.deepEqual(aslDiagnosticsOf('ON INIT {\n  IF ( #x == 1\n    ACCEPT\n}\n'), [
      {
        severity: 'error',
        line: 2,
        column: 6,
        endColumn: 7,
        message: 'Missing closing ")". The Arx engine treats parentheses as whitespace, so it can handle this.',
      },
    ])
  })

  void it('marks a zero maximum of the random variable', () => {
    assert.deepEqual(aslDiagnosticsOf('SET #x ^RND_0\n'), [
      {
        severity: 'error',
        line: 1,
        column: 8,
        endColumn: 14,
        message:
          'The maximum of "^RND_0" must be greater than zero. A zero maximum causes an infinite loop in all Arx Fatalis versions and in Arx Libertatis versions before 1.3; the smallest valid integer maximum is ^rnd_1.',
      },
    ])
  })

  void it('marks a zero maximum of the random variable inside an interpolation', () => {
    assert.deepEqual(aslDiagnosticsOf('HEROSAY "~^rnd_0~"\n'), [
      {
        severity: 'error',
        line: 1,
        column: 11,
        endColumn: 17,
        message:
          'The maximum of "^rnd_0" must be greater than zero. A zero maximum causes an infinite loop in all Arx Fatalis versions and in Arx Libertatis versions before 1.3; the smallest valid integer maximum is ^rnd_1.',
      },
    ])
  })

  void it('accepts the positive maximums of the random variable', () => {
    assert.deepEqual(aslDiagnosticsOf('SET #x ^RND_1\nSET #y ^rnd_2\nSET @z ^rnd_0.5\n'), [])
  })

  void it('does not count the brackets in comments or strings', () => {
    assert.deepEqual(aslDiagnosticsOf('ON INIT {\n  // ( {\n  SET #x "{("\n  ACCEPT\n}\n'), [])
  })

  void it('marks a decimal value assigned to an integer variable', () => {
    assert.deepEqual(aslDiagnosticsOf('SET §ez_egy_int 3.2\n'), [
      {
        severity: 'error',
        line: 1,
        column: 17,
        endColumn: 20,
        message: 'The integer variable "§ez_egy_int" truncates the decimal value "3.2".',
      },
    ])
  })

  void it('accepts an integer value and a decimal value for a number variable', () => {
    assert.deepEqual(
      aslDiagnosticsOf('SET §ez_egy_int 3\nSET @ez_egy_float 3.2\nSET #global_int 3\nSET &global_float 4.5\n'),
      [],
    )
  })

  void it('marks a decimal value assigned by an inline SET', () => {
    assert.deepEqual(aslDiagnosticsOf('IF (§x == 1) SET §y 3.2\n'), [
      {
        severity: 'error',
        line: 1,
        column: 21,
        endColumn: 24,
        message: 'The integer variable "§y" truncates the decimal value "3.2".',
      },
    ])
  })
})
