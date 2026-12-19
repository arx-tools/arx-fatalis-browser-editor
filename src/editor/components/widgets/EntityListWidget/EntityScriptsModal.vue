<script setup lang="ts">
import { Redo2, Undo2, UndoDot } from 'lucide-vue-next'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import Modal from '../../Modal.vue'
import RowActionButton from '../../RowActionButton.vue'
import ScriptSourceBadge from '../../ScriptSourceBadge.vue'
import CodeEditorFooter from '../../codeEditor/CodeEditorFooter.vue'
import CodeMirrorEditor from '../../codeEditor/CodeMirrorEditor.vue'
import { zipFilesWithAssetsOf } from '../../../modules/level/assets/assetFiles.ts'
import { levelStore } from '../../../modules/level/edit/levelStore.ts'
import { readDataFile } from '../../../modules/level/source/dataDir.ts'
import { levelZipData } from '../../../modules/level/source/levelZip.ts'
import { zipFilesOf, type ZipFiles } from '../../../modules/level/source/zipFiles.ts'
import { aslWhitespace, type AslPanel } from '../../../modules/asl/editorPrefs.ts'
import type { CodeDiagnostic } from '../../../modules/editorText/diagnostics.ts'
import { lineCountOf } from '../../../modules/editorText/lines.ts'
import {
  createScriptEditWriter,
  normalizeScriptTextOf,
  sameScriptContentOf,
  scriptEditKeyOf,
  scriptEditStore,
  type ScriptEditWriter,
} from '../../../modules/asl/scriptEdits.ts'
import type { ScriptDialogPanelChange } from '../../../modules/entities/entityScriptDialog.ts'
import { aslCompletionSourceOf, commandTooltipsOf } from '../../../modules/asl/commandActions.ts'
import {
  canRedoOf,
  canUndoOf,
  createScriptHistory,
  createScriptHistoryWriter,
  redoOf,
  revertHistoryOf,
  scriptHistoryKeyOf,
  scriptHistoryStore,
  stateOf,
  undoOf,
  withScriptState,
  type ScriptHistory,
  type ScriptHistoryWriter,
} from '../../../modules/asl/scriptHistory.ts'
import { aslSegmentsOf, type AslSegment } from '../../../modules/asl/segments.ts'
import { aslSymbolsOf, definitionInOf, type AslSymbol } from '../../../modules/asl/sourceSymbols.ts'
import {
  definitionJumpsOf,
  renamesOf,
  variableTooltipsOf,
  type AslRenameRequest,
} from '../../../modules/asl/symbolActions.ts'
import { jumpTargetHighlightsOf, occurrenceHighlightsOf } from '../../../modules/asl/symbolHighlights.ts'

/**
 * The scripts of an entity, and the editor of them.
 *
 * @remarks
 * The game keeps two scripts for an entity: the one beside its model (the **main** script), and the one in a folder of
 * the four digit identifier of the instance (the **instance** script). The dialog shows them side by side, each in a
 * panel of its own that scrolls, so the author reads the ASL of an entity without leaving the editor (2026-12-03, the
 * owner).
 *
 * The panels are **editors**: the shared editor of the sources holds the text and draws the colors of the language
 * under it, piece by piece, from the tokens of {@link aslSegmentsOf} (2026-12-06, the owner: the one editor of the two).
 * The undo and the redo of a panel are the history of the script, not the history of the level (2026-12-04, the owner:
 * the two must not be mixed): the dialog keeps it per panel, with its buttons and its keys, and the browser storage keeps
 * it across the close of the dialog and a reload (2026-12-14, the owner).
 *
 * The text goes into the browser storage as the author types it ({@link scriptEditStore}), a record for the level and
 * the path, so a reload of the page does not lose the work. The file of the data directory is the baseline of the
 * **edited** badge: the badge says the text of the panel is not the one of the game any more. A panel can be reverted
 * to the file, which forgets the record but keeps the history so the redo can bring the edit back.
 *
 * A panel reads its file from the **assets of the level** first, and from the data directory after it: the assets are the
 * files of the zip the level came from (a mod's `marker.asl` beside its model) and the files a copied entity brought
 * (TODO 463), and the game's own scripts are in the data directory (2026-12-13, the owner: a level of a zip showed
 * empty panels until the data directory arrived).
 * A session without either source, or without the file, says which path it looked for instead of showing an empty panel,
 * and the editor starts from an empty text (the file the export creates).
 */
const props = defineProps<{
  /**
   * The title of the dialog: the entity, or the player.
   */
  readonly title: string
  /**
   * The path of the main script inside the data directory.
   */
  readonly mainPath: string
  /**
   * The path of the instance script, or `undefined` when the target has no second script.
   *
   * @remarks
   * The player is not an entity of the level, and the game keeps one script for it: the dialog shows one panel for the
   * player, and the two panels of an entity (2026-12-06, the owner).
   */
  readonly instancePath: string | undefined
  /**
   * The index of the entity in the DLF, for the `data-entity` hook of the tests; `undefined` for the player.
   */
  readonly entityIndex: number | undefined
  /**
   * The fingerprint of the scene of the level, which the records of the edits are keyed by.
   *
   * @remarks
   * A dialog of a level that is not loaded has no fingerprint, and then nothing is stored: the panels still edit the
   * text of the session, the reset button compares it to the file.
   */
  readonly levelFingerprint: string | undefined
}>()

