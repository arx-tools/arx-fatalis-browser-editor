import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { systemVariableOf, systemVariableTypeOf } from '../../../../src/editor/modules/asl/systemVariables.ts'

void describe('systemVariableOf', () => {
  void it('reads the numbered event parameters', () => {
    assert.deepEqual(systemVariableOf('$PARAM1'), {
      type: 'string',
      description: '1st parameter that the event handler receives.',
    })
    assert.deepEqual(systemVariableOf('&param2'), {
      type: 'number',
      description: '2nd parameter that the event handler receives.',
    })
    assert.deepEqual(systemVariableOf('#param4'), {
      type: 'int',
      description: '4th parameter that the event handler receives.',
    })
  })

  void it('reads the known variables of the wiki table', () => {
    assert.deepEqual(systemVariableOf('#timer1'), {
      type: 'int',
      description:
        'Elapsed time in milliseconds since the last starttimer timer1 call (or 0 if the stopwatch is stopped).',
    })
    assert.equal(systemVariableOf('amount')?.type, 'number')
    assert.equal(systemVariableOf('me')?.description, 'ID of the caller.')
  })

  void it('reads the variables whose name carries a suffix', () => {
    assert.equal(systemVariableOf('player_attribute_strength')?.description, 'Player attribute, including modifiers.')
    assert.equal(systemVariableOf('myspell_fireball')?.type, 'int')
    assert.equal(
      systemVariableOf('spelllevel_fireball')?.description,
      'The caster level of the given spell or -1 if the spell does not exist.',
    )
    assert.equal(
      systemVariableOf('rnd_2')?.description,
      '^RND_<amount> generates a random number at runtime between 0 (inclusive) and <amount> (exclusive). When assigned to an integer variable, the generated decimal number is truncated to a whole number. For example, ^RND_2 can generate the integers 0 and 1, and ^RND_10 can generate 0, 1, 2, ..., 8, and 9. ^RND_0 is forbidden: it causes an infinite loop in all Arx Fatalis versions and in Arx Libertatis versions before 1.3.',
    )
  })

  void it('reads the type of an unknown name from its sign', () => {
    assert.equal(systemVariableOf('unknown'), undefined)
    assert.equal(systemVariableTypeOf('$unknown'), 'string')
    assert.equal(systemVariableTypeOf('&unknown'), 'number')
    assert.equal(systemVariableTypeOf('#unknown'), 'int')
    assert.equal(systemVariableTypeOf('unknown'), undefined)
  })
})
