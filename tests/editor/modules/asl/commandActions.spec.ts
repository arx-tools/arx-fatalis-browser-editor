import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { aslCompletionsOf } from '../../../../src/editor/modules/asl/commandActions.ts'
import {
  commandOperandValuesOf,
  commandSubcommandsOf,
  commandSummaryOf,
  normalizeCommandOf,
} from '../../../../src/editor/modules/asl/commandDocs.ts'

/**
 * The labels of the choices of a completion.
 *
 * @param text The text of the script.
 * @param offset The offset of the caret.
 *
 * @returns The labels, in order.
 */
function labelsOf(text: string, offset: number): string[] {
  const result = aslCompletionsOf(text, offset)

  return (result?.options ?? []).map((choice) => {
    return choice.label
  })
}

void describe('commandDocs', () => {
  void it('reads the summary of a command with its canonical form', () => {
    assert.equal(normalizeCommandOf('SET_SHOP'), 'setshop')
    assert.match(commandSummaryOf('setshop') ?? '', /Whether the entity's inventory functions as a/u)
    assert.match(commandSummaryOf('setshop') ?? '', /items can only be taken out for gold/u)
    assert.match(commandSummaryOf('setshop') ?? '', /Script:shopmultiply/u)
    assert.match(commandSummaryOf('setshop') ?? '', /Script:shopcategory/u)
    assert.match(commandSummaryOf('setshop') ?? '', /SHOP_MULTIPLY/u)
    assert.match(commandSummaryOf('setshop') ?? '', /SHOP_CATEGORY/u)
    assert.equal(commandSummaryOf('setinteractivity') !== undefined, true)
    assert.deepEqual(commandSubcommandsOf('inventory'), [
      'add',
      'addmulti',
      'addfromscene',
      'playeradd',
      'playeraddmulti',
      'playeraddfromscene',
      'create',
      'destroy',
      'open',
      'close',
      'skin',
    ])
  })

  void it('reads the fixed values of an operand', () => {
    assert.deepEqual(commandOperandValuesOf('setshop', 0), ['yes', 'no'])
    assert.equal(commandOperandValuesOf('setevent', 0), undefined)
    assert.deepEqual(commandOperandValuesOf('setevent', 1), ['yes', 'no'])
    assert.equal(commandOperandValuesOf('set', 0), undefined)
  })
})

void describe('aslCompletionsOf', () => {
  void it('offers the commands at the start of a statement, following the typed underscore', () => {
    assert.deepEqual(labelsOf('SET_SH', 6), ['SET_SHADOW', 'SET_SHIELD', 'SET_SHOP'])
  })

  void it('filters the commands by the typed letters', () => {
    assert.deepEqual(labelsOf('SETSCA', 6), ['SETSCALE'])
  })

  void it('adapts the offered command to the underscores and the case of the typed word', () => {
    const lower = labelsOf('set_s', 5)
    const upper = labelsOf('SET_S', 5)
    const starts = labelsOf('set_', 4)

    assert.ok(lower.includes('set_shop'))
    assert.ok(lower.includes('set_scale'))
    assert.ok(lower.includes('set_speed'))
    assert.ok(upper.includes('SET_SHOP'))
    assert.ok(starts.includes('set_shop'))
    assert.ok(
      starts.every((label) => {
        return label.startsWith('set_')
      }),
    )
  })

  void it('offers the commands after a label mark and its name', () => {
    const labels = labelsOf('>>done ', 7)

    assert.ok(labels.includes('SETSHOP'))
  })

  void it('does not offer the commands inside the name of a label', () => {
    assert.deepEqual(labelsOf('>>don', 5), [])
  })

  void it('offers the values of a boolean command, following the case of the typed word', () => {
    assert.deepEqual(labelsOf('SET_SHOP ', 9), ['YES', 'NO'])
    assert.deepEqual(labelsOf('SET_SHOP y', 10), ['yes'])
    assert.deepEqual(labelsOf('SET_SHOP Y', 10), ['YES'])
    assert.deepEqual(labelsOf('SET_SHOP N', 10), ['NO'])
  })

  void it('offers the values of the operand from the position of the command and its flags', () => {
    assert.deepEqual(labelsOf('SETEVENT ON_DIE ', 16), ['YES', 'NO'])
    assert.deepEqual(labelsOf('SETEVENT ', 9), [])
    assert.deepEqual(labelsOf('OBJECTHIDE -m target ', 21), ['YES', 'NO'])
    assert.deepEqual(labelsOf('CINEMASCOPE -s ', 16), ['YES', 'NO'])
  })

  void it('offers the subcommands of inventory and filters them by the prefix', () => {
    const labels = labelsOf('INVENTORY ', 10)

    assert.ok(labels.includes('ADD'))
    assert.ok(labels.includes('SKIN'))
    assert.deepEqual(labelsOf('INVENTORY op', 12), ['open'])
    assert.deepEqual(labelsOf('INVENTORY OP', 12), ['OPEN'])
  })

  void it('keeps the exact command and fixed value match in the list', () => {
    assert.ok(labelsOf('SET', 3).includes('SET'))
    assert.ok(labelsOf('set', 3).includes('set'))
    assert.deepEqual(labelsOf('SET_SHOP yes', 12), ['yes'])
    assert.deepEqual(labelsOf('INVENTORY open', 14), ['open'])
  })

  void it('does not complete inside a comment', () => {
    assert.deepEqual(labelsOf('// SET_SHOP ', 12), [])
  })
})