const emit = defineEmits<{
  close: [contentChange: ScriptDialogPanelChange]
}>()

/**
 * The two panels of the dialog, by their key.
 */
type PanelKey = 'main' | 'instance'

/**
 * The state of one panel.
 */
type Panel = {
  /**
   * Which source the file of the panel came from: the zip of the level (`custom`), or the data directory of the game
   * (`arx`). `undefined` when neither of them has it (the panel of a script the archive does not carry).
   */
  readonly source: 'arx' | 'custom' | undefined
  /**
   * The text of the file of the data directory, with newline line ends.
   */
  readonly fileText: string
  /**
   * Whether the data directory has the file.
   *
   * @remarks
   * A file the data directory does not have is not an error: the exported archive creates the file when it carries the
   * text of the panel.
   */
  readonly found: boolean
  /**
   * The text of the editor.
   */
  readonly text: string
  /**
   * The states of the editor, and the place of the author in them.
   */
  readonly history: ScriptHistory
}

/**
 * A file of a script, as the zip of the level or the data directory gave it.
 */
type ScriptFile = {
  /**
   * The text of the file, with the line ends of the editor.
   */
  readonly text: string
  /**
   * Whether one of the two sources has the file.
   */
  readonly found: boolean
  /**
   * Which source the text came from: the zip of the level (`custom`), or the data directory of the game (`arx`).
   */
  readonly source: 'arx' | 'custom' | undefined
}

/**
 * The decoder of the game's scripts, which are ISO 8859-15, not UTF-8 (2026-12-03, the owner).
 */
const decoder = new TextDecoder('iso-8859-15')

/**
 * The path of the two scripts of the dialog.
 */
const paths = computed(() => {
  return { main: props.mainPath, instance: props.instancePath }
})

/**
 * The key of the record of each panel, when the level has a fingerprint.
 */
const records = computed<{ readonly main: string; readonly instance: string | undefined } | undefined>(() => {
  const fingerprint = props.levelFingerprint

  if (fingerprint === undefined) {
    return undefined
  }

  const { instancePath } = props
  let instance: string | undefined

  if (instancePath !== undefined) {
    instance = scriptEditKeyOf(fingerprint, instancePath)
  }

  return { main: scriptEditKeyOf(fingerprint, props.mainPath), instance }
})

/**
 * The key of the history of each panel, when the level has a fingerprint.
 */
const historyKeys = computed<{ readonly main: string; readonly instance: string | undefined } | undefined>(() => {
  const fingerprint = props.levelFingerprint

  if (fingerprint === undefined) {
    return undefined
  }

  const { instancePath } = props
  let instance: string | undefined

  if (instancePath !== undefined) {
    instance = scriptHistoryKeyOf(fingerprint, instancePath)
  }

  return { main: scriptHistoryKeyOf(fingerprint, props.mainPath), instance }
})

/**
 * The panel of a script the dialog does not show: the player has no instance script.
 */
const EMPTY_PANEL: Panel = {
  fileText: '',
  found: false,
  source: undefined,
  text: '',
  history: createScriptHistory(''),
}

/**
 * The text of the editor, the file behind it and the export, by the panel.
 */
const panels = shallowRef<{ readonly main: Panel; readonly instance: Panel }>({
  main: EMPTY_PANEL,
  instance: EMPTY_PANEL,
})

/**
 * The text of the panels when the dialog opened them, for the dirty check of the close.
 */
const openedTexts = shallowRef<{ readonly main: string; readonly instance: string }>({ main: '', instance: '' })

/**
 * The fields of the two panels, so the footer of a panel puts the caret on a problem of it.
 */
const mainCore = useTemplateRef<InstanceType<typeof CodeMirrorEditor>>('mainCore')
const instanceCore = useTemplateRef<InstanceType<typeof CodeMirrorEditor>>('instanceCore')

/**
 * What the dialog has to say of the files.
 */
const state = shallowRef<'loading' | 'ready'>('loading')

/**
 * The writer of the records of this dialog: a keystroke waits, the close of the dialog writes it.
 */
const writer: ScriptEditWriter = createScriptEditWriter(scriptEditStore)

/**
 * The writer of the histories of the panels, with the same quiet window as the edits.
 */
const historyWriter: ScriptHistoryWriter = createScriptHistoryWriter(scriptHistoryStore)

/**
 * The time of the last typing of each panel, so a run of typing is one undo step.
 */
const lastTypedAt: Record<PanelKey, number> = { main: 0, instance: 0 }

