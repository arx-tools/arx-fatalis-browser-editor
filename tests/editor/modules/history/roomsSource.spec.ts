import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createRoomsSourceRecord, editPointOf } from '../../../../src/editor/modules/history/records/roomsSource.ts'
import { HISTORY_RECORD_VERSION } from '../../../../src/editor/modules/history/records/types.ts'

void describe('createRoomsSourceRecord', () => {
  void it('keeps the two sources and the caret of the step', () => {
    assert.deepEqual(createRoomsSourceRecord('a\n', 'a\nb\n', 3), {
      version: HISTORY_RECORD_VERSION,
      kind: 'roomsSource',
      from: 'a\n',
      to: 'a\nb\n',
      cursor: 3,
    })
  })
})

void describe('editPointOf', () => {
  void it('reads the start of an appended text', () => {
    assert.equal(editPointOf('a\n', 'a\nb\n'), 2)
  })

  void it('reads the first character the two sources differ at', () => {
    assert.equal(editPointOf('room add 100 100 100', 'room add 200 100 100'), 9)
    assert.equal(editPointOf('abc', 'xbc'), 0)
  })

  void it('reads the end of the shorter source when one starts with the other', () => {
    assert.equal(editPointOf('abc', 'abcd'), 3)
    assert.equal(editPointOf('abcd', 'abc'), 3)
  })

  void it('reads the end of the same source', () => {
    assert.equal(editPointOf('abc', 'abc'), 3)
    assert.equal(editPointOf('', ''), 0)
  })
})
