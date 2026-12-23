import assert from 'node:assert/strict'
import { beforeEach, describe, it, type TestContext } from 'node:test'
import {
  createScriptEditStore,
  createScriptEditWriter,
  EDITED_SCRIPTS_KEY,
  editedScriptTextsOf,
  normalizeScriptTextOf,
  sameScriptContentOf,
  scriptEditKeyOf,
  scriptEditStore,
  scriptMarkOf,
  scriptPathOfKeyOf,
  type ScriptEdit,
  type ScriptEditStore,
} from '../../../../src/editor/modules/asl/scriptEdits.ts'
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
 * The path of the script the tests edit.
 */
const SCRIPT_PATH = 'graph/obj3d/interactive/npc/human_base/human_base.asl'

/**
 * The fingerprint of the level the tests edit a script of.
 */
const LEVEL = '1a2b3c4d:3f2a'

/**
 * The text of the script the tests write.
 */
const EDITED_TEXT = 'ON INIT\n{\nPLAYANIM "human_base_walk"\n}\n'

/**
 * Builds the key of the script of the test.
 *
 * @returns The key of the record.
 */
function keyOfTest(): string {
  return scriptEditKeyOf(LEVEL, SCRIPT_PATH)
}

/**
 * Writes a record into a storage the way the module does, without a store around it.
 *
 * @param storage The storage a record is put into, the way a previous session would leave it.
 * @param key The storage key the record sits under.
 * @param edit The text and the export mark of the record.
 * @param listed Whether the key is put on the list of the edited scripts too.
 */
function writeRecordOf(storage: FakeStorage, key: string, edit: ScriptEdit, listed = true): void {
  storage.setItem(key, JSON.stringify(edit))

  if (listed) {
    storage.setItem(EDITED_SCRIPTS_KEY, JSON.stringify([key]))
  }
}

beforeEach(() => {
  clearPersistenceProblems()
})

void describe('scriptEditKeyOf', () => {
  void it('keys the record by the level and the path', () => {
    assert.equal(keyOfTest(), `editedScript:${LEVEL}:${SCRIPT_PATH}`)
    assert.equal(scriptPathOfKeyOf(keyOfTest(), LEVEL), SCRIPT_PATH)
  })

  void it('does not read the path of another level', () => {
    // the same path of another level is another script, even when the path of it is the same
    assert.equal(scriptPathOfKeyOf(keyOfTest(), 'ffffffff:10'), undefined)
    assert.equal(scriptPathOfKeyOf('something else', LEVEL), undefined)
  })
})

void describe('normalizeScriptTextOf', () => {
  void it('reads the line ends of the game as newlines', () => {
    assert.equal(normalizeScriptTextOf('a\r\nb\r\nc'), 'a\nb\nc')
    assert.equal(normalizeScriptTextOf('a\rb'), 'a\nb')
    assert.equal(normalizeScriptTextOf('a\nb'), 'a\nb')
  })
})

void describe('sameScriptContentOf', () => {
  void it('ignores the whitespace between the tokens', () => {
    assert.equal(sameScriptContentOf('ON INIT {\n  SET §a 1\n  ACCEPT\n}', 'ON INIT { SET §a 1 ACCEPT }'), true)
    assert.equal(sameScriptContentOf('SET §a 1', 'SET §a 1\n\n'), true)
  })

  void it('keeps a space inside a string as content', () => {
    assert.equal(sameScriptContentOf('SET £type "human guard"', 'SET £type "humanguard"'), false)
  })

  void it('counts a changed comment or a changed value', () => {
    assert.equal(sameScriptContentOf('// one', '// two'), false)
    assert.equal(sameScriptContentOf('// one', '//   one'), true)
    assert.equal(sameScriptContentOf('SET §a 1', 'SET §a 2'), false)
  })
})

void describe('scriptMarkOf', () => {
  void it('marks nothing without a record', () => {
    assert.deepEqual(scriptMarkOf(undefined, EDITED_TEXT), { edited: false })
  })

  void it('marks nothing when the text is the file', () => {
    // the author typed and undid the whole of a script: the dialog drops the record, and a record that stayed says
    // nothing either
    assert.deepEqual(scriptMarkOf({ text: EDITED_TEXT }, EDITED_TEXT), { edited: false })
  })

  void it('marks an edit the file does not have', () => {
    assert.deepEqual(scriptMarkOf({ text: EDITED_TEXT }, 'another text'), { edited: true })
    // a session without the file can not tell the two texts apart, so the edit is marked
    assert.deepEqual(scriptMarkOf({ text: EDITED_TEXT }, undefined), { edited: true })
  })
})

