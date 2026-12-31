import { shallowRef, type ShallowRef } from 'vue'
import { reportProblem } from '../persistedRef/persistenceProblems.ts'
import { checkStorage, getLocalStorage, type StorageLike } from '../persistedRef/storage.ts'
import { t as tr } from '../i18n/i18n.ts'
import { aslLinesOf, type AslToken } from './tokens.ts'

/**
 * The key of the list of the scripts the author has an edit of.
 *
 * @remarks
 * The records sit under a key of their own (a script of the game is tens of kilobytes), and the list is what the entity
 * list reads: it needs to know which entities carry an edit, not the text of them. A record that is not in the list is
 * not shown, so the two are kept together.
 */
export const EDITED_SCRIPTS_KEY = 'editedScripts'

/**
 * The prefix of the key of one edited script.
 *
 * @remarks
 * The key carries the fingerprint of the level and the path of the script inside the data directory
 * (`editedScript:1a2b3c4d:3f2a:graph/obj3d/interactive/npc/human_base/human_base.asl`). The fingerprint is the one of
 * the scene the level was loaded from, so an edit belongs to the level it was made on: the same path of another level is
 * another script.
 */
export const EDITED_SCRIPT_KEY_PREFIX = 'editedScript:'

/**
 * The key the problems of the storage of the scripts are reported under.
 */
const PROBLEM_KEY = 'editedScripts'

/**
 * How long the writes of a script wait, in milliseconds.
 *
 * @remarks
 * A keystroke is a write of a text of tens of kilobytes, and the storage is synchronous: the writes are collected and
 * one write happens in this window, the way the camera pose is written (`poseTracking`).
 */
const WRITE_DELAY_IN_MS = 300

/**
 * The edit of one script, as the browser keeps it.
 */
export type ScriptEdit = {
  /**
   * The text of the script, as the author wrote it.
   *
   * @remarks
   * The text is the **source**: the characters the author typed stay here, the export cuts the ones ISO 8859-15 has no
   * letter for (TODO 381, the owner). The line ends are `\n`: the editor reads the file with them
   * ({@link normalizeScriptTextOf}), and the export writes the line ends of the game back.
   */
  readonly text: string
}

/**
 * What the panel of a script says of it.
 */
export type ScriptMark = {
  /**
   * Whether the text of the editor differs from the file of the data directory.
   */
  readonly edited: boolean
}

/**
 * The key a script of a level is kept under.
 *
 * @param levelFingerprint The fingerprint of the scene of the level.
 * @param path The path of the script inside the data directory.
 *
 * @returns The key of the record.
 */
export function scriptEditKeyOf(levelFingerprint: string, path: string): string {
  return `${EDITED_SCRIPT_KEY_PREFIX}${levelFingerprint}:${path}`
}

/**
 * Reads the path of the script of a record key, when it belongs to a level.
 *
 * @param key The storage key a record of a script sits under.
 * @param levelFingerprint The fingerprint of the scene of the level the script is read for.
 *
 * @returns The path of the script, or `undefined` when the key is of another level.
 */
export function scriptPathOfKeyOf(key: string, levelFingerprint: string): string | undefined {
  const prefix = `${EDITED_SCRIPT_KEY_PREFIX}${levelFingerprint}:`

  if (!key.startsWith(prefix)) {
    return undefined
  }

  return key.slice(prefix.length)
}

/**
 * Reads the text of a script the way the editor keeps it.
 *
 * @remarks
 * The scripts of the game end their lines with a carriage return and a line feed, and the editor writes a line end as a
 * newline: a text read from the data directory goes through here, so an untouched script is not "edited" because of the
 * two characters of every line.
 *
 * @param text The text read from the file of the data directory, line ends included.
 *
 * @returns The same text with the line ends of the editor.
 */
export function normalizeScriptTextOf(text: string): string {
  return text.replaceAll('\r\n', '\n').replaceAll('\r', '\n')
}

/**
 * Reads the tokens of a script without the whitespace between them.
 *
 * @param text The script to read.
 *
 * @returns The tokens that carry the content of the script.
 */
function contentTokensOf(text: string): AslToken[] {
  const tokens: AslToken[] = []

  for (const line of aslLinesOf(text)) {
    for (const token of line) {
      if (token.kind === 'plain' && token.text.trim() === '') {
        continue
      }

      tokens.push(token)
    }
  }

  return tokens
}

