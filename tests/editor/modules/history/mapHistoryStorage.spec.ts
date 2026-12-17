import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createDeleteFacesRecord } from '../../../../src/editor/modules/history/records/faces.ts'
import { createRoomsSourceRecord } from '../../../../src/editor/modules/history/records/roomsSource.ts'
import {
  dropStoredHistory,
  readStoredHistory,
  storedHistoryJsonOf,
  storedHistoryOfValue,
  withoutRoomsSourceSteps,
  writeStoredHistory,
} from '../../../../src/editor/modules/history/mapHistoryStorage.ts'
import {
  clearPersistenceProblems,
  persistenceProblems,
} from '../../../../src/editor/modules/persistedRef/persistenceProblems.ts'
import type { StorageLike } from '../../../../src/editor/modules/persistedRef/storage.ts'

/**
 * A storage of the test: the three calls the module uses, over a map.
 */
type FakeStorage = StorageLike & {
  /**
   * The values it holds.
   */
  readonly values: Map<string, string>
}

/**
 * Builds a storage of the test.
 *
 * @returns The empty storage.
 */
function fakeStorage(): FakeStorage {
  const values = new Map<string, string>()

  return {
    values,
    getItem: (key: string): string | null => {
      return values.get(key) ?? null
    },
    setItem: (key: string, value: string): void => {
      values.set(key, value)
    },
    removeItem: (key: string): void => {
      values.delete(key)
    },
  }
}

/**
 * Builds the step of the test.
 *
 * @param face The face it takes out.
 *
 * @returns A step that only takes that face away.
 */
function recordOf(face: number): ReturnType<typeof createDeleteFacesRecord> {
  return createDeleteFacesRecord([face])
}

void describe('mapHistoryStorage', () => {
  void it('writes and reads the steps of a map', () => {
    const storage = fakeStorage()

    writeStoredHistory(
      'arx:8',
      { fingerprint: 'abcd1234:10', records: [recordOf(3), recordOf(7)], position: 2 },
      storage,
    )

    assert.deepEqual(readStoredHistory('arx:8', storage), {
      fingerprint: 'abcd1234:10',
      records: [recordOf(3), recordOf(7)],
      position: 2,
    })
  })

  void it('keeps the steps taken back, and the position of the line', () => {
    // two steps, the second one taken back: the reload has to bring the redo too
    const storage = fakeStorage()

    writeStoredHistory('arx:8', { fingerprint: 'aaaa:1', records: [recordOf(3), recordOf(7)], position: 1 }, storage)

    assert.deepEqual(readStoredHistory('arx:8', storage), {
      fingerprint: 'aaaa:1',
      records: [recordOf(3), recordOf(7)],
      position: 1,
    })
  })

  void it('keeps a line of steps that is entirely taken back', () => {
    // every step is undone: the level is the one of its files, but the redo of the author is still theirs
    const storage = fakeStorage()

    writeStoredHistory('arx:8', { fingerprint: 'aaaa:1', records: [recordOf(3)], position: 0 }, storage)

    assert.deepEqual(readStoredHistory('arx:8', storage), {
      fingerprint: 'aaaa:1',
      records: [recordOf(3)],
      position: 0,
    })
  })

  void it('keeps every map under its own key', () => {
    const storage = fakeStorage()

    writeStoredHistory('arx:8', { fingerprint: 'aaaa:1', records: [recordOf(1)], position: 1 }, storage)
    writeStoredHistory('arx:2', { fingerprint: 'bbbb:1', records: [recordOf(2)], position: 1 }, storage)

    const read = readStoredHistory('arx:8', storage)

    assert.equal(read?.records[0]?.kind, 'deleteFaces')
    assert.equal(storage.values.has('mapHistory:arx:8'), true)
    assert.equal(storage.values.has('mapHistory:arx:2'), true)
  })

  void it('takes the steps of the .rooms source out and keeps the position of the other steps', () => {
    const history = {
      fingerprint: 'aaaa:1',
      records: [
        recordOf(1),
        createRoomsSourceRecord('a\n', 'a\nb\n', 3),
        recordOf(2),
        createRoomsSourceRecord('a\nb\n', 'a\nb\nc\n', 5),
      ],
      position: 3,
    }

    assert.deepEqual(withoutRoomsSourceSteps(history), {
      fingerprint: 'aaaa:1',
      records: [recordOf(1), recordOf(2)],
      position: 2,
    })
  })

  void it('reads nothing for a map that was not written', () => {
    assert.equal(readStoredHistory('arx:8', fakeStorage()), undefined)
  })

  void it('forgets a map when its steps are gone', () => {
    const storage = fakeStorage()

    writeStoredHistory('arx:8', { fingerprint: 'aaaa:1', records: [recordOf(1)], position: 1 }, storage)
    writeStoredHistory('arx:8', { fingerprint: 'aaaa:1', records: [], position: 0 }, storage)

    assert.equal(readStoredHistory('arx:8', storage), undefined)
    assert.equal(storage.values.has('mapHistory:arx:8'), false)
  })

  void it('drops a map on request', () => {
    const storage = fakeStorage()

    writeStoredHistory('arx:8', { fingerprint: 'aaaa:1', records: [recordOf(1)], position: 1 }, storage)
    dropStoredHistory('arx:8', storage)

    assert.equal(readStoredHistory('arx:8', storage), undefined)
  })

  void it('reads the value of the version before the position as a line applied to its end', () => {
    // the older build kept only the steps on the level: all of them are applied
    const storage = fakeStorage()

    storage.setItem('mapHistory:arx:8', JSON.stringify({ version: 1, fingerprint: 'aaaa:1', records: [recordOf(1)] }))

    assert.deepEqual(readStoredHistory('arx:8', storage), {
      fingerprint: 'aaaa:1',
      records: [recordOf(1)],
      position: 1,
    })
  })

  void it('drops a value another build wrote', () => {
    // a value of another version says nothing about this level: it is dropped instead of being guessed at
    const storage = fakeStorage()

    storage.setItem('mapHistory:arx:8', JSON.stringify({ version: 99, fingerprint: 'aaaa:1', records: [] }))

    assert.equal(readStoredHistory('arx:8', storage), undefined)
    assert.equal(storage.values.has('mapHistory:arx:8'), false)
  })

  void it('drops a broken value', () => {
    const storage = fakeStorage()

    storage.setItem('mapHistory:arx:8', 'not json')

    assert.equal(readStoredHistory('arx:8', storage), undefined)
    assert.equal(storage.values.has('mapHistory:arx:8'), false)
  })

  void it('keeps the last maps and drops the oldest', () => {
    const storage = fakeStorage()

    for (let level = 1; level <= 9; level++) {
      writeStoredHistory(
        `arx:${String(level)}`,
        { fingerprint: `aaaa:${String(level)}`, records: [recordOf(level)], position: 1 },
        storage,
      )
    }

    const stored = storage.values
      .keys()
      .filter((key) => {
        return key.startsWith('mapHistory:arx:')
      })
      .toArray()

    assert.equal(readStoredHistory('arx:1', storage), undefined)
    assert.notEqual(readStoredHistory('arx:9', storage), undefined)
    assert.equal(stored.length, 8)
  })

  void it('says so when the storage refuses the write', () => {
    const storage = fakeStorage()

    clearPersistenceProblems()

    storage.setItem = (): void => {
      throw new Error('blocked')
    }

    writeStoredHistory('arx:8', { fingerprint: 'aaaa:1', records: [recordOf(1)], position: 1 }, storage)

    assert.deepEqual(
      persistenceProblems.value.map((problem) => {
        return [problem.key, problem.target]
      }),
      [['mapHistory', 'localStorage']],
    )
  })
})

