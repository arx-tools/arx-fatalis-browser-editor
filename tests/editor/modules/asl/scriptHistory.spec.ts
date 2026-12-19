import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import {
  canRedoOf,
  canUndoOf,
  createScriptHistory,
  createScriptHistoryStore,
  createScriptHistoryWriter,
  redoOf,
  revertHistoryOf,
  scriptHistoryKeyOf,
  stateOf,
  undoOf,
  withScriptState,
} from '../../../../src/editor/modules/asl/scriptHistory.ts'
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

beforeEach(() => {
  clearPersistenceProblems()
})

void describe('withScriptState', () => {
  void it('coalesces a run of typing into one step, and takes it back', () => {
    let history = createScriptHistory('start')

    history = withScriptState(history, 'start a', true)
    history = withScriptState(history, 'start ab', true)
    history = withScriptState(history, 'start abc', true)

    assert.deepEqual(history.states, ['start', 'start abc'])
    const undone = undoOf(history)
    const redone = redoOf(undone)

    assert.equal(stateOf(undone), 'start')
    assert.equal(stateOf(redone), 'start abc')
  })

  void it('starts a new step after a pause and drops the redo side', () => {
    let history = createScriptHistory('start')

    history = withScriptState(history, 'one', true)
    history = withScriptState(history, 'two', false)

    assert.deepEqual(history.states, ['start', 'one', 'two'])

    const undone = undoOf(history)

    assert.equal(canUndoOf(undone), true)
    assert.equal(canRedoOf(undone), true)
    assert.deepEqual(withScriptState(undone, 'other', false).states, ['start', 'one', 'other'])
  })

  void it('does not add a state for the same text', () => {
    const history = createScriptHistory('start')

    assert.equal(withScriptState(history, 'start', false), history)
  })

  void it('keeps the states bounded, and the current one always stays', () => {
    let history = createScriptHistory('0')

    for (let index = 1; index <= 25; index++) {
      history = withScriptState(history, `${index}`, false)
    }

    assert.equal(history.states.length, 20)
    assert.equal(stateOf(history), '25')
    assert.equal(history.states[0], '6')
  })
})

void describe('revertHistoryOf', () => {
  void it('rewinds to the file and keeps the states for the redo', () => {
    let history = createScriptHistory('start')

    history = withScriptState(history, 'one', false)
    history = withScriptState(history, 'two', false)

    const reverted = revertHistoryOf(history, 'start')

    assert.deepEqual(reverted.states, ['start', 'one', 'two'])
    assert.equal(stateOf(reverted), 'start')
    assert.equal(canUndoOf(reverted), false)
    assert.equal(canRedoOf(reverted), true)
    assert.equal(stateOf(redoOf(reverted)), 'one')
  })

  void it('keeps the history when it is already on the file', () => {
    const history = createScriptHistory('start')

    assert.equal(revertHistoryOf(history, 'start'), history)
  })

  void it('puts the file back when the history trimmed it away', () => {
    let history = createScriptHistory('start')

    for (let index = 1; index <= 25; index++) {
      history = withScriptState(history, `${index}`, false)
    }

    const reverted = revertHistoryOf(history, 'start')

    assert.equal(stateOf(reverted), 'start')
    assert.equal(reverted.states[0], 'start')
    assert.equal(canRedoOf(reverted), true)
    assert.equal(stateOf(redoOf(reverted)), '7')
  })

  void it('puts the file before the states when the author stands on the oldest one', () => {
    const reverted = revertHistoryOf(createScriptHistory('old'), 'file')

    assert.deepEqual(reverted.states, ['file', 'old'])
    assert.equal(reverted.index, 0)
    assert.equal(stateOf(redoOf(reverted)), 'old')
  })
})

void describe('scriptHistoryStore', () => {
  void it('writes a history and reads it back', () => {
    const storage = fakeStorage()
    const store = createScriptHistoryStore(storage)
    const key = scriptHistoryKeyOf('1a2b3c4d:3f2a', 'graph/obj3d/interactive/npc/human_base/human_base.asl')
    let history = createScriptHistory('start')

    history = withScriptState(history, 'one', false)
    store.writeOf(key, history)

    assert.deepEqual(store.readOf(key), history)
    store.forgetOf(key)
    assert.equal(store.readOf(key), undefined)
  })

  void it('ignores a stored history that is not one', () => {
    const storage = fakeStorage()
    const store = createScriptHistoryStore(storage)
    const key = 'editedScriptHistory:level:path'

    storage.setItem(key, '{ not a history')
    assert.equal(store.readOf(key), undefined)

    storage.setItem(key, JSON.stringify({ states: ['a'], index: 2 }))
    assert.equal(store.readOf(key), undefined)
  })

  void it('keeps the histories of the session when the storage can not write', () => {
    const storage = fakeStorage()

    storage.setItem = (): void => {
      throw new DOMException('the storage is full', 'QuotaExceededError')
    }

    const store = createScriptHistoryStore(storage)

    store.writeOf('editedScriptHistory:level:path', createScriptHistory('start'))

    assert.equal(persistenceProblems.value.length, 1)
  })
})

void describe('createScriptHistoryWriter', () => {
  void it('collects the writes, and flushes them on stop', () => {
    const storage = fakeStorage()
    const store = createScriptHistoryStore(storage)
    const writer = createScriptHistoryWriter(store, 60_000)
    const key = 'editedScriptHistory:level:path'

    writer.saveOf(key, createScriptHistory('start'))
    assert.equal(store.readOf(key), undefined)

    writer.stop()
    assert.deepEqual(store.readOf(key), createScriptHistory('start'))
  })
})
