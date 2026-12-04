import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { aslLinesOf, aslTokensOf, type AslToken } from '../../../../src/editor/modules/asl/tokens.ts'

/**
 * Reads the tokens of a line without the plain ones.
 *
 * @param line The line to read.
 *
 * @returns The tokens that carry a color, in order.
 */
function colouredOf(line: string): AslToken[] {
  return aslTokensOf(line).filter((token) => {
    return token.kind !== 'plain'
  })
}

/**
 * Reads the text of the tokens of a line.
 *
 * @param line The line to read.
 *
 * @returns The text of the line the viewer renders.
 */
function textOf(line: string): string {
  return aslTokensOf(line)
    .map((token) => {
      return token.text
    })
    .join('')
}

void describe('aslTokensOf', () => {
  void it('keeps the line character for character', () => {
    const line = '  SET #lever 0   // the lever'

    assert.equal(textOf(line), line)
    assert.equal(textOf(''), '')
    assert.equal(textOf(' '.repeat(3)), ' '.repeat(3))
  })

  void it('colors the commands, whatever their case and underscores', () => {
    assert.deepEqual(colouredOf('PLAYANIM'), [{ kind: 'command', text: 'PLAYANIM' }])
    assert.deepEqual(colouredOf('playanim'), [{ kind: 'command', text: 'playanim' }])
    assert.deepEqual(colouredOf('Play_Anim'), [{ kind: 'command', text: 'Play_Anim' }])
  })

  void it('colors a timer command by its prefix', () => {
    assert.deepEqual(colouredOf('TIMERflash'), [{ kind: 'command', text: 'TIMERflash' }])
  })

  void it('colors the flow words apart from the commands', () => {
    assert.equal(colouredOf('IF')[0]?.kind, 'flow')
    assert.equal(colouredOf('return')[0]?.kind, 'flow')
    // the commands list holds `if` too, but the flow color wins
    assert.equal(colouredOf('if')[0]?.kind, 'flow')
  })

  void it('colors the event of an ON block, and the ON itself', () => {
    assert.deepEqual(colouredOf('ON INIT {'), [
      { kind: 'event', text: 'ON' },
      { kind: 'event', text: 'INIT' },
      { kind: 'punctuation', text: '{' },
    ])
  })

  void it('colors the variables with their sigils, the entity ones included', () => {
    assert.deepEqual(colouredOf('SET §player_enemy_send 0'), [
      { kind: 'command', text: 'SET' },
      { kind: 'variable', text: '§player_enemy_send' },
      { kind: 'number', text: '0' },
    ])
    assert.deepEqual(colouredOf('SET £voice ""'), [
      { kind: 'command', text: 'SET' },
      { kind: 'variable', text: '£voice' },
      { kind: 'string', text: '""' },
    ])
    assert.equal(colouredOf('^#param1')[0]?.kind, 'variable')
    assert.equal(colouredOf('#goblinhit')[0]?.kind, 'variable')
  })

  void it('colors a label, and the goto that jumps to it', () => {
    assert.deepEqual(colouredOf('>>TRAMPLE_ATTACK'), [
      { kind: 'punctuation', text: '>>' },
      { kind: 'label', text: 'TRAMPLE_ATTACK' },
    ])
    // the label after the goto stays a plain word: the grammar colors it apart, the viewer does not
    assert.deepEqual(colouredOf('GOTO TRAMPLE_ATTACK'), [{ kind: 'command', text: 'GOTO' }])
  })

  void it('colors the comparison operators, the numbers and the flags', () => {
    assert.deepEqual(colouredOf('IF (#goblinhit == 1) {'), [
      { kind: 'flow', text: 'IF' },
      { kind: 'punctuation', text: '(' },
      { kind: 'variable', text: '#goblinhit' },
      { kind: 'operator', text: '==' },
      { kind: 'number', text: '1' },
      { kind: 'punctuation', text: ')' },
      { kind: 'punctuation', text: '{' },
    ])
    assert.deepEqual(colouredOf('SPELLCAST -smdf 20000 1.5'), [
      { kind: 'command', text: 'SPELLCAST' },
      { kind: 'flag', text: '-smdf' },
      { kind: 'number', text: '20000' },
      { kind: 'number', text: '1.5' },
    ])
  })

  void it('cuts the comment at the rest of the line', () => {
    // the `M-#voice` of the game's scripts is a word with a sigil inside: the extension reads it as a plain word too
    assert.deepEqual(colouredOf('SET M-#voice ""     //possible combo are _vb _vc'), [
      { kind: 'command', text: 'SET' },
      { kind: 'string', text: '""' },
      { kind: 'comment', text: '//possible combo are _vb _vc' },
    ])
  })

  void it('colors a bare interpolation, and keeps a string with one whole', () => {
    assert.deepEqual(colouredOf('SAY "hello ~name~"'), [
      { kind: 'command', text: 'SAY' },
      { kind: 'string', text: '"hello ~name~"' },
    ])
    assert.deepEqual(colouredOf('SET #name ~player_name~'), [
      { kind: 'command', text: 'SET' },
      { kind: 'variable', text: '#name' },
      { kind: 'interpolation', text: '~player_name~' },
    ])
  })
})

void describe('aslLinesOf', () => {
  void it('reads the lines the way the file counts them', () => {
    const text = 'ON INIT {\r\n RETURN\r\n}\r\n'
    const lines = aslLinesOf(text)

    // the break of the last line does not open a line of its own
    assert.equal(lines.length, 3)
    assert.equal(colouredOf('ON INIT {').length, 3)
    assert.equal(
      lines[0]
        ?.map((token) => {
          return token.text
        })
        .join(''),
      'ON INIT {',
    )
  })

  void it('gives no line for an empty text', () => {
    assert.deepEqual(aslLinesOf(''), [])
  })
})
