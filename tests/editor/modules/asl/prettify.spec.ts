import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { prettifyAslOf } from '../../../../src/editor/modules/asl/prettify.ts'

void describe('prettifyAslOf', () => {
  void it('formats the braces, the tabs, the whitespace and the empty lines', () => {
    const input = 'ON INIT {\n\tSET #a 1   \n\n\n  IF (#a == 1) {\n SET #b 2\n  }\n}\n'
    const expected = 'ON INIT {\n  SET #a 1\n\n  IF (#a == 1) {\n    SET #b 2\n  }\n}\n'

    assert.equal(prettifyAslOf(input), expected)
    assert.equal(prettifyAslOf(expected), expected)
  })

  void it('keeps the strings, the comments and their tabs and braces', () => {
    const input = 'ON INIT {\n\tSPEAK "a\t{ b // c"   // keep\t}\n\t// a { comment\n\tSET #x 1\n}\n'
    const expected = 'ON INIT {\n  SPEAK "a\t{ b // c"   // keep\t}\n  // a { comment\n  SET #x 1\n}\n'

    assert.equal(prettifyAslOf(input), expected)
  })

  void it('keeps the labels, the interpolations and the variable sigils', () => {
    const input = '>>TRAMPLE_ATTACK\nON INIT {\n\tIF (^MYSPELL_SPEED == 1) RETURN\n\tSET §x ~interp~\n\tSET $y 1\n}\n'
    const expected =
      '>>TRAMPLE_ATTACK\nON INIT {\n  IF (^MYSPELL_SPEED == 1) RETURN\n  SET §x ~interp~\n  SET $y 1\n}\n'

    assert.equal(prettifyAslOf(input), expected)
    assert.equal(prettifyAslOf(expected), expected)
  })

  void it('puts a closing brace with an else at the level of the opening line', () => {
    const input = 'ON INIT {\n IF (a) {\n SET #x 1\n } else {\n SET #x 2\n }\n}\n'
    const expected = 'ON INIT {\n  IF (a) {\n    SET #x 1\n  } else {\n    SET #x 2\n  }\n}\n'

    assert.equal(prettifyAslOf(input), expected)
  })

  void it('drops the empty lines at the ends, but keeps the last line end', () => {
    assert.equal(prettifyAslOf('\n\nON INIT {\n SET #x 1\n}\n\n'), 'ON INIT {\n  SET #x 1\n}\n')
    assert.equal(prettifyAslOf('\n\nON INIT {\n SET #x 1\n}'), 'ON INIT {\n  SET #x 1\n}')
    assert.equal(prettifyAslOf(' \n\t\n'), '')
  })

  void it('clears a final line of spaces and NUL', () => {
    assert.equal(prettifyAslOf('ON INIT {\n SET #x 1\n}\n \u{0}'), 'ON INIT {\n  SET #x 1\n}')
    assert.equal(prettifyAslOf('ON INIT {\n SET #x 1\n}\n\t\u{0}'), 'ON INIT {\n  SET #x 1\n}')
  })

  void it('puts one empty line between the event blocks', () => {
    const input = 'ON INIT {\n SET #x 1\n}\nON MAIN {\n SET #x 2\n}\n\n\nON DIE {\n ACCEPT\n}'
    const expected = 'ON INIT {\n  SET #x 1\n}\n\nON MAIN {\n  SET #x 2\n}\n\nON DIE {\n  ACCEPT\n}'

    assert.equal(prettifyAslOf(input), expected)
  })

  void it('leaves a comment before an event block next to it, with the empty line before the comment', () => {
    const input = 'ON INIT {\n SET #x 1\n}\n// next event\nON MAIN {\n SET #x 2\n}'
    const expected = 'ON INIT {\n  SET #x 1\n}\n\n// next event\nON MAIN {\n  SET #x 2\n}'

    assert.equal(prettifyAslOf(input), expected)
  })
})
