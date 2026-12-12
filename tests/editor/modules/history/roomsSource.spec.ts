import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  appliedChangeOf,
  changeOfSources,
  changedSourceOf,
  createRoomsSourceRecord,
  editPointOf,
  isChangeOfSource,
  revertedChangeOf,
  type RoomsSourceChange,
} from '../../../../src/editor/modules/history/records/roomsSource.ts'
import { HISTORY_RECORD_VERSION, type HistoryRecord } from '../../../../src/editor/modules/history/records/types.ts'
import {
  clearRoomsSourceApplier,
  roomsSourceCommandOf,
  setRoomsSourceApplier,
} from '../../../../src/editor/modules/roomsDsl/sourceHistory.ts'

void describe('createRoomsSourceRecord', () => {
  void it('keeps the change of the two sources and the caret of the step', () => {
    assert.deepEqual(createRoomsSourceRecord('a\n', 'a\nb\n', 3), {
      version: HISTORY_RECORD_VERSION,
      kind: 'roomsSource',
      at: 2,
      removed: '',
      inserted: 'b\n',
      cursor: 3,
    })
  })

  void it('keeps the change of a replaced word, and not the two texts', () => {
    const from = `${'x'.repeat(5000)}\nroom add 100 100 100\n`
    const to = `${'x'.repeat(5000)}\nroom add 200 100 100\n`
    const record = createRoomsSourceRecord(from, to, 5040)

    assert.equal(record.at, 5010)
    assert.equal(record.removed, '1')
    assert.equal(record.inserted, '2')
    assert.equal(record.cursor, 5040)
  })
})

void describe('editPointOf', () => {
  void it('reads the first character the two sources differ at', () => {
    assert.equal(editPointOf('room add 100 100 100', 'room add 200 100 100'), 9)
    assert.equal(editPointOf('abc', 'abcd'), 3)
    assert.equal(editPointOf('abc', 'abc'), 3)
  })
})

void describe('changeOfSources', () => {
  void it('leaves the shared start and end out of the change', () => {
    assert.deepEqual(changeOfSources('abc def', 'abc xyz def'), { at: 4, removed: '', inserted: 'xyz ' })
    assert.deepEqual(changeOfSources('abc xyz def', 'abc def'), { at: 4, removed: 'xyz ', inserted: '' })
  })

  void it('does not let the two ends overlap', () => {
    assert.deepEqual(changeOfSources('aaa', 'aa'), { at: 2, removed: 'a', inserted: '' })
    assert.deepEqual(changeOfSources('aa', 'aaa'), { at: 2, removed: '', inserted: 'a' })
  })

  void it('has no change for the same source', () => {
    assert.deepEqual(changeOfSources('abc', 'abc'), { at: 3, removed: '', inserted: '' })
  })
})

void describe('changedSourceOf', () => {
  void it('applies a change to a text', () => {
    assert.equal(changedSourceOf('a\n', { at: 2, removed: '', inserted: 'b\n' }), 'a\nb\n')
    assert.equal(changedSourceOf('a\nb\n', { at: 2, removed: 'b\n', inserted: '' }), 'a\n')
  })

  void it('tells whether a text stands on the state the change goes from', () => {
    assert.equal(isChangeOfSource('a\n', { at: 2, removed: '', inserted: 'b\n' }), true)
    assert.equal(isChangeOfSource('a\n', { at: 2, removed: 'c', inserted: 'b\n' }), false)
    assert.equal(isChangeOfSource('a\n', { at: 9, removed: '', inserted: 'b\n' }), false)
  })
})

void describe('roomsSourceCommandOf', () => {
  void it('builds a step that applies and takes back a stored record', () => {
    const source = 'define room {\n  floor arx a.jpg\n}\n'
    const edited = source.replace('a.jpg', 'b.jpg')
    const record = createRoomsSourceRecord(source, edited, edited.length)
    // the record goes through the storage as JSON, the way a reload reads it back
    const stored = structuredClone(record)
    const command = roomsSourceCommandOf(stored)

    assert.notEqual(command, undefined)
    assert.equal(command?.metadata, true)

    let text = source
    const applied = appliedChangeOf(stored)
    const reverted = revertedChangeOf(stored)

    assert.notEqual(applied, undefined)
    assert.notEqual(reverted, undefined)
    function applier(change: RoomsSourceChange): void {
      text = changedSourceOf(text, change)
    }

    setRoomsSourceApplier(applier)

    command?.apply()
    assert.equal(text, edited)

    command?.revert()
    assert.equal(text, source)

    clearRoomsSourceApplier(applier)
  })

  void it('does not take a record of another shape', () => {
    const oldShape = { version: 1, kind: 'roomsSource', from: 'a', to: 'b', cursor: 1 } as unknown as HistoryRecord

    assert.equal(roomsSourceCommandOf(oldShape), undefined)
    assert.equal(roomsSourceCommandOf({ version: 1, kind: 'deleteFaces', faces: [] }), undefined)
  })
})
