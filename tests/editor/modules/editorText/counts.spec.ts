import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { groupedNumberTextOf } from '../../../../src/editor/modules/editorText/counts.ts'

void describe('groupedNumberTextOf', () => {
  void it('keeps the counts under ten thousand together', () => {
    assert.equal(groupedNumberTextOf(0), '0')
    assert.equal(groupedNumberTextOf(528), '528')
    assert.equal(groupedNumberTextOf(9999), '9999')
  })

  void it('puts a space between the groups from ten thousand on', () => {
    assert.equal(groupedNumberTextOf(10_000), '10 000')
    assert.equal(groupedNumberTextOf(19_095), '19 095')
    assert.equal(groupedNumberTextOf(190_095), '190 095')
    assert.equal(groupedNumberTextOf(1_234_567), '1 234 567')
  })
})
