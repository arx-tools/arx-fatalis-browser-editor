import type { FoldMark } from '../editorText/foldBlocks.ts'
import { reportProblem } from '../persistedRef/persistenceProblems.ts'
import { getLocalStorage, type StorageLike } from '../persistedRef/storage.ts'
import { t as tr } from '../i18n/i18n.ts'

/**
 * The prefix of the key of the folds of one `.rooms` source.
 *
 * @remarks
 * The key carries the fingerprint of the level, the way the draft does (`roomsFolds:1a2b3c4d`): the folds belong to
 * the source of the level they were made on, so another level opens with the folds of its own.
 */
export const ROOMS_FOLDS_KEY_PREFIX = 'roomsFolds:'

/**
 * The key the problems of the storage of the folds are reported under.
 */
const PROBLEM_KEY = 'roomsFolds'

/**
 * The key of the folds of a level.
 *
 * @param levelFingerprint The fingerprint of the scene of the level.
 *
 * @returns The key the folds of the level are stored under.
 */
export function roomsFoldsKeyOf(levelFingerprint: string): string {
  return `${ROOMS_FOLDS_KEY_PREFIX}${levelFingerprint}`
}

/**
 * Tells whether a value read from the storage is a mark of a fold.
 *
 * @param value The value to read.
 *
 * @returns True when the value has a line and a text.
 */
function isFoldMark(value: unknown): value is FoldMark {
  if (typeof value !== 'object' || value === null) {
    return false
  }

  const mark = value as { line?: unknown; text?: unknown }

  return typeof mark.line === 'number' && Number.isSafeInteger(mark.line) && typeof mark.text === 'string'
}

/**
 * Reads the folds of a level.
 *
 * @remarks
 * A missing storage, an unreadable one and a value that is not a list of marks all give no fold: the source opens
 * uncollapsed, and the author closes the blocks again.
 *
 * @param levelFingerprint The fingerprint of the scene of the level.
 * @param storage The storage of the browser, the `localStorage` by default.
 *
 * @returns The marks of the folds of the level.
 */
export function readRoomsFolds(
  levelFingerprint: string,
  storage: StorageLike | undefined = getLocalStorage(undefined),
): FoldMark[] {
  if (storage === undefined) {
    return []
  }

  let raw: string | null

  try {
    raw = storage.getItem(roomsFoldsKeyOf(levelFingerprint))
  } catch {
    reportProblem(
      PROBLEM_KEY,
      'localStorage',
      tr('ui.modules.roomsDsl.foldStorage.theBrowserStorageCanNotBeReadTheFoldsOfTheSourceAreLost'),
    )

    return []
  }

  if (raw === null || raw === '') {
    return []
  }

  try {
    const parsed: unknown = JSON.parse(raw)

    if (!Array.isArray(parsed)) {
      return []
    }

    return parsed.filter(isFoldMark)
  } catch {
    return []
  }
}

/**
 * Writes the folds of a level.
 *
 * @remarks
 * No fold drops the record: a source opened up to the last block is a source without a state to bring back. A storage
 * that is blocked or full keeps the folds of the session in the memory of the page and says so once.
 *
 * @param levelFingerprint The fingerprint of the scene of the level.
 * @param folds The marks of the folds of the level.
 * @param storage The storage of the browser, the `localStorage` by default.
 */
export function writeRoomsFolds(
  levelFingerprint: string,
  folds: readonly FoldMark[],
  storage: StorageLike | undefined = getLocalStorage(undefined),
): void {
  if (storage === undefined) {
    reportProblem(
      PROBLEM_KEY,
      'localStorage',
      tr('ui.modules.roomsDsl.foldStorage.theBrowserStorageIsNotAvailableTheFoldsOfTheSourceAreNotKept'),
    )

    return
  }

  try {
    if (folds.length === 0) {
      storage.removeItem(roomsFoldsKeyOf(levelFingerprint))

      return
    }

    storage.setItem(roomsFoldsKeyOf(levelFingerprint), JSON.stringify(folds))
  } catch {
    reportProblem(
      PROBLEM_KEY,
      'localStorage',
      tr('ui.modules.roomsDsl.foldStorage.theBrowserStorageIsFullTheFoldsOfTheSourceAreNotKept'),
    )
  }
}
