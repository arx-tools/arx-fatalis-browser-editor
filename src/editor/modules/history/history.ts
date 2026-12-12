import { computed, shallowRef, type ComputedRef, type ShallowRef } from 'vue'
import type { HistoryRecord } from './records/types.ts'

/**
 * How many steps the history keeps, the oldest falling out.
 *
 * @remarks
 * This is the one place to change it: the store trims itself to this depth, so a longer session does not grow
 * without a bound. A step stores **what changed**, not a snapshot of the level (a snapshot of level 11 is ~100 MB,
 * a delete of a few faces is a few kilobytes), so a hundred steps stay small.
 */
export const HISTORY_DEPTH = 100

/**
 * One step the history can take back.
 *
 * @remarks
 * A command holds the **inverse** of what it does, and both halves are the command's own business: it captures what
 * it needs when it is built (the polygons a delete takes out, the old value of a field a modify changes), so the
 * map is only touched through these two calls.
 *
 * That is the contract the editing rounds follow: **every** change of the level goes through a command, and the
 * editor calls {@link History.run} — never the map directly. A change that is not a command can not be undone, and
 * it would make the steps after it wrong.
 */
export type HistoryCommand = {
  /**
   * What the step is called, for the notes and a later panel: `Delete 3 face(s)`.
   */
  readonly label: string
  /**
   * The step the way a JSON can hold it, so the history can be written down later.
   *
   * @remarks
   * The two forms describe the same step and are made together ({@link commandOf} builds both from the record), so
   * what the editor can undo is exactly what it can store — a step that can not be written down would be lost on a
   * reload without anyone noticing.
   */
  readonly record: HistoryRecord
  /**
   * Does the change.
   *
   * @remarks
   * It is called once when the command is run, and again on every redo.
   */
  apply(): void
  /**
   * Takes the change back: the exact inverse of {@link apply}.
   */
  revert(): void
  /**
   * Whether the step changes metadata of the level, and not the level itself.
   *
   * @remarks
   * A step of a name or of a group has no polygon indices, so it is not replayed on the level: the store it changes is
   * written down on its own (the browser, and the zip of the export), and the step is only here for the undo of the
   * session. The records of the metadata steps are not persisted with the level, and a reload starts the undo chain of
   * the names and the groups again (their state is what the store kept).
   */
  readonly metadata?: boolean
}

/**
 * The undo and redo stacks of the editor.
 */
export type History = {
  /**
   * The steps that can be taken back, the newest last.
   */
  readonly undoStack: ShallowRef<readonly HistoryCommand[]>
  /**
   * The steps that can be made again, the newest last.
   */
  readonly redoStack: ShallowRef<readonly HistoryCommand[]>
  readonly canUndo: ComputedRef<boolean>
  readonly canRedo: ComputedRef<boolean>
  /**
   * Every step that can be taken back, in the shape a JSON can hold.
   *
   * @remarks
   * The persistence reads this (and the compaction of it, if the stored form is the net result instead of the steps).
   */
  readonly records: ComputedRef<readonly HistoryRecord[]>
  /**
   * Whether the level differs from the one that was loaded.
   *
   * @remarks
   * It is worked out from the stack: all the steps taken back means the level is the one of the files again. It is
   * the signal of a later export (`Save` asks before it throws the work away), and the persistence can show "there is
   * something to keep" from the same place.
   *
   * A **save** would need a marker in the stack (the steps before the save are not unsaved work any more); there is
   * no save yet, so the simple form is enough.
   */
  readonly edited: ComputedRef<boolean>
  readonly run: (command: HistoryCommand) => void
  readonly undo: () => void
  readonly redo: () => void
  /**
   * Drops every step, both ways.
   *
   * @remarks
   * The editor calls it when another level is loaded: the steps of the previous level are not the steps of this one.
   */
  readonly clear: () => void
  /**
   * Drops the steps that change the level, and keeps the metadata steps (the names, the groups, the `.rooms` source).
   *
   * @remarks
   * A rebuild of the level from the `.rooms` source replaces every polygon, so the steps of the level before it point at
   * faces that are gone. The metadata steps are not indices of the level: the names, the groups and the source of the
   * editor stay, so the undo of the source can go back to it (2026-12-07, the owner).
   */
  readonly dropLevelSteps: () => void
  /**
   * Puts a step on the undo side without running it.
   *
   * @remarks
   * A reload replays the stored steps, but a metadata step (a name, a group) is not replayed on the level: its store
   * comes back from the browser or the zip, so applying it again would repeat a rename. The step is put back on the
   * stack instead, and its halves run when the author undoes or redoes it.
   *
   * @param command The step to put back.
   */
  readonly restoreApplied: (command: HistoryCommand) => void
  readonly restoreUndone: (command: HistoryCommand) => void
  /**
   * Drops the steps that can be made again.
   *
   * @remarks
   * A step that is put on the stack without running it (a change of the `.rooms` source, whose text is already in the
   * field) would keep the redo of an older branch: an edit after an undo is a new branch, the way a run drops the redo.
   */
  readonly dropRedo: () => void
}