/**
 * Reads the text of a token the comparison counts.
 *
 * @remarks
 * The whitespace of a comment is not content: the comment is ignored by the engine, and the author may space it out
 * without a new model. A string literal keeps its spaces.
 *
 * @param token The token to read.
 *
 * @returns The text the comparison counts.
 */
function contentTextOf(token: AslToken): string {
  if (token.kind === 'comment') {
    return token.text.replaceAll(/\s/gu, '')
  }

  return token.text
}

/**
 * Tells whether two scripts hold the same tokens apart from their whitespace.
 *
 * @remarks
 * A change of the indentation, of the line ends or of the empty lines does not change the script the engine reads, so
 * it does not need a new model. The tokens carry the string literals as they are: a space inside a string is content.
 *
 * @param left The script before the edit.
 * @param right The script after the edit.
 *
 * @returns True when the two scripts differ only in whitespace.
 */
export function sameScriptContentOf(left: string, right: string): boolean {
  const leftTokens = contentTokensOf(left)
  const rightTokens = contentTokensOf(right)

  if (leftTokens.length !== rightTokens.length) {
    return false
  }

  return leftTokens.every((token, index) => {
    const other = rightTokens[index]

    if (other === undefined) {
      return false
    }

    return token.kind === other.kind && contentTextOf(token) === contentTextOf(other)
  })
}

/**
 * Says what the panel has to mark of a script.
 *
 * @remarks
 * The file is the one read from the data directory in this session. A session without it can not tell the two texts
 * apart, so an edit is "Edited": the author has a text the file may not have, and saying otherwise would hide it.
 *
 * @param edit The record of the script, when the author has one.
 * @param fileText The text of the file of the data directory, or `undefined` when the editor could not read it.
 *
 * @returns The mark of the panel.
 */
export function scriptMarkOf(edit: ScriptEdit | undefined, fileText: string | undefined): ScriptMark {
  if (edit === undefined) {
    return { edited: false }
  }

  if (fileText !== undefined && edit.text === fileText) {
    return { edited: false }
  }

  return { edited: true }
}

/**
 * Reads a record of the storage, tolerating a value that is not a record.
 *
 * @param raw The text of the storage entry.
 *
 * @returns The record, or `undefined` when the entry is not one.
 */
function editOfStoredText(raw: string | null): ScriptEdit | undefined {
  if (raw === null) {
    return undefined
  }

  let value: unknown

  try {
    value = JSON.parse(raw)
  } catch {
    return undefined
  }

  if (typeof value !== 'object' || value === null) {
    return undefined
  }

  const { text } = value as { readonly text?: unknown }

  if (typeof text !== 'string') {
    return undefined
  }

  return { text }
}

/**
 * Reads the list of the edited scripts, leaving out the keys of the records that are not there.
 *
 * @param storage The storage of the browser.
 *
 * @returns The keys of the records which exist, and whether the list held one that had to go.
 */
function loadedKeysOf(storage: StorageLike | undefined): { readonly keys: Set<string>; readonly pruned: boolean } {
  if (storage === undefined) {
    return { keys: new Set(), pruned: false }
  }

  let raw: string | null

  try {
    raw = storage.getItem(EDITED_SCRIPTS_KEY)
  } catch {
    reportProblem(
      PROBLEM_KEY,
      'localStorage',
      tr('ui.modules.asl.scriptEdits.theBrowserStorageCanNotBeReadTheEditsOfTheScriptsStayHere'),
    )

    return { keys: new Set(), pruned: false }
  }

  if (raw === null) {
    return { keys: new Set(), pruned: false }
  }

  let value: unknown

  try {
    value = JSON.parse(raw)
  } catch {
    return { keys: new Set(), pruned: false }
  }

  if (!Array.isArray(value)) {
    return { keys: new Set(), pruned: false }
  }

  const keys = new Set<string>()
  let pruned = false

  for (const key of value) {
    if (typeof key !== 'string' || !key.startsWith(EDITED_SCRIPT_KEY_PREFIX)) {
      continue
    }

    let stored: string | null

    try {
      stored = storage.getItem(key)
    } catch {
      stored = null
    }

    if (stored === null) {
      pruned = true

      continue
    }

    keys.add(key)
  }

  return { keys, pruned }
}

/**
 * The edits of the scripts of the levels, as the browser keeps them.
 */
