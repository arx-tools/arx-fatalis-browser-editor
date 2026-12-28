import { beforeEach, describe, it, type TestContext } from 'node:test'
import {
  createRoomsDraftWriter,
  draftStatisticsOf,
  readRoomsDraft,
  roomsDraftKeyOf,
  writeRoomsDraft,
} from '../../../../src/editor/modules/roomsDsl/roomsDraft.ts'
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
 * @param failure The call that has to fail, when the test measures a broken storage.
 *
 * @returns The empty storage.
 */
function fakeStorage(failure?: 'read' | 'write'): FakeStorage {
  const values = new Map<string, string>()

  return {
    values,
    getItem: (key: string): string | null => {
      if (failure === 'read') {
        throw new Error('the storage is blocked')
      }

      return values.get(key) ?? null
    },
    setItem: (key: string, value: string): void => {
      if (failure === 'write') {
        throw new DOMException('the storage is full', 'QuotaExceededError')
      }

      values.set(key, value)
    },
    removeItem: (key: string): void => {
      values.delete(key)
    },
  }
}

/**
 * The fingerprint of the level the tests write a draft of.
 */
const LEVEL = '1a2b3c4d:3f2a'

/**
 * The text of the draft the tests write.
 */
const DRAFT = 'define room {\n  floor arx aliciaroom_mur02.jpg\n}\n\nroom add 500 350 500 room\n'

/**
 * The value of the map the tests write the draft of.
 */
const MAP = 'custom:0'

beforeEach(() => {
  clearPersistenceProblems()
})

void describe('roomsDraftKeyOf', () => {
  void it('keys the draft by the fingerprint of the level', (t: TestContext) => {
    t.assert.strictEqual(roomsDraftKeyOf(LEVEL, MAP), `roomsDraft:${MAP}:${LEVEL}`)
  })
})

void describe('readRoomsDraft', () => {
  void it('reads the draft of a level', (t: TestContext) => {
    const storage = fakeStorage()

    storage.setItem(roomsDraftKeyOf(LEVEL, MAP), DRAFT)

    t.assert.strictEqual(readRoomsDraft(LEVEL, MAP, storage), DRAFT)
  })

  void it('gives an empty text when the level has no draft yet', (t: TestContext) => {
    t.assert.strictEqual(readRoomsDraft(LEVEL, MAP, fakeStorage()), '')
  })

  void it('gives an empty text when the page has no storage', (t: TestContext) => {
    // the module has no storage to read: the editor opens a blank page, and the bar of the shell reports the problem
    t.assert.strictEqual(readRoomsDraft(LEVEL, MAP, undefined), '')
  })

  void it('gives an empty text and reports a storage that can not be read', (t: TestContext) => {
    t.assert.strictEqual(readRoomsDraft(LEVEL, MAP, fakeStorage('read')), '')
    t.assert.strictEqual(persistenceProblems.value.length, 1)
    t.assert.strictEqual(persistenceProblems.value[0]?.key, 'roomsDraft')
  })
})

void describe('writeRoomsDraft', () => {
  void it('writes the draft of a level', (t: TestContext) => {
    const storage = fakeStorage()

    writeRoomsDraft(LEVEL, MAP, DRAFT, storage)

    t.assert.strictEqual(storage.values.get(roomsDraftKeyOf(LEVEL, MAP)), DRAFT)
  })

  void it('drops the record of a cleared editor', (t: TestContext) => {
    const storage = fakeStorage()

    writeRoomsDraft(LEVEL, MAP, DRAFT, storage)
    writeRoomsDraft(LEVEL, MAP, '', storage)

    t.assert.strictEqual(storage.values.has(roomsDraftKeyOf(LEVEL, MAP)), false)
  })

  void it('reports a page without a storage', (t: TestContext) => {
    writeRoomsDraft(LEVEL, MAP, DRAFT, undefined)

    t.assert.strictEqual(persistenceProblems.value.length, 1)
    t.assert.strictEqual(persistenceProblems.value[0]?.key, 'roomsDraft')
  })

  void it('reports a storage that is full', (t: TestContext) => {
    writeRoomsDraft(LEVEL, MAP, DRAFT, fakeStorage('write'))

    t.assert.strictEqual(persistenceProblems.value.length, 1)
    t.assert.strictEqual(persistenceProblems.value[0]?.key, 'roomsDraft')
  })
})

void describe('createRoomsDraftWriter', () => {
  void it('writes the keystrokes together after the quiet window', (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })

    const storage = fakeStorage()
    const writer = createRoomsDraftWriter(LEVEL, MAP, storage, 300)

    writer.write('one')
    writer.write('two')

    t.assert.strictEqual(storage.values.get(roomsDraftKeyOf(LEVEL, MAP)), undefined)

    t.mock.timers.tick(300)

    t.assert.strictEqual(storage.values.get(roomsDraftKeyOf(LEVEL, MAP)), 'two')
  })

  void it('writes what it waits on when it flushes', (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })

    const storage = fakeStorage()
    const writer = createRoomsDraftWriter(LEVEL, MAP, storage, 300)

    writer.write(DRAFT)
    writer.flush()

    // the timer it left behind does not write the text a second time, and the wait is over
    t.mock.timers.tick(300)

    t.assert.strictEqual(storage.values.get(roomsDraftKeyOf(LEVEL, MAP)), DRAFT)
  })

  void it('writes what it waits on when it stops', (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })

    const storage = fakeStorage()
    const writer = createRoomsDraftWriter(LEVEL, MAP, storage, 300)

    writer.write('one')
    writer.stop()
    t.mock.timers.tick(300)

    t.assert.strictEqual(storage.values.get(roomsDraftKeyOf(LEVEL, MAP)), 'one')
  })

  void it('does not write when nothing waited on it', (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })

    const storage = fakeStorage()
    const writer = createRoomsDraftWriter(LEVEL, MAP, storage, 300)

    writer.flush()
    t.mock.timers.tick(300)

    t.assert.strictEqual(storage.values.size, 0)
  })
})

void describe('draftStatisticsOf', () => {
  void it('counts the lines and the characters of the text', (t: TestContext) => {
    t.assert.deepStrictEqual(draftStatisticsOf(DRAFT), { lines: 6, characters: 76 })
  })

  void it('counts a text without a line end as one line', (t: TestContext) => {
    t.assert.deepStrictEqual(draftStatisticsOf('room add 500 350 500 room'), { lines: 1, characters: 25 })
  })

  void it('counts an empty page as no line', (t: TestContext) => {
    t.assert.deepStrictEqual(draftStatisticsOf(''), { lines: 0, characters: 0 })
  })
})