/**
 * Builds the history of the editor.
 *
 * @returns The empty history, with {@link HISTORY_DEPTH} as its depth.
 */
export function createHistory(): History {
  const undoStack = shallowRef<readonly HistoryCommand[]>([])
  const redoStack = shallowRef<readonly HistoryCommand[]>([])

  return {
    undoStack,
    redoStack,
    canUndo: computed(() => {
      return undoStack.value.length > 0
    }),
    canRedo: computed(() => {
      return redoStack.value.length > 0
    }),
    records: computed(() => {
      return undoStack.value.map((command) => {
        return command.record
      })
    }),
    edited: computed(() => {
      return undoStack.value.length > 0
    }),
    run: (command: HistoryCommand): void => {
      command.apply()

      // the newest step is the last one, and the steps that were undone are gone: the branch they led to is not the
      // one the editor is on any more
      undoStack.value = [...undoStack.value, command].slice(-HISTORY_DEPTH)
      redoStack.value = []
    },
    undo: (): void => {
      const command = undoStack.value.at(-1)

      if (command === undefined) {
        return
      }

      command.revert()
      undoStack.value = undoStack.value.slice(0, -1)
      redoStack.value = [...redoStack.value, command]
    },
    redo: (): void => {
      const command = redoStack.value.at(-1)

      if (command === undefined) {
        return
      }

      command.apply()
      redoStack.value = redoStack.value.slice(0, -1)
      undoStack.value = [...undoStack.value, command].slice(-HISTORY_DEPTH)
    },
    clear: (): void => {
      undoStack.value = []
      redoStack.value = []
    },
    dropLevelSteps: (): void => {
      undoStack.value = undoStack.value.filter((command) => {
        return command.metadata === true
      })
      redoStack.value = redoStack.value.filter((command) => {
        return command.metadata === true
      })
    },
    restoreApplied: (command: HistoryCommand): void => {
      undoStack.value = [...undoStack.value, command].slice(-HISTORY_DEPTH)
    },
    restoreUndone: (command: HistoryCommand): void => {
      redoStack.value = [...redoStack.value, command]
    },
    dropRedo: (): void => {
      redoStack.value = []
    },
  }
}

/**
 * The history of the editor: one store, shared by the keys, the help and the later panels.
 */
export const history = createHistory()

/**
 * Builds the step of a stored metadata record: a name, a group.
 *
 * @remarks
 * The store that owns the metadata registers its builder at the start, so the replay of the steps of a level can put the
 * metadata steps back on the stacks without knowing which module keeps them.
 */
export type MetadataCommandBuilder = (record: HistoryRecord) => HistoryCommand | undefined

/**
 * The builders of the metadata records, by the module that owns the store.
 */
const metadataBuilders: MetadataCommandBuilder[] = []

/**
 * Registers the builder of a module's metadata records.
 *
 * @param builder The builder, which gives `undefined` for a record of another module.
 */
export function onMetadataStep(builder: MetadataCommandBuilder): void {
  metadataBuilders.push(builder)
}

/**
 * Builds the step of a stored metadata record.
 *
 * @param record The stored record.
 *
 * @returns The step, or `undefined` when no store knows the record (a level step, or one of another build).
 */
export function metadataCommandOf(record: HistoryRecord): HistoryCommand | undefined {
  for (const builder of metadataBuilders) {
    const command = builder(record)

    if (command !== undefined) {
      return command
    }
  }

  return undefined
}

/**
 * Runs a step that changes metadata of the level (a name, a group), and not the level itself.
 *
 * @remarks
 * The step goes on the stack like any other, so the undo takes the names and the groups in the order the author made
 * them; the revision of the level is not bumped (no view draws the metadata), and {@link HistoryCommand.metadata} keeps
 * the record out of the stored steps of the level.
 *
 * @param command The step to run.
 */
export function runMetadataStep(command: HistoryCommand): void {
  history.run({ ...command, metadata: true })
}