/**
 * How long a typing run is one step, in milliseconds: the quiet window of the history of the code mirror.
 */
const HISTORY_GROUP_WINDOW_IN_MS = 500

/**
 * The files of the zip of the level, while it is the one of the screen.
 *
 * @remarks
 * A zip is read once: the dialog opens for one entity after the other, and the archive of a level is a few megabytes.
 * The bytes of the level of the screen are what the reader belongs to (the list of the maps holds them), so a level
 * that comes in place of the one before takes a reader of its own.
 */
let zipFiles: ZipFiles | undefined

/**
 * The bytes of the zip the reader above was built from.
 */
let zipFilesData: ArrayBuffer | undefined

/**
 * The assets of a level that has none, so a reader can still be built of the zip alone.
 */
const NO_ASSETS: ReadonlyMap<string, ArrayBuffer> = new Map()

/**
 * Reads the files of the zip of the level, when the level came from one.
 *
 * @returns The reader of the files, or `undefined` when the level has no zip.
 */
async function zipFilesOfLevel(): Promise<ZipFiles | undefined> {
  const data = levelZipData.value

  if (data === undefined) {
    zipFiles = undefined
    zipFilesData = undefined

    return undefined
  }

  if (zipFiles !== undefined && zipFilesData === data) {
    return zipFiles
  }

  zipFiles = await zipFilesOf(data)
  zipFilesData = data

  return zipFiles
}

/**
 * Reads the file of a script: the assets of the level first, the data directory after it.
 *
 * @remarks
 * The files of the level win over the files of the game: its assets carry the scripts of its own entities and the ones a
 * copied entity brought, and the data directory has the ones the game ships (the player, `human_base`, the doors). A
 * level without the file falls back to the data directory, so a level of the game opens as it did.
 *
 * @param path The path of the script, inside the level and inside the data directory.
 *
 * @returns The text of the file, and whether the two sources have it.
 */
async function readScriptOf(path: string): Promise<ScriptFile> {
  try {
    const zip = await zipFilesOfLevel()
    const reader = zipFilesWithAssetsOf(zip, levelStore.map.value?.assets ?? NO_ASSETS)

    if (reader !== undefined) {
      // the path of the script, and not its name: the instance script of another entity is another file
      const bytes = await reader.readByPath(path)

      if (bytes !== undefined) {
        return { text: normalizeScriptTextOf(decoder.decode(bytes)), found: true, source: 'custom' }
      }
    }

    const bytes = await readDataFile(path)

    if (bytes === undefined) {
      return { text: '', found: false, source: undefined }
    }

    return { text: normalizeScriptTextOf(decoder.decode(bytes)), found: true, source: 'arx' }
  } catch {
    // a data directory that is not readable is a directory without the file: the panel starts empty, and the path says
    // where it looked
    return { text: '', found: false, source: undefined }
  }
}

/**
 * Reads the history of a panel: the stored one when it shows the text the panel opens with, or a history that starts
 * from the file (the author has no history of it yet).
 *
 * @param fileText The text of the file of the data directory.
 * @param text The text the panel opens with.
 * @param historyKey The key of the history of the panel, when the level has a fingerprint.
 *
 * @returns The stored history that shows the text, or a fresh one from the file.
 */
function historyOfPanelOf(fileText: string, text: string, historyKey: string | undefined): ScriptHistory {
  let stored: ScriptHistory | undefined

  if (historyKey !== undefined) {
    stored = scriptHistoryStore.readOf(historyKey)
  }

  // a history whose cursor is not on the text of the panel belongs to another build of the text: the file and the text
  // of the edit are the two states the panel can be sure of
  if (stored !== undefined && stateOf(stored) === text) {
    return stored
  }

  if (text === fileText) {
    return createScriptHistory(fileText)
  }

  return withScriptState(createScriptHistory(fileText), text, false)
}

/**
 * Builds the state of a panel from its file, its record and its history.
 *
 * @remarks
 * A record that holds the text of the file says nothing (the author typed and undid the whole of it): it is dropped, so
 * the entity list does not mark a row the dialog shows the file for. The history is a record of its own and stays, so
 * the redo side of an undo all the way back to the file survives the close of the dialog.
 *
 * @param file The file of the data directory.
 * @param recordKey The key of the record of the panel, when the level has a fingerprint.
 * @param historyKey The key of the history of the panel, when the level has a fingerprint.
 *
 * @returns The state of the panel.
 */
function panelOf(file: ScriptFile, recordKey: string | undefined, historyKey: string | undefined): Panel {
  let { text } = file

  if (recordKey !== undefined) {
    const edit = scriptEditStore.readOf(recordKey)

    if (edit !== undefined) {
      if (edit.text === file.text) {
        writer.forgetOf(recordKey)
      } else {
        text = edit.text
      }
    }
  }

  return {
    fileText: file.text,
    found: file.found,
    source: file.source,
    text,
    history: historyOfPanelOf(file.text, text, historyKey),
  }
}

/**
 * Reads the two scripts of the entity, with the records of the edits.
 */
