import { reportProblem } from '../persistedRef/persistenceProblems.ts'
import { checkStorage, getLocalStorage, type StorageLike } from '../persistedRef/storage.ts'
import { t as tr } from '../i18n/i18n.ts'

/**
 * The prefix of the key of the history of one script.
 *
 * @remarks
 * The history is the states the script went through, and the place of the author in them. It lives under a key of its
 * own, so a text that is back at the file of the game keeps its redo side without marking the script as edited.
 */
export const EDITED_SCRIPT_HISTORY_KEY_PREFIX = 'editedScriptHistory:'

/**
 * The key the problems of the history of the scripts are reported under.
 */
const PROBLEM_KEY = 'editedScripts'

/**
 * How many states one script keeps, the way the history of the layout presets keeps forty.
 *
 * @remarks
 * A script is tens of kilobytes, so the bound is the characters before it is the number of states: the oldest states go
 * first, and the current one always stays. A long session with a large script keeps fewer steps than the maximum.
 */
const MAX_STATES = 20

/**
 * The most characters the states of one script may hold.
 */
const MAX_CHARACTERS = 500_000

/**
 * How long the writes of a history wait, in milliseconds, the same quiet window as the writes of the edits.
 */
const WRITE_DELAY_IN_MS = 300

/**
 * The states of one script and the place the author is in them.
 */
export type ScriptHistory = {
  /**
   * The states the script went through, the first one being the file of the game (or the text the dialog opened with).
   */
  readonly states: readonly string[]
  /**
   * The index of the state on the screen.
   */
  readonly index: number
}

/**
 * The key a history of a script of a level is kept under.
 *
 * @param levelFingerprint The fingerprint of the scene of the level.
 * @param path The path of the script inside the data directory.
 *
 * @returns The storage key of that script.
 */
export function scriptHistoryKeyOf(levelFingerprint: string, path: string): string {
  return `${EDITED_SCRIPT_HISTORY_KEY_PREFIX}${levelFingerprint}:${path}`
}

/**
 * Builds the history of a script that has only its own text.
 *
 * @param text The text of the script when the dialog opens it.
 *
 * @returns The history with one state.
 */
export function createScriptHistory(text: string): ScriptHistory {
  return { states: [text], index: 0 }
}

/**
 * Reads the state the history shows.
 *
 * @param history The history to read.
 *
 * @returns The text on the screen.
 */
export function stateOf(history: ScriptHistory): string {
  return history.states[history.index] ?? ''
}

/**
 * Tells whether the history has a step to take back.
 *
 * @param history The history to read.
 *
 * @returns True when the cursor is not on the first state.
 */
export function canUndoOf(history: ScriptHistory): boolean {
  return history.index > 0
}

/**
 * Tells whether the history has a step to make again.
 *
 * @param history The history to read.
 *
 * @returns True when the cursor is not on the last state.
 */
export function canRedoOf(history: ScriptHistory): boolean {
  return history.index < history.states.length - 1
}

/**
 * Takes the script one state back.
 *
 * @param history The history to step in.
 *
 * @returns The history with the cursor one earlier, or the history itself when it is on the first state.
 */
export function undoOf(history: ScriptHistory): ScriptHistory {
  if (!canUndoOf(history)) {
    return history
  }

  return { states: history.states, index: history.index - 1 }
}

/**
 * Makes the next state of the script again.
 *
 * @param history The history to step in.
 *
 * @returns The history with the cursor one later, or the history itself when it is on the last state.
 */
export function redoOf(history: ScriptHistory): ScriptHistory {
  if (!canRedoOf(history)) {
    return history
  }

  return { states: history.states, index: history.index + 1 }
}

/**
 * Counts the characters of the states of a history.
 *
 * @param states The states to count.
 *
 * @returns The number of the characters.
 */
function charactersOf(states: readonly string[]): number {
  let total = 0

  for (const state of states) {
    total = total + state.length
  }

  return total
}