void describe('storedHistoryJsonOf', () => {
  void it('writes the steps in the shape the storage and the history file of an archive share', () => {
    const record = createDeleteFacesRecord([1, 2])

    assert.deepEqual(storedHistoryJsonOf({ fingerprint: 'abc:10', records: [record], position: 1 }), {
      version: 2,
      fingerprint: 'abc:10',
      records: [record],
      position: 1,
    })
  })

  void it('copies the list of the steps, so a caller can not change it through the value', () => {
    const record = createDeleteFacesRecord([1])
    const value = storedHistoryJsonOf({ fingerprint: 'abc:10', records: [record], position: 0 })

    assert.notEqual(value.records, undefined)
    assert.deepEqual(value.records, [record])
  })
})

void describe('storedHistoryOfValue', () => {
  void it('reads a value of this build', () => {
    const record = createDeleteFacesRecord([1, 2])

    const stored = storedHistoryOfValue({ version: 2, fingerprint: 'abc:10', records: [record], position: 1 })

    assert.equal(stored?.fingerprint, 'abc:10')
    assert.deepEqual(stored?.records, [record])
    assert.equal(stored?.position, 1)
  })

  void it('takes every step of a value of the older version as applied', () => {
    const record = createDeleteFacesRecord([1])

    assert.equal(storedHistoryOfValue({ version: 1, fingerprint: 'abc:10', records: [record] })?.position, 1)
  })

  void it('keeps the position inside the steps it holds', () => {
    const record = createDeleteFacesRecord([1])

    const high = storedHistoryOfValue({ version: 2, fingerprint: 'abc:10', records: [record], position: 7 })
    const low = storedHistoryOfValue({ version: 2, fingerprint: 'abc:10', records: [record], position: -1 })

    assert.equal(high?.position, 1)
    assert.equal(low?.position, 0)
  })

  void it('reads nothing from a value of another build, or a broken one', () => {
    assert.equal(storedHistoryOfValue({ version: 9, fingerprint: 'abc:10', records: [] }), undefined)
    assert.equal(storedHistoryOfValue({ version: 2, fingerprint: 'abc:10', records: 'a list' }), undefined)
    assert.equal(storedHistoryOfValue(undefined), undefined)
  })
})