async function load(): Promise<void> {
  // a target that changes while the dialog is open writes what the panel before it waited on
  writer.flush()
  historyWriter.flush()
  state.value = 'loading'
  openedTexts.value = { main: '', instance: '' }
  lastTypedAt.main = 0
  lastTypedAt.instance = 0

  const main = await readScriptOf(props.mainPath)
  const { instancePath } = props
  let instance: ScriptFile | undefined

  if (instancePath !== undefined) {
    instance = await readScriptOf(instancePath)
  }

  let instancePanel = EMPTY_PANEL

  if (instance !== undefined) {
    instancePanel = panelOf(instance, records.value?.instance, historyKeys.value?.instance)
  }

  panels.value = {
    main: panelOf(main, records.value?.main, historyKeys.value?.main),
    instance: instancePanel,
  }
  openedTexts.value = { main: panels.value.main.text, instance: panels.value.instance.text }
  state.value = 'ready'
}

watch(
  () => {
    return [props.mainPath, props.instancePath, props.levelFingerprint] as const
  },
  () => {
    load().catch(() => {
      state.value = 'ready'
    })
  },
  { immediate: true },
)

/**
 * The title of the first panel: the player has one script, and it is not the main one of an entity.
 */
const mainTitle = computed(() => {
  if (props.instancePath === undefined) {
    return 'Player script'
  }

  return 'Main script'
})

/**
 * The pieces of the main script, with the kind of the color of each.
 *
 * @remarks
 * The colors of the language are the pieces of the text the shared editor draws under the field: the tokens of the
 * script ({@link aslSegmentsOf}) cover the text without a gap, line ends and all. The pieces of the two panels are read
 * apart, so a keystroke of one of them does not tokenize the other.
 */
const mainSegments = computed<readonly AslSegment[]>(() => {
  return aslSegmentsOf(panels.value.main.text)
})

/**
 * The pieces of the instance script, with the kind of the color of each.
 */
const instanceSegments = computed<readonly AslSegment[]>(() => {
  return aslSegmentsOf(panels.value.instance.text)
})

/**
 * The rename of a name the author pressed `F2` on: the panel it stands in, and the name with the places of it.
 */
const rename = ref<{ readonly panel: AslPanel; readonly request: AslRenameRequest } | null>(null)

/**
 * The new word of the rename, the way the author types it.
 */
const renameValue = ref('')

/**
 * The input of the new word, so it takes the keyboard when the rename opens.
 */
const renameInput = useTemplateRef<HTMLInputElement>('renameInput')

/**
 * Whether the new word of the rename can be written.
 *
 * @remarks
 * A word of a script ends at a space, a quote, a brace or a tilde: a new name with one of them would end the word at
 * the wrong place. The same word is not a rename.
 */