/**
 * Keeps the states within the bounds of the history, and the cursor within the states.
 *
 * @param history The history to trim.
 *
 * @returns The history that fits the bounds, with the cursor on a state.
 */
function trimmedHistoryOf(history: ScriptHistory): ScriptHistory {
  const states = [...history.states]
  let { index } = history

  if (states.length === 0) {
    return createScriptHistory('')
  }

  while (states.length > MAX_STATES) {
    states.shift()
    index = index - 1
  }

  while (states.length > 1 && charactersOf(states) > MAX_CHARACTERS) {
    states.shift()
    index = index - 1
  }

  if (index < 0) {
    index = 0
  }

  if (index >= states.length) {
    index = states.length - 1
  }

  return { states, index }
}

/**
 * Puts a new state on the history.
 *
 * @remarks
 * A state that is the same text as the one on the screen is not an undo step. A typing run coalesces into one step while
 * the author types without a pause; the write of the coalesced run replaces the last state, so the history is not one
 * state for every keystroke. A new state drops the redo side, the way an editor does (2026-12-14, the owner).
 *
 * @param history The history to extend.
 * @param text The text the script has now.
 * @param coalesce Whether the text continues the last run of typing.
 *
 * @returns The history with the text at the end, or the history itself when the text did not change.
 */
export function withScriptState(history: ScriptHistory, text: string, coalesce: boolean): ScriptHistory {
  if (text === stateOf(history)) {
    return history
  }

  const states = history.states.slice(0, history.index + 1)
  const atEnd = history.index === history.states.length - 1

  if (coalesce && atEnd && history.index > 0) {
    states[states.length - 1] = text
  } else {
    states.push(text)
  }

  return trimmedHistoryOf({ states, index: states.length - 1 })
}

/**
 * Rewinds a history to the state of the file without discarding the states after it.
 *
 * @remarks
 * The reset of a panel is a step back in its history, not a new history: the states the author made stay, so the redo
 * can bring the edited text back. A history whose file state was trimmed away gets a file state in place of its oldest
 * state (or before its states when the author stands on the oldest one).
 *
 * @param history The history to rewind.
 * @param fileText The text of the file of the data directory.
 *
 * @returns The history whose current state is the file, with the later states kept for redo.
 */
export function revertHistoryOf(history: ScriptHistory, fileText: string): ScriptHistory {
  if (stateOf(history) === fileText) {
    return history
  }

  let { index } = history

  for (; index >= 0; index--) {
    if (history.states[index] === fileText) {
      return { states: history.states, index }
    }
  }

  // the file state is not in the history any more (it was trimmed): keep the states that lead to the current text
  if (history.index > 0) {
    const states = [...history.states]

    states[0] = fileText

    return { states, index: 0 }
  }

  return { states: [fileText, ...history.states], index: 0 }
}

/**
 * Reads a history of the storage, tolerating a value that is not one.
 *
 * @param raw The text of the storage entry.
 *
 * @returns The history, or `undefined` when the entry is not one.
 */
function historyOfStoredText(raw: string | null): ScriptHistory | undefined {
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

  const { states, index } = value as { readonly states?: unknown; readonly index?: unknown }

  if (!Array.isArray(states) || states.length === 0) {
    return undefined
  }

  if (typeof index !== 'number' || !Number.isSafeInteger(index) || index < 0 || index >= states.length) {
    return undefined
  }

  const texts: string[] = []

  for (const state of states) {
    if (typeof state !== 'string') {
      return undefined
    }

    texts.push(state)
  }

  return trimmedHistoryOf({ states: texts, index })
}

/**
 * The histories of the scripts of the levels, as the browser keeps them.
 */
export type ScriptHistoryStore = {
  /**
   * Reads the history of a script.
   *
   * @param key The key of the history, see {@link scriptHistoryKeyOf}.
   *
   * @returns The history, or `undefined` when the author has none.
   */
  readonly readOf: (key: string) => ScriptHistory | undefined
  /**
   * Writes the history of a script.
   *
   * @param key The key of the history.
   * @param history The history to keep.
   */
  readonly writeOf: (key: string, history: ScriptHistory) => void
  /**
   * Forgets the history of a script.
   *
   * @param key The key of the history.
   */
  readonly forgetOf: (key: string) => void
}