void describe('createScriptEditStore', () => {
  void it('writes a record and reads it back', () => {
    const storage = fakeStorage()
    const store = createScriptEditStore(storage)

    store.writeOf(keyOfTest(), { text: EDITED_TEXT })

    assert.deepEqual(store.readOf(keyOfTest()), { text: EDITED_TEXT })
    assert.equal(storage.values.get(keyOfTest()), JSON.stringify({ text: EDITED_TEXT }))
    // the list of the edited scripts is what the entity list reads
    assert.deepEqual(JSON.parse(storage.values.get(EDITED_SCRIPTS_KEY) ?? '[]'), [keyOfTest()])
    assert.equal(store.hasEditOf(keyOfTest()), true)
  })

  void it('tells the paths of the edited scripts of a level', () => {
    const store = createScriptEditStore(fakeStorage())

    store.writeOf(keyOfTest(), { text: EDITED_TEXT })
    store.writeOf(scriptEditKeyOf('ffffffff:10', 'graph/obj3d/interactive/npc/rat_base/rat_base.asl'), { text: 'x' })

    assert.deepEqual([...store.editedPathsOf(LEVEL)], [SCRIPT_PATH])
    assert.deepEqual([...store.editedPathsOf('ffffffff:10')], ['graph/obj3d/interactive/npc/rat_base/rat_base.asl'])
    assert.deepEqual([...store.editedPathsOf('00000000:01')], [])
  })

  void it('reads the texts of the edited scripts of a level', () => {
    const store = createScriptEditStore(fakeStorage())

    store.writeOf(keyOfTest(), { text: EDITED_TEXT })
    store.writeOf(scriptEditKeyOf('ffffffff:10', 'graph/obj3d/interactive/npc/rat_base/rat_base.asl'), { text: 'x' })

    assert.deepEqual(editedScriptTextsOf(store, LEVEL), new Map([[SCRIPT_PATH, EDITED_TEXT]]))
  })

  void it('keeps the records on the list it loaded', () => {
    const storage = fakeStorage()

    writeRecordOf(storage, keyOfTest(), { text: EDITED_TEXT })

    // the list is written before the store reads it, the way a reload finds the records of the previous session
    const store = createScriptEditStore(storage)

    assert.equal(store.hasEditOf(keyOfTest()), true)
    assert.deepEqual(store.readOf(keyOfTest()), { text: EDITED_TEXT })
  })

  void it('drops a key of the list the storage has no record of', () => {
    const storage = fakeStorage()

    storage.setItem(EDITED_SCRIPTS_KEY, JSON.stringify([keyOfTest(), 'editedScript:gone:path']))

    const store = createScriptEditStore(storage)

    assert.equal(store.hasEditOf(keyOfTest()), false)
    assert.deepEqual(JSON.parse(storage.values.get(EDITED_SCRIPTS_KEY) ?? 'null'), [])
  })

  void it('forgets a record and takes its key out of the list', () => {
    const storage = fakeStorage()
    const store = createScriptEditStore(storage)

    store.writeOf(keyOfTest(), { text: EDITED_TEXT })
    store.forgetOf(keyOfTest())

    assert.equal(store.readOf(keyOfTest()), undefined)
    assert.equal(store.hasEditOf(keyOfTest()), false)
    assert.deepEqual(JSON.parse(storage.values.get(EDITED_SCRIPTS_KEY) ?? 'null'), [])
  })

  void it('gives the list a new set when the set of the edits changes, and only then', () => {
    const store = createScriptEditStore(fakeStorage())
    const start = store.editedKeys.value

    store.writeOf(keyOfTest(), { text: EDITED_TEXT })

    assert.notEqual(store.editedKeys.value, start)
    assert.deepEqual([...store.editedKeys.value], [keyOfTest()])

    // a keystroke in a script that is edited already is not news for the entity list
    const edited = store.editedKeys.value

    store.writeOf(keyOfTest(), { text: `${EDITED_TEXT}// more\n` })
    assert.equal(store.editedKeys.value, edited)

    store.forgetOf(keyOfTest())

    assert.notEqual(store.editedKeys.value, edited)
    assert.deepEqual([...store.editedKeys.value], [])
  })

  void it('drops a record it can not read, and the key of it', () => {
    const storage = fakeStorage()

    storage.setItem(keyOfTest(), '{ not a record')
    storage.setItem(EDITED_SCRIPTS_KEY, JSON.stringify([keyOfTest()]))

    const store = createScriptEditStore(storage)

    assert.equal(store.readOf(keyOfTest()), undefined)
    assert.equal(store.hasEditOf(keyOfTest()), false)
    assert.equal(storage.values.get(keyOfTest()), '{ not a record')
  })

  void it('reports a storage that can not write, and keeps the session in memory', () => {
    const store = createScriptEditStore(fakeStorage('write'))

    store.writeOf(keyOfTest(), { text: EDITED_TEXT })

    // the record is not there, and the list does not mark a row for a text the storage lost
    assert.equal(store.hasEditOf(keyOfTest()), false)
    assert.equal(store.readOf(keyOfTest()), undefined)
    assert.equal(persistenceProblems.value.length, 1)
    assert.match(persistenceProblems.value[0]?.message ?? '', /storage/u)
  })

  void it('works without a storage, and says the edits do not survive', () => {
    const store = createScriptEditStore(undefined)

    store.writeOf(keyOfTest(), { text: EDITED_TEXT })

    assert.equal(store.hasEditOf(keyOfTest()), false)
    assert.equal(persistenceProblems.value.length, 1)
  })

  void it('reads a record of a storage that can not be read as no record', () => {
    const store = createScriptEditStore(fakeStorage('read'))

    assert.equal(store.readOf(keyOfTest()), undefined)
    assert.equal(persistenceProblems.value.length, 1)
  })
})