export type ScriptEditStore = {
  /**
   * The keys of the edited scripts.
   *
   * @remarks
   * The set is replaced when the **membership** of it changes, not on every keystroke: a script that gets its first
   * edit (or loses its last one) marks its row once, and the writes of a script that is edited already keep the set the
   * list read. The entity list reads it in its own computed value.
   */
  readonly editedKeys: ShallowRef<ReadonlySet<string>>
  /**
   * Reads the record of a script.
   *
   * @param key The key of the record, see {@link scriptEditKeyOf}.
   *
   * @returns The record, or `undefined` when the author has no edit of it.
   */
  readOf: (key: string) => ScriptEdit | undefined
  /**
   * Writes the record of a script.
   *
   * @param key The key of the record.
   * @param edit The text of the editor, and the one the last export carried.
   */
  writeOf: (key: string, edit: ScriptEdit) => void
  /**
   * Forgets the record of a script, which reverts the panel to the file.
   *
   * @param key The key of the record.
   */
  forgetOf: (key: string) => void
  /**
   * Tells whether the author has an edit of a script.
   *
   * @param key The key of the record.
   *
   * @returns True while the record is there.
   */
  hasEditOf: (key: string) => boolean
  /**
   * Reads the paths of the edited scripts of a level.
   *
   * @param levelFingerprint The fingerprint of the scene of the level.
   *
   * @returns The paths of the scripts, inside the data directory.
   */
  editedPathsOf: (levelFingerprint: string) => ReadonlySet<string>
}

/**
 * Reads the texts of the edited scripts of a level.
 *
 * @param store The store of the edits.
 * @param levelFingerprint The fingerprint of the scene of the level.
 *
 * @returns The texts, by their path inside the data directory.
 */
export function editedScriptTextsOf(store: ScriptEditStore, levelFingerprint: string): ReadonlyMap<string, string> {
  const texts = new Map<string, string>()

  for (const path of store.editedPathsOf(levelFingerprint)) {
    const edit = store.readOf(scriptEditKeyOf(levelFingerprint, path))

    if (edit !== undefined) {
      texts.set(path, edit.text)
    }
  }

  return texts
}

/**
 * Builds the store of the edits of the scripts.
 *
 * @remarks
 * The store keeps the **keys** of the edited scripts and reads the text of a record on demand: the entity list needs the
 * keys only, and a text is tens of kilobytes. A browser without a storage keeps the edits of the session in the memory of
 * the pages, and says once that they will not survive a reload (the bar of the shell).
 *
 * @param storage The storage of the browser, the `localStorage` by default.
 *
 * @returns The store the entity list, the script dialog and the export read.
 */