/**
 * Builds the store of the histories of the scripts.
 *
 * @remarks
 * The store keeps one record for a script, the same way the store of the edits does. The record is separate from the
 * edit, so a script that is back at the file of the game keeps the redo side of its history.
 *
 * @param storage The storage of the browser, the `localStorage` by default.
 *
 * @returns The store the script dialog reads and writes.
 */
export function createScriptHistoryStore(
  storage: StorageLike | undefined = getLocalStorage(undefined),
): ScriptHistoryStore {
  if (storage !== undefined) {
    checkStorage(PROBLEM_KEY, storage)
  }

  /**
   * Writes a problem of the storage once.
   *
   * @param message The explanation for the console and the bar of the shell.
   */
  function report(message: string): void {
    reportProblem(PROBLEM_KEY, 'localStorage', message)
  }

  return {
    readOf(key: string): ScriptHistory | undefined {
      if (storage === undefined) {
        return undefined
      }

      let raw: string | null

      try {
        raw = storage.getItem(key)
      } catch {
        report(tr('ui.modules.asl.scriptHistory.theBrowserStorageCanNotBeReadTheHistoriesOfTheScriptsStayHere'))

        return undefined
      }

      return historyOfStoredText(raw)
    },
    writeOf(key: string, history: ScriptHistory): void {
      if (storage === undefined) {
        report(tr('ui.modules.asl.scriptHistory.theBrowserStorageIsNotAvailableTheHistoriesOfTheScriptsStayHere'))

        return
      }

      try {
        storage.setItem(key, JSON.stringify(trimmedHistoryOf(history)))
      } catch {
        report(tr('ui.modules.asl.scriptHistory.theBrowserStorageIsFullTheHistoryOfTheScriptIsNotKept'))
      }
    },
    forgetOf(key: string): void {
      if (storage === undefined) {
        return
      }

      try {
        storage.removeItem(key)
      } catch {
        report(tr('ui.modules.asl.scriptHistory.theBrowserStorageCanNotBeWrittenTheHistoryOfTheScriptIsNotForgotten'))
      }
    },
  }
}

/**
 * The store of the editor: the script dialog reads and writes the histories here.
 */
export const scriptHistoryStore: ScriptHistoryStore = createScriptHistoryStore()

/**
 * Collects the writes of the history of one dialog, so a keystroke does not write the storage.
 */
export type ScriptHistoryWriter = {
  /**
   * Saves the history of a script after the quiet window.
   *
   * @param key The key of the history.
   * @param history The history to keep.
   */
  readonly saveOf: (key: string, history: ScriptHistory) => void
  /**
   * Forgets the history of a script right away.
   *
   * @param key The key of the history.
   */
  readonly forgetOf: (key: string) => void
  /**
   * Writes what is waiting, right away.
   */
  readonly flush: () => void
  /**
   * Writes what is waiting and stops the collection (the dialog closes).
   */
  readonly stop: () => void
}

/**
 * Builds the writer of the histories of a dialog.
 *
 * @param store The store the records go into.
 * @param delay How long the writes wait, in milliseconds.
 *
 * @returns The writer of the dialog.
 */
export function createScriptHistoryWriter(
  store: Pick<ScriptHistoryStore, 'writeOf' | 'forgetOf'>,
  delay: number = WRITE_DELAY_IN_MS,
): ScriptHistoryWriter {
  const pending = new Map<string, ScriptHistory>()
  let timer: ReturnType<typeof setTimeout> | undefined

  /**
   * Writes the collected histories and empties the collection.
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

    for (const [key, history] of records) {
      store.writeOf(key, history)
    }
  }

  return {
    saveOf(key: string, history: ScriptHistory): void {
      pending.set(key, history)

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
