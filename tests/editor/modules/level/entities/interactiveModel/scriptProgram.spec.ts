import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  scriptNodesOf,
  scriptProgramOf,
} from '../../../../../../src/editor/modules/level/entities/interactiveModel/scriptProgram.ts'

void describe('scriptProgramOf', () => {
  void it('compiles the top level, the events and the repeated event blocks into one program', () => {
    const program = scriptProgramOf(
      [
        'TWEAK ALL "top"',
        '>>TOP',
        'ON INIT {',
        '  TWEAK ALL "first"',
        '  >>NESTED',
        '  ACCEPT',
        '}',
        'ON INIT {',
        '  TWEAK ALL "second"',
        '  ACCEPT',
        '}',
      ].join('\n'),
    )

    assert.deepEqual(
      [...program.labels],
      [
        ['top', 1],
        ['nested', 2],
      ],
    )
    assert.deepEqual(program.events.get('init'), { start: 1, end: 3 })
    assert.deepEqual(
      program.instructions.map((instruction) => {
        return instruction.kind
      }),
      ['statement', 'statement', 'statement', 'statement', 'statement'],
    )
  })

  void it('takes labels from the token stream, ignores the comments and strings, and keeps the first duplicate', () => {
    const program = scriptProgramOf(
      ['// >>GHOST', 'SET £text ">>GHOST"', '>>DUP', 'TWEAK ALL "first"', '>>DUP', 'TWEAK ALL "second"', '>>END'].join(
        '\n',
      ),
    )

    assert.equal(program.labels.has('ghost'), false)
    assert.equal(program.labels.get('dup'), 1)
    assert.equal(program.labels.get('end'), program.instructions.length)
  })

  void it('reads a label before the code of its own line and a label inside a block', () => {
    const nodes = scriptNodesOf('>>TOP TWEAK ALL "one"\nON INIT {\n  >>INNER\n  ACCEPT\n}\n')
    const program = scriptProgramOf('>>TOP TWEAK ALL "one"\nON INIT {\n  >>INNER\n  ACCEPT\n}\n')

    assert.deepEqual(nodes[0], { kind: 'label', name: 'top' })
    assert.equal(nodes[1]?.kind, 'statement')
    assert.deepEqual(
      [...program.labels],
      [
        ['top', 0],
        ['inner', 1],
      ],
    )
    assert.deepEqual(program.events.get('init'), { start: 1, end: 2 })
  })

  void it('turns an inline IF and its ELSE into jumps around the branches', () => {
    const program = scriptProgramOf(
      [
        'ON INIT {',
        '  IF (#go == 0) GOTO A',
        '  ELSE GOTO B',
        '  ACCEPT',
        '}',
        '>>A',
        '  TWEAK ALL "a"',
        '  ACCEPT',
        '>>B',
        '  TWEAK ALL "b"',
        '  ACCEPT',
      ].join('\n'),
    )

    assert.deepEqual(program.events.get('init'), { start: 0, end: 5 })
    assert.equal(program.instructions[0]?.kind, 'conditional')
    assert.equal(program.instructions[0]?.falseTarget, 3)
    assert.equal(program.instructions[1]?.kind, 'statement')
    assert.equal(program.instructions[2]?.kind, 'else')
    assert.equal(program.instructions[2]?.skipTarget, 4)
    assert.deepEqual(
      [...program.labels],
      [
        ['a', 5],
        ['b', 7],
      ],
    )
  })
})