export function createScriptEditStore(storage: StorageLike | undefined = getLocalStorage(undefined)): ScriptEditStore {
  const { keys: loadedKeys, pruned } = loadedKeysOf(storage)
  const editedKeys = shallowRef<ReadonlySet<string>>(loadedKeys)

  /**
   * Reports a failure of the storage once, the way the persisted refs do.
   *
   * @param message The explanation for the console and the bar of the shell.
   */
  function report(message: string): void {
    reportProblem(PROBLEM_KEY, 'localStorage', message)
  }

  if (storage !== undefined) {
    checkStorage(PROBLEM_KEY, storage)
  }

  /**
   * Writes the list of the edited scripts.
   */
  function persistKeys(): void {
    if (storage === undefined) {
      return
    }

    try {
      storage.setItem(EDITED_SCRIPTS_KEY, JSON.stringify([...editedKeys.value]))
    } catch {
      report(tr('ui.modules.asl.scriptEdits.theBrowserStorageIsFullTheListOfTheEditedScriptsIsNotKept'))
    }
  }

  // a record that went away (a revert of another session, a cleaned storage) takes its key with it
  if (pruned) {
    persistKeys()
  }

  /**
   * Takes a key into the list, and tells the list the set changed.
   *
   * @param key The key of the record.
   */
  function registerOf(key: string): void {
    if (editedKeys.value.has(key)) {
      return
    }

    editedKeys.value = new Set(editedKeys.value).add(key)
    persistKeys()
  }

  /**
   * Drops a key from the list, and tells the list the set changed.
   *
   * @param key The key of the record.
   */
  function unregisterOf(key: string): void {
    if (!editedKeys.value.has(key)) {
      return
    }

    const next = new Set(editedKeys.value)

    next.delete(key)
    editedKeys.value = next
    persistKeys()
  }

  /**
   * Reads the record of a script.
   *
   * @param key The key of the record.
   *
   * @returns The record, or `undefined` when the author has no edit of it.
   */
  function readOf(key: string): ScriptEdit | undefined {
    if (storage === undefined) {
      return undefined
    }

    let raw: string | null

    try {
      raw = storage.getItem(key)
    } catch {
      report(tr('ui.modules.asl.scriptEdits.theBrowserStorageCanNotBeReadTheEditsOfTheScriptsStayHere_2'))

      return undefined
    }

    if (raw === null) {
      return undefined
    }

    const edit = editOfStoredText(raw)

    // a record the editor can not read is not an edit: the list would mark a row the dialog shows the file for
    if (edit === undefined) {
      unregisterOf(key)
    }

    return edit
  }

  /**
   * Writes the record of a script.
   *
   * @param key The key of the record.
   * @param edit The text of the editor, and the one the last export carried.
   */
  function writeOf(key: string, edit: ScriptEdit): void {
    if (storage === undefined) {
      report(tr('ui.modules.asl.scriptEdits.theBrowserStorageIsNotAvailableTheEditsOfTheScriptsStayHere'))

      return
    }

    try {
      storage.setItem(key, JSON.stringify(edit))
    } catch {
      report(tr('ui.modules.asl.scriptEdits.theBrowserStorageIsFullTheEditOfTheScriptIsNotKept'))

      return
    }

    registerOf(key)
  }

  /**
   * Forgets the record of a script, which reverts the panel to the file.
   *
   * @param key The key of the record.
   */
  function forgetOf(key: string): void {
    if (storage !== undefined) {
      try {
        storage.removeItem(key)
      } catch {
        report(tr('ui.modules.asl.scriptEdits.theBrowserStorageCanNotBeWrittenTheEditOfTheScriptIsNotForgotten'))
      }
    }

    unregisterOf(key)
  }

  return {
    editedKeys,
    readOf,
    writeOf,
    forgetOf,
    hasEditOf(key: string): boolean {
      return editedKeys.value.has(key)
    },
    editedPathsOf(levelFingerprint: string): ReadonlySet<string> {
      const paths = new Set<string>()

      for (const key of editedKeys.value) {
        const path = scriptPathOfKeyOf(key, levelFingerprint)

        if (path !== undefined) {
          paths.add(path)
        }
      }

      return paths
    },
  }
}

/**
 * The store of the editor: the one the entity list and the script dialog share.
 */
export const scriptEditStore: ScriptEditStore = createScriptEditStore()

/**
 * Collects the writes of the scripts of one dialog, so a keystroke does not write the storage.
 */
export type ScriptEditWriter = {
  /**
   * Saves the record of a script after the quiet window.
   *
   * @param key The key of the record.
   * @param edit The text of the editor, and the one the last export carried.
   */
  saveOf: (key: string, edit: ScriptEdit) => void
  /**
   * Forgets the record of a script right away (the revert of a panel).
   *
   * @param key The key of the record.
   */
  forgetOf: (key: string) => void
  /**
   * Writes what is waiting, right away.
   */
  flush: () => void
  /**
   * Writes what is waiting and stops the collection (the dialog closes).
   */
  stop: () => void
}

/**
 * Builds the writer of a dialog.
 *
 * @param store The store the records go into.
 * @param delay How long the writes wait, in milliseconds.
 *
 * @returns The writer of the dialog.
 */
export function createScriptEditWriter(
  store: Pick<ScriptEditStore, 'writeOf' | 'forgetOf'>,
  delay: number = WRITE_DELAY_IN_MS,
): ScriptEditWriter {
  const pending = new Map<string, ScriptEdit>()
  let timer: ReturnType<typeof setTimeout> | undefined

  /**
   * Writes the collected records and empties the collection.
   */
  function flush(): void {
    if (timer !== undefined) {
      clearTimeout(timer)
      timer = undefined
    }

    if (pending.size === 0) {
      return
    }

    const records = [...pending]

    pending.clear()

    for (const [key, edit] of records) {
      store.writeOf(key, edit)
    }
  }

  return {
    saveOf(key: string, edit: ScriptEdit): void {
      pending.set(key, edit)

      if (timer !== undefined) {
        return
      }

      timer = setTimeout(flush, delay)
    },
    forgetOf(key: string): void {
      pending.delete(key)
      store.forgetOf(key)
    },
    flush,
    stop: flush,
  }
}
