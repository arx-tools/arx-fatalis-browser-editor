import { computed, nextTick, onBeforeUnmount, ref, watch, type ComputedRef, type Ref } from 'vue'
import { levelStore } from '../../../modules/level/edit/levelStore.ts'
import { currentMapId, levelOpened } from '../../../modules/level/source/maps.ts'
import type { CodeDiagnostic } from '../../../modules/editorText/diagnostics.ts'
import type { FoldMark } from '../../../modules/editorText/foldBlocks.ts'
import { lineColumnOf } from '../../../modules/editorText/lines.ts'
import type { RoomsLineElement } from '../../../../generator/roomsDsl/build.ts'
import { history } from '../../../modules/history/history.ts'
import { dropStoredHistory } from '../../../modules/history/mapHistoryStorage.ts'
import {
  cancelPendingHistoryAction,
  redoLastStep,
  saveMapHistory,
  undoLastStep,
} from '../../../modules/level/edit/editing.ts'
import { registerLevelTexture } from '../../../modules/level/edit/levelTextures.ts'
import {
  createRoomsSourceRecord,
  changeOfSources,
  changedSourceOf,
  isChangeOfSource,
  type RoomsSourceChange,
  type RoomsSourceFolds,
} from '../../../modules/history/records/roomsSource.ts'
import {
  createRoomsDraftWriter,
  readRoomsDraft,
  writeRoomsDraft,
  type RoomsDraftWriter,
} from '../../../modules/roomsDsl/roomsDraft.ts'
import { readRoomsFolds, writeRoomsFolds } from '../../../modules/roomsDsl/foldStorage.ts'
import { rebuildLevelFromRooms, roomsSourceDiagnostics } from '../../../modules/roomsDsl/liveRooms.ts'
import {
  clearRoomsSourceHistoryHooks,
  clearRoomsSourceApplier,
  roomsSourceCommandOf,
  setRoomsSourceHistoryHooks,
  setRoomsSourceApplier,
  type RoomsSourceHistoryHooks,
} from '../../../modules/roomsDsl/sourceHistory.ts'
import { bytesOf, entryOfName } from '../../../modules/textures/textureCatalog.ts'
import { textureTokensOf } from '../../../modules/roomsDsl/textureTokens.ts'
import { t as tr } from '../../../modules/i18n/i18n.ts'

/**
 * The editor of the field, as much as the source logic reads and writes of it.
 */
export type RoomsSourceEditorCore = {
  /**
   * The place of the caret, as an offset from the start of the text.
   */
  readonly caretOffset: () => number
  /**
   * Replaces a range of the text with a new piece.
   */
  readonly replaceRange: (from: number, to: number, text: string, focus: boolean) => void
  /**
   * Puts the folds of the source in the field.
   */
  readonly setFolds: (marks: readonly FoldMark[]) => void
  /**
   * Puts the caret on a line and a column.
   */
  readonly revealPosition: (line: number, column?: number, focus?: boolean) => void
}

/**
 * What the source composable reads and writes of the widget.
 */
export type RoomsSourceEditorContext = {
  /**
   * The text of the editor.
   */
  readonly text: Ref<string>
  /**
   * The folds of the source the author left collapsed.
   */
  readonly folds: Ref<readonly FoldMark[]>
  /**
   * Whether the source is putting back the steps of the history in one batch.
   */
  readonly isResettingHistory: Ref<boolean>
  /**
   * The fingerprint of the level the widget edits.
   */
  readonly fingerprint: ComputedRef<string | undefined>
  /**
   * The source the level was built from.
   */
  readonly levelSource: ComputedRef<string>
  /**
   * Whether the level has a source of its own.
   */
  readonly hasLevelSource: ComputedRef<boolean>
  /**
   * Whether the source adds to the level of its files, instead of replacing it.
   */
  readonly sourceAddsToLevel: ComputedRef<boolean>
  /**
   * The line of every room of the last level the source built.
   */
  readonly roomLines: Ref<ReadonlyArray<number | undefined>>
  /**
   * The number of the lights of the level before the lights of the source.
   */
  readonly lightOffset: Ref<number>
  /**
   * The element of every line of the last level the source built.
   */
  readonly elements: Ref<readonly RoomsLineElement[]>
  /**
   * The problems of the last rebuild.
   */
  readonly diagnostics: Ref<readonly CodeDiagnostic[]>
  /**
   * The message of the last rebuild, when the source was not a level.
   */
  readonly rebuildError: Ref<string>
  /**
   * The editor of the field, or `null` before it mounts.
   */
  readonly editorOf: () => RoomsSourceEditorCore | null | undefined
}