const canRename = computed(() => {
  const next = renameValue.value.trim()
  const current = rename.value

  if (current === null || next === '' || next === current.request.name) {
    return false
  }

  return !/[\s"{}~]/u.test(next)
})

/**
 * Opens the input of a rename at the name the author pressed `F2` on.
 *
 * @param panel The panel the name stands in.
 * @param request The name of the editor, with the places of it.
 */
function openRename(panel: AslPanel, request: AslRenameRequest): void {
  rename.value = {
    panel,
    request: {
      ...request,
      left: Math.max(8, Math.min(request.left, window.innerWidth - 288)),
      top: Math.max(8, Math.min(request.top + 6, window.innerHeight - 104)),
    },
  }
  renameValue.value = request.name
  nextTick(() => {
    renameInput.value?.focus()
    renameInput.value?.select()
  }).catch(() => {
    // the dialog may go before the tick: there is no input to focus
  })
}

/**
 * Closes the input of a rename without writing the name.
 */
function closeRename(): void {
  rename.value = null
}

/**
 * Writes the new word into every place of the script the author asks for.
 */
function applyRename(): void {
  const current = rename.value

  if (current === null || !canRename.value) {
    return
  }

  current.request.apply(renameValue.value.trim())
  closeRename()
}

/**
 * Reads the definition of a name of the instance script in the main script.
 *
 * @remarks
 * The instance script of an entity can use the variables and the labels the main script defines. The panels are two
 * texts with two models: when the instance panel has no definition of its own, the name is looked up in the main text
 * with the same model (2026-12-14, the owner).
 *
 * @param symbol The name of the instance script.
 *
 * @returns The definition of the name in the main script, or `undefined` when the main script defines it nowhere.
 */
function mainDefinitionOf(symbol: AslSymbol): AslSymbol | undefined {
  return definitionInOf(aslSymbolsOf(panels.value.main.text), symbol)
}

/**
 * Opens the main panel on a definition of it.
 *
 * @param target The definition in the main script.
 */
function jumpToMainOf(target: AslSymbol): void {
  mainCore.value?.revealPosition(target.line, target.column)
}

/**
 * The extensions of the names of the two panels: the boxes of the places of the name of the caret, the link of the
 * control key, the jump to the assignment above or to the label, the tooltip of the scope and the type, and the rename
 * of a name (2026-12-14, the owner). The instance panel asks the main script for a name it defines nowhere of its own.
 */
const mainSymbolExtensions = [
  occurrenceHighlightsOf(),
  jumpTargetHighlightsOf(),
  definitionJumpsOf(),
  variableTooltipsOf(),
  commandTooltipsOf(),
  renamesOf((request) => {
    openRename('main', request)
  }),
]

const instanceSymbolExtensions = [
  occurrenceHighlightsOf(),
  jumpTargetHighlightsOf(mainDefinitionOf),
  definitionJumpsOf({ targetOf: mainDefinitionOf, jumpTo: jumpToMainOf }),
  variableTooltipsOf(),
  commandTooltipsOf(),
  renamesOf((request) => {
    openRename('instance', request)
  }),
]

/**
 * The source of the completion of the two panels: the commands of the engine, their subcommands and the fixed values of
 * their operands (2026-12-14, the owner).
 */
const completionSource = aslCompletionSourceOf()

/**
 * Tells whether a panel can be reverted to its file.
 *
 * @param key The panel to read.
 *
 * @returns True when the text of the editor differs from the file.
 */
function canRevertOf(key: PanelKey): boolean {
  return panels.value[key].text !== panels.value[key].fileText
}

/**
 * Saves the record and the history of a panel.
 *
 * @remarks
 * The edit record goes when the text is back at the file of the game (the entity list marks the rows from the records).
 * The history is separate: a redo side that follows an undo back to the file stays, and so does a history of a script
 * that has no edit any more. A history with the single state of the file has nothing to keep.
 *
 * @param key The panel to save.
 * @param text The text of the editor.
 * @param history The history of the panel.
 */
function saveOf(key: PanelKey, text: string, history: ScriptHistory): void {
  const panel = panels.value[key]
  const recordKey = records.value?.[key]
  const historyKey = historyKeys.value?.[key]

  if (recordKey !== undefined) {
    if (panel.found && text === panel.fileText) {
      writer.forgetOf(recordKey)
    } else {
      writer.saveOf(recordKey, { text })
    }
  }

  if (historyKey === undefined) {
    return
  }

  if (text === panel.fileText && history.states.length === 1) {
    historyWriter.forgetOf(historyKey)

    return
  }

  historyWriter.saveOf(historyKey, history)
}

/**
 * Takes the text of a panel from the field of the shared editor.
 *
 * @remarks
 * A run of typing is one step of the history: the state of the last pause is replaced while the author types on. The
 * first edit of a panel starts from the text the dialog opened with (the file, or the saved edit).
 *
 * @param key The panel to write.
 * @param text The text of the field.
 */
function updateTextOf(key: PanelKey, text: string): void {
  const panel = panels.value[key]

  if (text === panel.text) {
    return
  }

  const now = Date.now()
  const coalesce = now - lastTypedAt[key] <= HISTORY_GROUP_WINDOW_IN_MS

  lastTypedAt[key] = now

  const history = withScriptState(panel.history, text, coalesce)

  panels.value = { ...panels.value, [key]: { ...panel, text, history } }
  saveOf(key, text, history)
}

/**
 * Reverts a panel to the file of the data directory.
 *
 * @remarks
 * It is the way back of an edit the author does not want: the record goes, and the panel shows the file again. The
 * history stays: the file becomes its current state, and the edited states stay on its redo side. A file the data
 * directory does not have is an empty text, which is what the panel goes back to.
 *
 * @param key The panel to revert.
 */
function revertOf(key: PanelKey): void {
  const panel = panels.value[key]

  if (panel.text === panel.fileText) {
    return
  }

  const history = revertHistoryOf(panel.history, panel.fileText)

  lastTypedAt[key] = 0
  panels.value = {
    ...panels.value,
    [key]: { ...panel, text: panel.fileText, history },
  }
  saveOf(key, panel.fileText, history)
}

/**
 * Puts a state of the history of a panel on the screen.
 *
 * @param key The panel to change.
 * @param history The history with the state to show.
 */
function applyHistoryOf(key: PanelKey, history: ScriptHistory): void {
  const panel = panels.value[key]

  if (history === panel.history) {
    return
  }

  const text = stateOf(history)

  lastTypedAt[key] = 0
  panels.value = { ...panels.value, [key]: { ...panel, text, history } }
  saveOf(key, text, history)
}

/**
 * Takes a panel one state back.
 *
 * @param key The panel to step back.
 */
function undoInPanel(key: PanelKey): void {
  applyHistoryOf(key, undoOf(panels.value[key].history))
}

/**
 * Makes the next state of a panel again.
 *
 * @param key The panel to step forward.
 */
function redoInPanel(key: PanelKey): void {
  applyHistoryOf(key, redoOf(panels.value[key].history))
}

/**
 * Tells whether a panel has a step to take back.
 *
 * @param key The panel to read.
 *
 * @returns True when the panel has an undo step and the dialog has opened the text.
 */
function canUndoOfPanel(key: PanelKey): boolean {
  return state.value === 'ready' && canUndoOf(panels.value[key].history)
}

/**
 * Tells whether a panel has a step to make again.
 *
 * @param key The panel to read.
 *
 * @returns True when the panel has a redo step and the dialog has opened the text.
 */
function canRedoOfPanel(key: PanelKey): boolean {
  return state.value === 'ready' && canRedoOf(panels.value[key].history)
}

/**
 * Writes what the dialog waits on (the page is going away).
 */
function flush(): void {
  writer.flush()
  historyWriter.flush()
}

/**
 * Reads which panels changed since the dialog opened them, apart from whitespace.
 *
 * @returns The panels that hold a non-whitespace change.
 */
function panelChangesOf(): ScriptDialogPanelChange {
  if (state.value !== 'ready') {
    return { main: false, instance: false }
  }

  const opened = openedTexts.value
  const main = !sameScriptContentOf(opened.main, panels.value.main.text)
  const instance = props.instancePath !== undefined && !sameScriptContentOf(opened.instance, panels.value.instance.text)

  return { main, instance }
}

/**
 * Closes the dialog after writing what it waits on.
 *
 * @remarks
 * The close takes the dialog out of the page, and the view reads the models of the affected entities again only when
 * a panel changed in a way other than whitespace (`TODO 477`): the scripts have to be in the edit store before the view
 * starts that read.
 */
function close(): void {
  flush()
  emit('close', panelChangesOf())
}

/**
 * The line of the footer of a panel: the lines and the characters of its script.
 *
 * @param text The text of the panel.
 *
 * @returns The summary the footer shows when the script has no problem.
 */
function footerSummaryOf(text: string): string {
  return `${lineCountOf(text)} lines, ${text.length} characters`
}

/**
 * Switches the marks of the whitespace of one panel.
 *
 * @remarks
 * The switch under a panel is the switch of that panel: the two panels of the dialog are read side by side, and a switch
 * that took the marks off both of them at once was in the way (2026-12-13, the owner).
 *
 * @param panel The panel whose footer was pressed.
 */
function toggleWhitespaceOf(panel: AslPanel): void {
  aslWhitespace.value = { ...aslWhitespace.value, [panel]: !aslWhitespace.value[panel] }
}

/**
 * Puts the caret on the place of a problem of a panel.
 *
 * @remarks
 * The footer of a panel lists the problems of its script (the ASL checks of the 403 will fill it); a click on one of
 * them focuses the field of that panel and puts the caret on the word of the problem.
 *
 * @param panel The panel whose script the problem is in.
 * @param diagnostic The problem the author clicked.
 */
function goToProblemOf(panel: 'main' | 'instance', diagnostic: CodeDiagnostic): void {
  let core = instanceCore.value

  if (panel === 'main') {
    core = mainCore.value
  }

  core?.revealPosition(diagnostic.line, diagnostic.column)
}

onMounted(() => {
  // a reload of the page is not a close of the dialog: the keystroke of the last second goes with it
  globalThis.addEventListener('beforeunload', flush)
})

onBeforeUnmount(() => {
  globalThis.removeEventListener('beforeunload', flush)

  writer.stop()
  historyWriter.stop()
})
</script>

<template>
  <Modal :title="title" wider @close="close">
    <div
      class="scripts"
      :class="{ 'is-single': instancePath === undefined }"
      :data-state="state"
      :data-entity="entityIndex"
    >
      <section class="panel" data-panel="main">
        <header>
          <div class="titles">
            <div class="heading">
              <h3>{{ mainTitle }}</h3>
              <ScriptSourceBadge :source="panels.main.source" />
              <span
                v-if="canRevertOf('main')"
                class="edited-badge"
                data-mark="edited"
                v-tooltip="'The text of this panel differs from the original script'"
              >
                edited
              </span>
            </div>
            <p class="path" data-script-path="main">{{ paths.main }}</p>
          </div>
          <div class="marks">
            <span v-if="!panels.main.found" class="mark is-missing" data-mark="missing">Not in the data directory</span>
            <div class="panel-actions">
              <RowActionButton
                class="revert"
                label="Revert to the data directory"
                :disabled="!canRevertOf('main')"
                @click="revertOf('main')"
              >
                <UndoDot :size="14" />
              </RowActionButton>
              <RowActionButton
                class="history-undo"
                data-history="undo"
                label="Undo the main script"
                tooltip="Undo the main script (Ctrl+Z)"
                :disabled="!canUndoOfPanel('main')"
                @click="undoInPanel('main')"
              >
                <Undo2 :size="14" />
              </RowActionButton>
              <RowActionButton
                class="history-redo"
                data-history="redo"
                label="Redo the main script"
                tooltip="Redo the main script (Ctrl+Y)"
                :disabled="!canRedoOfPanel('main')"
                @click="redoInPanel('main')"
              >
                <Redo2 :size="14" />
              </RowActionButton>
            </div>
          </div>
        </header>
        <CodeMirrorEditor
          ref="mainCore"
          class="code"
          data-script="main"
          language="asl"
          :text="panels.main.text"
          :segments="mainSegments"
          :completion-source="completionSource"
          field-label="The main script"
          :extra-extensions="mainSymbolExtensions"
          :gutter-min-digits="4"
          :whitespace-visible="aslWhitespace.main"
          guides-visible
          host-history
          :read-only="state !== 'ready'"
          @update:text="updateTextOf('main', $event)"
          @undo="undoInPanel('main')"
          @redo="redoInPanel('main')"
        />
        <CodeEditorFooter
          :summary="footerSummaryOf(panels.main.text)"
          :whitespace-visible="aslWhitespace.main"
          whitespace-label="Show whitespace"
          @toggle-whitespace="toggleWhitespaceOf('main')"
          @go-to="goToProblemOf('main', $event)"
        />
      </section>
      <section v-if="instancePath !== undefined" class="panel" data-panel="instance">
        <header>
          <div class="titles">
            <div class="heading">
              <h3>Instance script</h3>
              <ScriptSourceBadge :source="panels.instance.source" />
              <span
                v-if="canRevertOf('instance')"
                class="edited-badge"
                data-mark="edited"
                v-tooltip="'The text of this panel differs from the original script'"
              >
                edited
              </span>
            </div>
            <p class="path" data-script-path="instance">{{ paths.instance }}</p>
          </div>
          <div class="marks">
            <span v-if="!panels.instance.found" class="mark is-missing" data-mark="missing">
              Not in the data directory
            </span>
            <div class="panel-actions">
              <RowActionButton
                class="revert"
                label="Revert to the data directory"
                :disabled="!canRevertOf('instance')"
                @click="revertOf('instance')"
              >
                <UndoDot :size="14" />
              </RowActionButton>
              <RowActionButton
                class="history-undo"
                data-history="undo"
                label="Undo the instance script"
                tooltip="Undo the instance script (Ctrl+Z)"
                :disabled="!canUndoOfPanel('instance')"
                @click="undoInPanel('instance')"
              >
                <Undo2 :size="14" />
              </RowActionButton>
              <RowActionButton
                class="history-redo"
                data-history="redo"
                label="Redo the instance script"
                tooltip="Redo the instance script (Ctrl+Y)"
                :disabled="!canRedoOfPanel('instance')"
                @click="redoInPanel('instance')"
              >
                <Redo2 :size="14" />
              </RowActionButton>
            </div>
          </div>
        </header>
        <CodeMirrorEditor
          ref="instanceCore"
          class="code"
          data-script="instance"
          language="asl"
          :text="panels.instance.text"
          :segments="instanceSegments"
          :completion-source="completionSource"
          field-label="The instance script"
          :extra-extensions="instanceSymbolExtensions"
          :gutter-min-digits="4"
          :whitespace-visible="aslWhitespace.instance"
          guides-visible
          host-history
          :read-only="state !== 'ready'"
          @update:text="updateTextOf('instance', $event)"
          @undo="undoInPanel('instance')"
          @redo="redoInPanel('instance')"
        />
        <CodeEditorFooter
          :summary="footerSummaryOf(panels.instance.text)"
          :whitespace-visible="aslWhitespace.instance"
          whitespace-label="Show whitespace"
          @toggle-whitespace="toggleWhitespaceOf('instance')"
          @go-to="goToProblemOf('instance', $event)"
        />
      </section>
    </div>
    <!-- the input of the rename of a name: F2 opens it on the name the caret stands on, and Enter writes the word into
    every place of the script (2026-12-14, the owner) -->
    <Teleport to="body">
      <div v-if="rename !== null" class="asl-rename-scrim" @mousedown.self="closeRename" />
      <div
        v-if="rename !== null"
        class="asl-rename"
        :style="{ top: `${rename.request.top}px`, left: `${rename.request.left}px` }"
        @mousedown.stop
      >
        <label class="asl-rename-label" for="asl-rename-input">
          Rename <code>{{ rename.request.name }}</code> in {{ rename.request.count }}
          {{ rename.request.count === 1 ? 'place' : 'places' }}
        </label>
        <input
          id="asl-rename-input"
          ref="renameInput"
          v-model="renameValue"
          class="asl-rename-input"
          :aria-invalid="!canRename"
          spellcheck="false"
          autocomplete="off"
          @keydown.enter.prevent="applyRename"
          @keydown.esc.prevent="closeRename"
        />
        <p class="asl-rename-hint">Enter to rename, Esc to cancel</p>
      </div>
    </Teleport>
  </Modal>
</template>

<style scoped lang="scss">
@use '../../../palette' as *;

.heading {
  display: flex;
  align-items: center;
  gap: 8px;
}

.edited-badge {
  padding: 1px 7px;
  border-radius: 999px;
  color: $accent;
  background: rgba($accent, 0.16);
  font-family: inherit;
  font-size: 10px;
  font-weight: 600;
  line-height: 1.5;
  letter-spacing: 0.02em;
  text-transform: lowercase;
  user-select: none;
}

.scripts {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  height: min(60vh, 560px);
  padding: 10px;

  // the script of the player is one: the panel takes the whole width of the dialog (2026-12-06, the owner)
  &.is-single {
    grid-template-columns: 1fr;
  }
}

.panel {
  // the look of the shared editor: the panel is a little denser than the `.rooms` widget, so the two scripts fit beside
  // each other (the colors, the marks and the guides come from the editor, the size and the padding from here)
  --code-font-size: 11px;
  --code-line-height: 1.35;
  --code-padding: 6px 8px 6px 6px;
  --code-gutter-padding: 6px 6px 6px 8px;
  --code-gutter-color: #{$syntax-gutter};
  --code-gutter-background: #{$surface-app};
  --code-gutter-border: 1px solid #{$border-dark};
  --code-marks-color: #{$syntax-whitespace};
  --code-guides-color: #{$syntax-guide};
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;

  // the header takes no line under it: the border of the panels says where the text starts (2026-12-04, the owner)
  header {
    display: flex;
    flex: none;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
    padding: 0 2px 6px;
  }

  .titles {
    min-width: 0;
  }

  h3 {
    margin: 0;
    color: $text;
    font-size: 12px;
    font-weight: 600;
  }

  .path {
    margin: 3px 0 0;
    color: $text-muted;
    font-family: monospace;
    font-size: 10px;
    overflow-wrap: anywhere;
  }

  // the actions of the panel over the editor: the reset, the undo and the redo of the script in one row, and the badge
  // of a file the data directory does not have
  .marks {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
  }

  .mark {
    padding: 1px 6px;
    font-size: 10px;
    line-height: 1.5;
    white-space: nowrap;
    border: 1px solid;
    border-radius: 999px;
  }

  .is-pending {
    color: $danger-muted;
    border-color: rgba($danger-muted, 0.45);
  }

  .is-missing {
    color: $text-muted;
    border-color: $border-dark;
  }

  // the reset and the two steps of the script: one row over the editor, with the missing badge of a file the data
  // directory does not have (2026-12-14, the owner)
  .panel-actions {
    display: flex;
    flex: none;
    align-items: center;
    gap: 6px;
  }

  // the actions of the panel that take a step back: the same bright icon as the reset of the undo widget when they have
  // something to do, and the muted one when they have not (2026-12-14, the owner)
  .revert,
  .history-undo,
  .history-redo {
    color: $text-icon;

    &:disabled {
      color: $text-subtle;
    }
  }

  // the script: the shared editor of the sources (the text, the numbers of the lines, the colors and the aids)
  .code {
    margin: 6px 0 0;
    border: 1px solid $border-dark;
    border-radius: 3px;
    background: $surface-app;

    // the panel the author is typing in says so, so the two fields of the dialog are told apart
    &:focus-within {
      border-color: $accent;
    }
  }
}
// the name the caret stands on: its other places take a light box, the one under the caret a step stronger, the way the
// VS Code marks the occurrences of a word (2026-12-14, the owner)
:deep(.asl-occurrence) {
  background: rgba($accent, 0.16);
  border-radius: 2px;
}

:deep(.asl-occurrence-current) {
  background: rgba($accent, 0.3);
}

// the name under the pointer while the control key is held: a link, underlined, the way the VS Code shows the one a
// Ctrl+click opens
:deep(.asl-jump-target) {
  text-decoration-line: underline;
  text-decoration-thickness: 1px;
  text-decoration-color: $accent;
  text-underline-offset: 2px;
  cursor: pointer;
}

// the input of a rename: the box of the name the author pressed F2 on, the way the .rooms editor opens it
.asl-rename-scrim {
  position: fixed;
  inset: 0;
  z-index: 1001;
}

.asl-rename {
  position: fixed;
  z-index: 1002;
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 272px;
  padding: 8px 10px;
  color: $text;
  background: $surface-float;
  border: 1px solid $border-dark;
  border-radius: 3px;
  box-shadow: 0 4px 12px rgba($ink, 0.4);
  font-size: 11px;
  line-height: 1.4;
}

.asl-rename-label {
  color: $text-muted;

  code {
    color: $text;
    font-family: monospace;
  }
}

.asl-rename-input {
  box-sizing: border-box;
  width: 100%;
  padding: 3px 6px;
  color: $text;
  background: $surface-app;
  border: 1px solid $border-dark;
  border-radius: 2px;
  font-family: monospace;
  font-size: 12px;
  outline: none;

  &:focus {
    border-color: $accent;
  }

  &[aria-invalid='true'] {
    border-color: $diagnostic-warning;
  }
}

.asl-rename-hint {
  margin: 0;
  color: $text-muted;
  font-size: 10px;
}
</style>