void describe('createScriptEditWriter', () => {
  /**
   * The writes and the forgets of a fake store.
   */
  type WritesOfTest = {
    readonly writes: Array<{ readonly key: string; readonly edit: ScriptEdit }>
    readonly forgotten: string[]
    readonly store: Pick<ScriptEditStore, 'writeOf' | 'forgetOf'>
  }

  /**
   * Builds a store for the writer of the test.
   *
   * @returns The store, and the calls it got.
   */
  function fakeStoreOfTest(): WritesOfTest {
    const writes: Array<{ readonly key: string; readonly edit: ScriptEdit }> = []
    const forgotten: string[] = []

    return {
      writes,
      forgotten,
      store: {
        writeOf: (key: string, edit: ScriptEdit): void => {
          writes.push({ key, edit })
        },
        forgetOf: (key: string): void => {
          forgotten.push(key)
        },
      },
    }
  }

  void it('writes a script once after the quiet window', (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })

    const { writes, store } = fakeStoreOfTest()
    const writer = createScriptEditWriter(store, 300)

    writer.saveOf('a', { text: 'one' })
    writer.saveOf('a', { text: 'two' })

    t.assert.deepStrictEqual(writes, [])

    t.mock.timers.tick(300)

    t.assert.deepStrictEqual(writes, [{ key: 'a', edit: { text: 'two' } }])
  })

  void it('writes the scripts of the two panels together', (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })

    const { writes, store } = fakeStoreOfTest()
    const writer = createScriptEditWriter(store, 300)

    writer.saveOf('a', { text: 'one' })
    writer.saveOf('b', { text: 'two' })

    t.mock.timers.tick(300)

    t.assert.deepStrictEqual(writes, [
      { key: 'a', edit: { text: 'one' } },
      { key: 'b', edit: { text: 'two' } },
    ])
  })

  void it('forgets a record right away, and drops the write it waits on', (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })

    const { writes, forgotten, store } = fakeStoreOfTest()
    const writer = createScriptEditWriter(store, 300)

    writer.saveOf('a', { text: 'one' })
    writer.forgetOf('a')

    t.mock.timers.tick(300)

    t.assert.deepStrictEqual(writes, [])
    t.assert.deepStrictEqual(forgotten, ['a'])
  })

  void it('writes what it waits on when it stops', (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })

    const { writes, store } = fakeStoreOfTest()
    const writer = createScriptEditWriter(store, 300)

    writer.saveOf('a', { text: 'one' })
    writer.stop()

    t.assert.deepStrictEqual(writes, [{ key: 'a', edit: { text: 'one' } }])

    // the timer is gone with the stop
    t.mock.timers.tick(300)

    t.assert.deepStrictEqual(writes, [{ key: 'a', edit: { text: 'one' } }])
  })
})

void describe('the store of the editor', () => {
  void it('is built on the storage of the page', () => {
    // the module-level store is the one the list and the dialog share: in node it has no storage, and it stays quiet
    assert.equal(typeof scriptEditStore.readOf, 'function')
  })
})