/**
 * What the source composable gives the widget.
 */
export type RoomsSourceEditor = {
  /**
   * Whether the dialog of the reset is open.
   */
  readonly isResetOpen: Ref<boolean>
  /**
   * Whether there is a reset to do: the source differs from the level's own, or the level has steps in its history.
   */
  readonly canResetSource: ComputedRef<boolean>
  /**
   * The tooltip of the reset button.
   */
  readonly resetTooltip: ComputedRef<string>
  /**
   * The first sentence of the dialog of the reset.
   */
  readonly resetExplanation: ComputedRef<string>
  /**
   * Opens the dialog of the reset.
   */
  readonly openResetSource: () => void
  /**
   * Closes the dialog of the reset without touching the text.
   */
  readonly closeResetSource: () => void
  /**
   * Puts the source of the level back, and drops the editing of it.
   */
  readonly resetSource: () => void
  /**
   * Takes a change of the field into the text, and into the storage after the quiet window.
   */
  readonly onText: (value: string) => void
  /**
   * Takes the folds of the field into the storage of the level.
   */
  readonly onFolds: (value: readonly FoldMark[]) => void
  /**
   * Takes the folds of the field on both sides of a change of the text.
   */
  readonly onEditFolds: (before: readonly FoldMark[], after: readonly FoldMark[]) => void
  /**
   * Takes the last step of the level back.
   */
  readonly undoInEditor: () => void
  /**
   * Makes the last step of the level again.
   */
  readonly redoInEditor: () => void
}

/**
 * The source of the `.rooms` editor: the rebuild, the history and the reset of it.
 *
 * @remarks
 * The history of the level and the text of the source are one: a step of the level changes the source, and a change of
 * the source is a step of the level. The rebuild turns the text into the level, the queue applies the steps of the
 * history to the editor one after the other, and the reset puts the source of the level back in one batch.
 *
 * @param context The text, the folds, the rebuild targets and the editor of the widget.
 *
 * @returns The reset dialog and the handlers of the editor.
 */
