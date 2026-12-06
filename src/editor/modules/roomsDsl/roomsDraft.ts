import { reportProblem } from '../persistedRef/persistenceProblems.ts'
import { checkStorage, getLocalStorage, type StorageLike } from '../persistedRef/storage.ts'

/**
 * The prefix of the key of one `.rooms` draft.
 *
 * @remarks
 * The key carries the fingerprint of the level, the way an edit of a script does (`roomsDraft:1a2b3c4d`): a draft
 * belongs to the level it was typed on, so the same editor on another level opens another draft.
 */
export const ROOMS_DRAFT_KEY_PREFIX = 'roomsDraft:'

/**
 * The key the problems of the storage of the drafts are reported under.
 */
const PROBLEM_KEY = 'roomsDraft'

/**
 * How long the writes of a draft wait, in milliseconds.
 *
 * @remarks
 * A keystroke would be a write of the whole text, and the storage is synchronous: the writes are collected and one
 * write happens in this window, the way the camera pose and the edits of the scripts are written.
 */
const WRITE_DELAY_IN_MS = 300

/**
 * Puts the text of the editor under a key of the level it was typed on, so a level swap opens another draft.
 *
 * @param levelFingerprint The fingerprint of the scene of the level.
 */
export function roomsDraftKeyOf(levelFingerprint: string): string {
  return `${ROOMS_DRAFT_KEY_PREFIX}${levelFingerprint}`
}

/**
 * Reads the `.rooms` draft of a level.
 *
 * @remarks
 * A missing storage, an unreadable one and an empty draft all give back an empty text: the editor starts from a blank
 * page, and only the bar of the shell says that the text will not survive a reload.
 *
 * @param levelFingerprint The fingerprint of the scene of the level.
 * @param storage The storage of the browser, the `localStorage` by default.
 *
 * @returns The text of the draft, or an empty string when there is none.
 */
export function readRoomsDraft(
  levelFingerprint: string,
  storage: StorageLike | undefined = getLocalStorage(undefined),
): string {
  if (storage === undefined) {
    return ''
  }

  checkStorage(PROBLEM_KEY, storage)

  let text: string | null

  try {
    text = storage.getItem(roomsDraftKeyOf(levelFingerprint))
  } catch {
    reportProblem(PROBLEM_KEY, 'localStorage', 'the browser storage can not be read, the .rooms draft stays here')

    return ''
  }

  return text ?? ''
}

/**
 * Writes the `.rooms` draft of a level.
 *
 * @remarks
 * An empty text drops the record instead of writing one: a cleared editor is a page the author has not written on yet,
 * and a record of it would be a draft that opens nothing. A storage that is blocked or full keeps the text of the
 * session in the memory of the page and says so once.
 *
 * @param levelFingerprint The fingerprint of the scene of the level.
 * @param text The text of the editor.
 * @param storage The storage of the browser, the `localStorage` by default.
 */
export function writeRoomsDraft(
  levelFingerprint: string,
  text: string,
  storage: StorageLike | undefined = getLocalStorage(undefined),
): void {
  if (storage === undefined) {
    reportProblem(PROBLEM_KEY, 'localStorage', 'the browser storage is not available, the .rooms draft stays here')

    return
  }

  try {
    if (text === '') {
      storage.removeItem(roomsDraftKeyOf(levelFingerprint))

      return
    }

    storage.setItem(roomsDraftKeyOf(levelFingerprint), text)
  } catch {
    reportProblem(PROBLEM_KEY, 'localStorage', 'the browser storage is full, the .rooms draft is not kept')
  }
}

/**
 * Collects the writes of one draft, so a keystroke does not write the storage.
 */
export type RoomsDraftWriter = {
  /**
   * Saves a text after the quiet window, dropping the one it waited on.
   *
   * @param text The text of the editor.
   */
  readonly write: (text: string) => void
  /**
   * Writes what is waiting, right away.
   */
  readonly flush: () => void
  /**
   * Writes what is waiting and stops the collection (the widget goes away).
   */
  readonly stop: () => void
}

/**
 * Builds the writer of one draft.
 *
 * @param levelFingerprint The fingerprint of the scene of the level.
 * @param storage The storage of the browser, the `localStorage` by default.
 * @param delayInMs How long the writes wait, in milliseconds.
 *
 * @returns The writer of the widget.
 */
export function createRoomsDraftWriter(
  levelFingerprint: string,
  storage: StorageLike | undefined = getLocalStorage(undefined),
  delayInMs: number = WRITE_DELAY_IN_MS,
): RoomsDraftWriter {
  let pending: string | undefined
  let timer: ReturnType<typeof setTimeout> | undefined

  /**
   * Clears the timer of the wait, when one runs.
   */
  function clearTimer(): void {
    if (timer === undefined) {
      return
    }

    clearTimeout(timer)
    timer = undefined
  }

  /**
   * Writes the text the writer waits on, and forgets it.
   */
  function writePending(): void {
    if (pending === undefined) {
      return
    }

    const text = pending

    pending = undefined
    writeRoomsDraft(levelFingerprint, text, storage)
  }

  /**
   * Writes what is waiting, right away.
   */
  function flush(): void {
    clearTimer()
    writePending()
  }

  return {
    write(text: string): void {
      pending = text
      clearTimer()
      timer = setTimeout(() => {
        timer = undefined
        writePending()
      }, delayInMs)
    },
    flush,
    stop(): void {
      flush()
    },
  }
}

/**
 * The numbers the status bar of the `.rooms` editor shows.
 */
export type RoomsDraftStatistics = {
  /**
   * The number of the lines of the text, `0` for an empty one.
   */
  readonly lines: number
  /**
   * The number of the characters of the text.
   */
  readonly characters: number
}

/**
 * Counts the lines and the characters of a draft.
 *
 * @remarks
 * The line ends of the editor are newlines (the textarea writes one), so a line is counted by them: a text without one
 * is a single line, and the empty text a page the author has not written on yet.
 *
 * @param text The text of the editor.
 *
 * @returns The numbers of the status bar.
 */
export function draftStatisticsOf(text: string): RoomsDraftStatistics {
  if (text === '') {
    return { lines: 0, characters: 0 }
  }

  return { lines: text.split('\n').length, characters: text.length }
}