export function useRoomsSourceEditor(context: RoomsSourceEditorContext): RoomsSourceEditor {
  const {
    text,
    folds,
    isResettingHistory,
    fingerprint,
    levelSource,
    hasLevelSource,
    sourceAddsToLevel,
    roomLines,
    lightOffset,
    elements,
    diagnostics,
    rebuildError,
    editorOf,
  } = context

  /**
   * The writer of the draft, while there is a level.
   */
  let writer: RoomsDraftWriter | undefined

  /**
   * How long the editor waits after the last keystroke before it rebuilds the level, in milliseconds.
   *
   * @remarks
   * The level of a source is the source: every keystroke is a new level, and a rebuild on every one of them would cut the
   * geometry under the author (and the history, and the selection) at the pace of the typing. The wait is the pause of the
   * author, the same idea as the draft writer's window (2026-12-05, the owner: 500 ms).
   */
  const REBUILD_DELAY_IN_MS = 500

  /**
   * The wait of the rebuild, while the author types.
   */
  let rebuildTimer: ReturnType<typeof setTimeout> | undefined

  /**
   * Whether a rebuild is running: it bakes and paints the level, and the next one waits for it.
   */
  let applying = false

  /**
   * Whether a keystroke came while a rebuild was running: the last one runs again when it is done.
   */
  let queued = false

  /**
   * How many rebuilds were started: the one of a level the author left must not write its message over the next one.
   *
   * @remarks
   * A rebuild bakes the light of the new level, and the bake runs in chunks: an author who types further starts a newer
   * rebuild before the old one answers. The count tells the answer of the older rebuild apart, and it is bumped on a new
   * level too, so a level switch drops the bake of the level before it.
   */
  let applyCount = 0

  /**
   * The source of the last level the editor built: the `from` of the next step of the history, and the source an undo
   * goes back to.
   */
  let lastAppliedSource = ''

  /**
   * The source of a step of the history that is being applied: the rebuild it starts does not record a step of its own.
   */
  let historySource: string | undefined

  /**
   * The place of the caret after the last edit of the source, as an offset from the start of the text.
   *
   * @remarks
   * The step of the source takes the caret with the text, so an undo or a redo puts it back on the place of the change:
   * the caret of the author follows the edit, and the scroll of a large source shows the line that changed (TODO 425).
   * The rebuild reads the caret when it starts, so a keystroke that came while a rebuild was running keeps its own.
   */
  let editCaret: number | undefined

  /**
   * The folds of the source before and after the pending edit, as the field reported them.
   */
  let editFoldsBefore: readonly FoldMark[] | undefined

  /**
   * The folds of the source after the pending edit, as the field reported them.
   */
  let editFoldsAfter: readonly FoldMark[] | undefined

  /**
   * Puts the textures the source names into the paint of the level, so the rebuild of a step never draws the placeholder
   * of the generator for a frame.
   *
   * @param source The source the step brings back.
   */
  async function paintTexturesOf(source: string): Promise<void> {
    for (const token of textureTokensOf(source)) {
      if (token.source === 'off') {
        continue
      }

      const entry = entryOfName(token.name)

      if (entry === undefined) {
        continue
      }

      const bytes = await bytesOf(entry)

      if (bytes !== undefined) {
        await registerLevelTexture(entry.name, bytes)
      }
    }
  }

  /**
   * A change of the source the history asked for.
   */
  type PendingSourceStep = {
    readonly change: RoomsSourceChange
    readonly caret: number
    readonly folds?: readonly FoldMark[]
  }

  /**
   * The changes of the source the history asked for, in the order it asked.
   *
   * @remarks
   * A step of the source paints the textures it names before it writes the text, and that paint is a read of the files: the
   * step is not applied in the tick that asked for it. The **reset** of the history takes every step back in one loop, and
   * the steps would all read the text of the step before the first one, so the changes after the first one would not stand
   * on it (2026-12-14, the owner: the reset of the history left the source of a level of the files at its second step).
   * The queue is what applies the changes one after the other.
   */
  let pendingSteps: PendingSourceStep[] = []

  /**
   * Whether the history reset is collecting its source changes.
   */
  let sourceResetActive = false

  /**
   * The generation of the history reset: a level switch or another reset drops the batch that is still waiting.
   */
  let sourceResetToken = 0

  /**
   * Whether the queue of the steps of the source is running.
   */
  let isApplyingSteps = false

  /**
   * The waiters of the rebuild: they are let go when the level has its last rebuild.
   */
  const rebuildIdleWaiters: Array<() => void> = []

  /**
   * Puts the folds of a step of the history on the source.
   *
   * @param target The folds of the step, when it kept them.
   */
  function applyTargetFolds(target: readonly FoldMark[] | undefined): void {
    if (target === undefined) {
      return
    }

    folds.value = target

    const level = fingerprint.value

    if (level !== undefined) {
      writeRoomsFolds(level, target)
    }

    editorOf()?.setFolds(target)
  }

  /**
   * Puts a change of the history on the editor, and rebuilds the level from it.
   *
   * @remarks
   * The step of the source keeps the change of the text and not the text itself, so it applies to the source the editor
   * has now: that is what makes a hundred steps small enough to be written down with the level. A change the text of the
   * editor does not stand on (the draft moved since the step) is not applied to it: the step would write its piece to the
   * wrong place.
   *
   * @param change The change the step makes, in the direction the step goes.
   * @param caret The place of the caret in the source after the change, as an offset from the start of the text.
   * @param targetFolds The folds of the source after the change, when the step kept them.
   */
  async function applyOneSourceStep(
    change: RoomsSourceChange,
    caret: number,
    targetFolds?: readonly FoldMark[],
  ): Promise<void> {
    if (!isChangeOfSource(text.value, change)) {
      console.warn('[rooms] a step of the source does not stand on the text of the editor, it was not applied.')

      return
    }

    const source = changedSourceOf(text.value, change)

    if (text.value === source) {
      return
    }

    // the faces of the source the step brings back must find their textures in the paint: without them the first frame
    // of the rebuild draws the placeholder of the generator (the jorge), the way a pick did before (2026-12-12, the
    // owner)
    await paintTexturesOf(source)

    // the text may have moved while the pictures arrived: the change is only written where it still stands
    if (!isChangeOfSource(text.value, change)) {
      return
    }

    historySource = source

    const editor = editorOf()

    if (editor === null || editor === undefined) {
      text.value = source
      writer?.write(source)
    } else {
      // the change goes into the field as the change it is, and not as a whole text: the code mirror maps the folds, the
      // selection and the scroll of the author through a change of the size of the step, where a text of the whole source
      // would drop the folds of the block the author collapsed (2026-12-13, the owner: the undo of the source lost the
      // fold)
      editor.replaceRange(change.at, change.at + change.removed.length, change.inserted, false)
    }

    applyTargetFolds(targetFolds)

    // the field wrote the change to the host, and the host's rebuild waits on its pause: the step runs the rebuild now,
    // the way a step of the history does (the `historySource` above keeps it out of the history)
    if (rebuildTimer !== undefined) {
      clearTimeout(rebuildTimer)
      rebuildTimer = undefined
    }

    // the step applies a source, and a source records a step: the two are a cycle, and the rebuild comes after this
    // function in the file
    // eslint-disable-next-line no-use-before-define -- the step applies a source, and the rebuild applies the step
    applySource()
    // the field writes the change under the pointer of the caret it moves: the step puts the caret on the place of the
    // change after the field is drawn
    nextTick(() => {
      const place = lineColumnOf(source, caret)

      editorOf()?.revealPosition(place.line, place.column)
    }).catch(() => {
      // the widget may go while the tick is on its way: there is no field to put the caret on
    })
  }

  /**
   * Applies the changes the history asked for, one after the other, until the queue is empty.
   */
  async function drainSourceSteps(): Promise<void> {
    isApplyingSteps = true

    try {
      while (pendingSteps.length > 0) {
        const step = pendingSteps.shift()

        if (step !== undefined) {
          await applyOneSourceStep(step.change, step.caret, step.folds)
        }
      }
    } finally {
      isApplyingSteps = false
    }
  }

  /**
   * Puts a change of the history on the editor, after the changes the history asked for before it.
   *
   * @param change The change the step makes, in the direction the step goes.
   * @param caret The place of the caret in the source after the change, as an offset from the start of the text.
   * @param targetFolds The folds of the source after the change, when the step kept them.
   */
  function applySourceFromHistory(change: RoomsSourceChange, caret: number, targetFolds?: readonly FoldMark[]): void {
    pendingSteps.push({ change, caret, folds: targetFolds })

    if (sourceResetActive) {
      return
    }

    if (!isApplyingSteps) {
      drainSourceSteps().catch((error: unknown) => {
        console.warn('[rooms] a step of the source could not be applied.', error)
      })
    }
  }

  /**
   * Records a change of the source in the history of the editor.
   *
   * @remarks
   * The source is already in the field: the step goes on the history **without running it** (`restoreApplied`). A step
   * that ran would write its source into the field, and the source of the step is the text the rebuild started from, not
   * the text of the moment: an author who typed while the rebuild was running would lose those characters, and the caret
   * of the field would jump to the end of the text it wrote (2026-12-08, the owner: the caret of a large `.rooms` source
   * jumped to the end while typing). The `apply` of the step runs on a redo, where the field has to follow it.
   *
   * @param from The source before the change.
   * @param to The source after the change.
   * @param cursor The place of the caret in the source after the change, as an offset from the start of the text.
   * @param sourceFolds The folds of the source before and after the change.
   */
  function recordSource(from: string, to: string, cursor: number, sourceFolds: RoomsSourceFolds = {}): void {
    const record = createRoomsSourceRecord(from, to, cursor, sourceFolds)
    const command = roomsSourceCommandOf(record)

    if (command === undefined) {
      return
    }

    // the step writes to the editor on the screen, not to the widget that recorded it: a layout switch remounts the
    // widget, and the undo of a step of before the switch must reach the new one (2026-12-12, the owner)
    history.restoreApplied(command)
    // an edit after an undo is a new branch: the redo of the older one goes, the way a step that runs drops it
    history.dropRedo()
  }

  /**
   * Rebuilds the level from the text right away, or says why it can not.
   */
  function applySource(): void {
    const map = levelStore.map.value

    if (map === undefined) {
      return
    }

    // the rebuild bakes the light and paints the textures of the level: a second one would write the level while the
    // first still reads it, so the last keystroke waits for it and runs once, with the text of that moment
    if (applying) {
      queued = true

      return
    }

    const source = text.value
    const fromHistory = historySource === source
    // the step of this rebuild takes the caret of the edit it was typed with: a keystroke that came while this rebuild was
    // running leaves its own caret for the next one
    const caret = editCaret ?? editorOf()?.caretOffset() ?? 0
    const foldsBefore = editFoldsBefore
    const foldsAfter = editFoldsAfter
    editCaret = undefined
    editFoldsBefore = undefined
    editFoldsAfter = undefined

    if (fromHistory) {
      historySource = undefined
    }

    applying = true
    applyCount = applyCount + 1
    const generation = applyCount

    // a level of the files has no source of its own: the text of the editor adds its rooms to the level, and the level's
    // own geometry stays (2026-12-13, the owner); a zip of a blank level keeps its own mode with the source
    rebuildLevelFromRooms(map, source, { additive: sourceAddsToLevel.value })
      .then((result) => {
        if (generation !== applyCount) {
          return
        }

        rebuildError.value = ''

        if (result.ok) {
          roomLines.value = result.roomLines
          lightOffset.value = result.lightOffset
          elements.value = result.elements
          diagnostics.value = result.diagnostics

          if (!fromHistory && source !== lastAppliedSource) {
            recordSource(lastAppliedSource, source, caret, { before: foldsBefore, after: foldsAfter })
          }

          lastAppliedSource = source
        } else {
          diagnostics.value = result.diagnostics
          rebuildError.value = result.message
        }
      })
      .catch((error: unknown) => {
        if (generation !== applyCount) {
          return
        }

        diagnostics.value = []

        if (error instanceof Error) {
          rebuildError.value = error.message

          return
        }

        rebuildError.value = tr('roomsEditor.rebuildFailed')
      })
      .finally(() => {
        applying = false

        if (queued) {
          queued = false
          applySource()

          return
        }

        for (const resolve of rebuildIdleWaiters.splice(0)) {
          resolve()
        }
      })
  }

  /**
   * Waits until the level has its last rebuild.
   *
   * @returns A promise that resolves when no rebuild is running or waiting.
   */
  async function whenRebuildIdle(): Promise<void> {
    if (!applying) {
      return
    }

    await new Promise<void>((resolve) => {
      rebuildIdleWaiters.push(resolve)
    })
  }

  /**
   * Tells whether the source of the editor is still being applied.
   *
   * @returns True when another history action can not start now.
   */
  function isSourceHistoryBusy(): boolean {
    return isApplyingSteps || pendingSteps.length > 0 || sourceResetActive || isResettingHistory.value
  }

  /**
   * Starts collecting the changes of a history reset.
   */
  function beginSourceHistoryReset(): void {
    sourceResetActive = true
  }

  /**
   * Puts the source of a history reset on the level in one change and one rebuild.
   *
   * @remarks
   * The reset of the history has already moved every step to the redo stack: this is only the source on the screen. The
   * steps are applied to the text one after the other, with the same check the one-step applier uses, and the result is
   * written as one change. The field is covered and locked while the text, the textures and the rebuild take their time,
   * so the author can not type into a source that is about to be replaced.
   *
   * @param steps The changes the reset collected, in the order the history asked.
   */
  async function applySourceResetBatch(steps: readonly PendingSourceStep[]): Promise<void> {
    const token = sourceResetToken
    let finalSource = text.value
    let finalCaret: number | undefined
    let finalFolds: readonly FoldMark[] | undefined
    let changed = false

    for (const step of steps) {
      if (!isChangeOfSource(finalSource, step.change)) {
        console.warn('[rooms] a step of the source does not stand on the text of the editor, it was not applied.')

        continue
      }

      finalSource = changedSourceOf(finalSource, step.change)
      finalCaret = step.caret
      finalFolds = step.folds
      changed = true
    }

    if (!changed) {
      return
    }

    try {
      if (finalSource === text.value) {
        applyTargetFolds(finalFolds)
      } else {
        isResettingHistory.value = true

        // let the cover and the disabled field paint before the textures are read and the level is built
        await nextTick()

        if (token !== sourceResetToken) {
          return
        }

        await paintTexturesOf(finalSource)

        if (token !== sourceResetToken) {
          return
        }

        historySource = finalSource

        const editor = editorOf()
        const current = text.value
        const change = changeOfSources(current, finalSource)

        if (editor === null || editor === undefined) {
          text.value = finalSource
          writer?.write(finalSource)
        } else {
          editor.replaceRange(change.at, change.at + change.removed.length, change.inserted, false)
        }

        applyTargetFolds(finalFolds)

        if (rebuildTimer !== undefined) {
          clearTimeout(rebuildTimer)
          rebuildTimer = undefined
        }

        applySource()
        await whenRebuildIdle()
      }
    } finally {
      if (token === sourceResetToken) {
        isResettingHistory.value = false
      }
    }

    if (token !== sourceResetToken || finalCaret === undefined) {
      return
    }

    const place = lineColumnOf(finalSource, finalCaret)

    await nextTick()

    if (token !== sourceResetToken) {
      return
    }

    editorOf()?.revealPosition(place.line, place.column)
  }

  /**
   * Applies the changes a history reset collected in one batch.
   */
  function endSourceHistoryReset(): void {
    sourceResetActive = false

    if (pendingSteps.length === 0) {
      return
    }

    const steps = pendingSteps

    pendingSteps = []

    applySourceResetBatch(steps).catch((error: unknown) => {
      console.warn('[rooms] the reset of the history could not be applied.', error)
    })
  }

  /**
   * Puts the text of the moment on the history, when the wait of the rebuild still holds it.
   *
   * @remarks
   * The step of the source is recorded when the rebuild of it is done, and the rebuild waits for the pause of the author
   * (500 ms). An author who presses `Ctrl+Z` inside that pause expects to take the typing back: the text of the moment
   * goes on the history first, and the undo of the level takes that step. The rebuild runs behind the undo (a second
   * rebuild waits for the first), so the level follows the two changes the way it follows any other.
   */
  function commitPendingSource(): void {
    if (text.value === lastAppliedSource) {
      return
    }

    const caret = editCaret ?? editorOf()?.caretOffset() ?? text.value.length
    const foldsBefore = editFoldsBefore
    const foldsAfter = editFoldsAfter

    recordSource(lastAppliedSource, text.value, caret, { before: foldsBefore, after: foldsAfter })
    lastAppliedSource = text.value
    editCaret = undefined
    editFoldsBefore = undefined
    editFoldsAfter = undefined

    if (rebuildTimer !== undefined) {
      clearTimeout(rebuildTimer)
      rebuildTimer = undefined
    }

    applySource()
  }

  /**
   * Whether there is a reset to do: the source differs from the level's own, or the level has steps in its history.
   */
  const canResetSource = computed<boolean>(() => {
    return text.value !== levelSource.value || history.edited.value
  })

  /**
   * The tooltip of the reset button: what the reset of the level goes back to.
   *
   * @remarks
   * A blank level has a source of the editor's own, and the reset takes the text back to it. A level of the files has no
   * source: the reset takes the text away, and the level is the one of its files again (2026-12-14, the owner: the reset
   * was on the blank levels only, and a level of a zip had no way back to its files).
   */
  const resetTooltip = computed(() => {
    if (!canResetSource.value) {
      return tr('ui.components.widgets.RoomsEditorWidget.useRoomsSourceEditor.thereIsNothingToReset')
    }

    if (hasLevelSource.value) {
      return tr(
        'ui.components.widgets.RoomsEditorWidget.useRoomsSourceEditor.resetToTheSourceOfTheLevelAndDropTheUndoHistory',
      )
    }

    return tr(
      'ui.components.widgets.RoomsEditorWidget.useRoomsSourceEditor.resetToTheLevelOfItsFilesAndDropTheUndoHistory',
    )
  })

  /**
   * The first sentence of the dialog of the reset, which says what the reset goes back to.
   */
  const resetExplanation = computed(() => {
    if (hasLevelSource.value) {
      return tr(
        'ui.components.widgets.RoomsEditorWidget.useRoomsSourceEditor.theSourceGoesBackToTheSourceTheLevelWasBuiltFromTheSourceOfTheBlankLev',
      )
    }

    return tr(
      'ui.components.widgets.RoomsEditorWidget.useRoomsSourceEditor.theSourceGoesBackToTheLevelOfItsFilesTheRoomsTextGoesTheDraftOfTheLeve',
    )
  })

  /**
   * Whether the dialog of the reset is open.
   */
  const isResetOpen = ref(false)

  /**
   * Opens the dialog of the reset, which asks before the history of the level goes.
   */
  function openResetSource(): void {
    if (!canResetSource.value) {
      return
    }

    isResetOpen.value = true
  }

  /**
   * Closes the dialog of the reset without touching the text.
   */
  function closeResetSource(): void {
    isResetOpen.value = false
  }

  /**
   * Puts the source of the level back, and drops the editing of it.
   *
   * @remarks
   * The text of the source is the level, so the original of a blank level is the source the preset built it from, and the
   * original of a level of the files is **no source at all**: the level is the geometry of its files. The author asks for
   * a clean slate: the text goes back to that source, the draft of the level goes (the source of the level is the text
   * again), and the history of the map goes with it, so `Take every step back` can not walk back into the text that was
   * written before the reset (2026-12-12, 2026-12-14, the owner). The step is not undoable: the dialog says so.
   */
  function resetSource(): void {
    const level = fingerprint.value

    if (level === undefined) {
      return
    }

    // the source of the level: the preset of a blank level, and no text at all for a level of the files (the base of the
    // rebuild is the level of its files)
    const source = levelSource.value

    isResetOpen.value = false

    // the history the throttle still holds belongs to the source that goes
    cancelPendingHistoryAction()

    // the reset of the history that is still waiting belongs to the text that is going
    sourceResetToken = sourceResetToken + 1
    sourceResetActive = false
    isResettingHistory.value = false

    // a rebuild that was running when the reset came is the rebuild of the text that is going: it must not write its
    // step, its source or its problems after the reset (the history was cleared, and the text is the source of the level
    // now). The generation of the rebuilds is what drops it, and the rebuild of the reset waits behind it
    applyCount = applyCount + 1

    if (rebuildTimer !== undefined) {
      clearTimeout(rebuildTimer)
      rebuildTimer = undefined
    }

    // the steps of the source that wait for their turn are the steps of the text that is going, too
    pendingSteps = []

    // the history of the map is the history of the text that is going: it goes with the text, in the page and in the
    // storage of the map
    history.clear()
    saveMapHistory(currentMapId.value)
    dropStoredHistory(currentMapId.value)

    // the draft of the author was the text: the level's own source is the text now, so the draft goes (a draft equal to
    // the source would only be a second name of it)
    writer?.stop()
    writeRoomsDraft(level, currentMapId.value, '')
    writeRoomsFolds(level, [])
    folds.value = []

    // the rebuild of the source is the level, and the reset is where the history of it starts: no step is recorded for it
    historySource = source
    text.value = source
    rebuildError.value = ''
    diagnostics.value = []
    roomsSourceDiagnostics.value = []
    elements.value = []
    lastAppliedSource = source
    editCaret = 0
    editFoldsBefore = undefined
    editFoldsAfter = undefined
    applySource()

    nextTick(() => {
      editorOf()?.revealPosition(1, 1)
    }).catch(() => {
      // the widget may go while the tick is on its way: there is no field to put the caret on
    })
  }

  /**
   * Takes the last step of the level back, the way the undo button of the widget does.
   *
   * @remarks
   * The `Ctrl+Z` of the field of the source is the undo of the level, not one of the text: the two histories are one.
   * The action takes the pending typing into the history first, so the key takes it back.
   */
  function undoInEditor(): void {
    undoLastStep()
  }

  /**
   * Makes the last step of the level again, the way the redo button of the widget does.
   */
  function redoInEditor(): void {
    redoLastStep()
  }

  /**
   * Rebuilds the level from the text, after the quiet window.
   */
  function scheduleRebuild(): void {
    if (rebuildTimer !== undefined) {
      clearTimeout(rebuildTimer)
    }

    rebuildTimer = setTimeout(() => {
      rebuildTimer = undefined
      applySource()
    }, REBUILD_DELAY_IN_MS)
  }

  /**
   * Moves the editor to the draft of the level it follows.
   *
   * @remarks
   * The writer of the previous level is stopped first, so the last keystrokes land in the draft they were typed for.
   */
  function followLevel(): void {
    writer?.stop()
    writer = undefined

    // the reset of the history that is still waiting belongs to the level that is going
    sourceResetToken = sourceResetToken + 1
    sourceResetActive = false
    isResettingHistory.value = false

    applyCount = applyCount + 1
    queued = false

    if (rebuildTimer !== undefined) {
      clearTimeout(rebuildTimer)
      rebuildTimer = undefined
    }

    rebuildError.value = ''
    diagnostics.value = []
    roomsSourceDiagnostics.value = []
    elements.value = []
    historySource = undefined
    editCaret = undefined
    editFoldsBefore = undefined
    editFoldsAfter = undefined

    const level = fingerprint.value

    if (level === undefined) {
      text.value = ''
      folds.value = []
      lastAppliedSource = ''

      return
    }

    // the changes of the source that wait for their turn belong to the level before: the text of another level is not
    // theirs
    pendingSteps = []

    folds.value = readRoomsFolds(level)

    const draft = readRoomsDraft(level, currentMapId.value)

    if (draft === '') {
      text.value = levelSource.value
    } else {
      text.value = draft
    }

    lastAppliedSource = text.value
    writer = createRoomsDraftWriter(level, currentMapId.value)

    // the text is the source of the level: a draft the author left in the editor is the level they see after a reload, and
    // not the level of the files (2026-12-07, the owner). A custom map is built by opening the map, after the archive
    // seeds its draft, so the editor waits for that build instead of adding the source a second time.
    if (draft !== '' && draft !== levelSource.value && !currentMapId.value.startsWith('custom:')) {
      applySource()
    }
  }

  watch([fingerprint, levelSource, currentMapId], followLevel, { immediate: true })

  // an archive seeds the draft of its map after the map changed in the store: when that happens on an empty field, the
  // text arrives here, and the build of the map has already applied it
  watch(levelOpened, () => {
    const level = fingerprint.value

    if (level === undefined || text.value !== '') {
      return
    }

    const draft = readRoomsDraft(level, currentMapId.value)

    if (draft === '') {
      return
    }

    writer?.stop()
    text.value = draft
    lastAppliedSource = draft
    writer = createRoomsDraftWriter(level, currentMapId.value)
  })

  /**
   * Takes the folds of the field into the storage of the level.
   *
   * @param value The marks of the folds of the field.
   */
  function onFolds(value: readonly FoldMark[]): void {
    const level = fingerprint.value

    if (level === undefined) {
      return
    }

    writeRoomsFolds(level, value)
  }

  /**
   * Keeps the first of two values, when the first one is there.
   *
   * @param current The first value.
   * @param next The value when the first one is missing.
   *
   * @returns The first value, or the next when the first one is missing.
   */
  function firstOf<T>(current: T | undefined, next: T): T {
    return current ?? next
  }

  /**
   * Takes the folds of the field on both sides of a change of the text.
   *
   * @param before The folds before the change.
   * @param after The folds after the change.
   */
  function onEditFolds(before: readonly FoldMark[], after: readonly FoldMark[]): void {
    editFoldsBefore = firstOf(editFoldsBefore, before)

    editFoldsAfter = after
  }

  /**
   * Takes a change of the field into the text, and into the storage after the quiet window.
   *
   * @param value The text of the field.
   */
  function onText(value: string): void {
    text.value = value
    editCaret = editorOf()?.caretOffset()
    writer?.write(value)
    scheduleRebuild()
  }

  setRoomsSourceApplier(applySourceFromHistory)

  /**
   * The hooks the history actions of the level find the source of this editor with.
   */
  const sourceHistoryHooks: RoomsSourceHistoryHooks = {
    prepare: commitPendingSource,
    beginReset: beginSourceHistoryReset,
    endReset: endSourceHistoryReset,
    isBusy: isSourceHistoryBusy,
  }

  setRoomsSourceHistoryHooks(sourceHistoryHooks)

  onBeforeUnmount(() => {
    clearRoomsSourceApplier(applySourceFromHistory)
    clearRoomsSourceHistoryHooks(sourceHistoryHooks)
  })

  /**
   * Stops the source of the editor: the reset and the rebuild of the level that is going do not land after the widget.
   */
  onBeforeUnmount(() => {
    sourceResetToken = sourceResetToken + 1
    sourceResetActive = false
    isResettingHistory.value = false
    writer?.stop()

    if (rebuildTimer !== undefined) {
      clearTimeout(rebuildTimer)
    }
  })

  return {
    isResetOpen,
    canResetSource,
    resetTooltip,
    resetExplanation,
    openResetSource,
    closeResetSource,
    resetSource,
    onText,
    onFolds,
    onEditFolds,
    undoInEditor,
    redoInEditor,
  }
}
