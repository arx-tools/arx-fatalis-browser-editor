<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { t } from '../../../modules/i18n/i18n.ts'
import Modal from '../../Modal.vue'
import RenamePopup from '../../RenamePopup.vue'
import type { RenamePopupRequest } from '../../renamePopup.ts'
import { zipFilesWithAssetsOf } from '../../../modules/level/assets/assetFiles.ts'
import { levelStore } from '../../../modules/level/edit/levelStore.ts'
import {
  dataDirKind,
  dataDirPermission,
  dataDirSettled,
  dataDirState,
  hasDataDir,
  readDataFile,
} from '../../../modules/level/source/dataDir.ts'
import { levelZipData } from '../../../modules/level/source/levelZip.ts'
import { zipFilesOf, type ZipFiles } from '../../../modules/level/source/zipFiles.ts'
import { entityNameOfScriptPathOf } from '../../../modules/level/entities/interactiveModel/paths.ts'
import { entityScriptAssetReferencesOf } from '../../../modules/level/entities/interactiveModel/scriptAssets.ts'
import { scriptAssetDiagnosticsOf } from '../../../modules/asl/scriptAssetDiagnostics.ts'
import { aslWhitespace, type AslPanel } from '../../../modules/asl/editorPrefs.ts'
import type { CodeDiagnostic } from '../../../modules/editorText/diagnostics.ts'
import { lineCountOf } from '../../../modules/editorText/lines.ts'
import { groupedNumberTextOf } from '../../../modules/editorText/counts.ts'
import {
  createScriptEditWriter,
  normalizeScriptTextOf,
  sameScriptContentOf,
  scriptEditKeyOf,
  scriptEditStore,
  type ScriptEditWriter,
} from '../../../modules/asl/scriptEdits.ts'
import {
  closeEntityScripts,
  openEntityScriptsOf,
  openPlayerScripts,
  scriptDialogTarget,
  type ScriptDialogPanelChange,
} from '../../../modules/entities/entityScriptDialog.ts'
import { aslCompletionSourceOf, commandTooltipsOf } from '../../../modules/asl/commandActions.ts'
import {
  entityReferenceJumpsOf,
  entityReferenceTooltipsOf,
  entityReferencesOf,
  type EntityReferenceTarget,
} from '../../../modules/asl/entityReferences.ts'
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
import { prettifyAslOf } from '../../../modules/asl/prettify.ts'
import { aslDiagnosticsOf } from '../../../modules/asl/aslDiagnostics.ts'
import { aslSegmentsOf, type AslSegment } from '../../../modules/asl/segments.ts'
import { aslSymbolsOf, definitionInOf, type AslSymbol } from '../../../modules/asl/sourceSymbols.ts'
import {
  definitionJumpsOf,
  renamesOf,
  variableTooltipsOf,
  type AslRenameRequest,
} from '../../../modules/asl/symbolActions.ts'
import { jumpTargetHighlightsOf, occurrenceHighlightsOf } from '../../../modules/asl/symbolHighlights.ts'
import { selectionStore, SPAWN_ITEM } from '../../../modules/selection/selectionStore.ts'
import { entityRowsOf } from '../../../modules/level/entities/entityRows.ts'
import { jumpToEntityOf, jumpToPlayerOf } from './entityJump.ts'
import ScriptPanel from './ScriptPanel.vue'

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
   * The title of the first panel, when the target is not a player or an entity.
   */
  readonly mainPanelTitle: string | undefined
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
const mainPanel = useTemplateRef<InstanceType<typeof ScriptPanel>>('mainPanel')
const instancePanel = useTemplateRef<InstanceType<typeof ScriptPanel>>('instancePanel')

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
 * The asset checks of the dialog, by path.
 *
 * @remarks
 * The result of a path is kept until the data directory or the assets of the level change, so typing in the script does
 * not read the same files again.
 */
const assetChecks = new Map<string, Promise<boolean>>()

/**
 * Reads whether the assets of the level or the data directory have an asset.
 *
 * @param path The path of the asset inside the data directory.
 *
 * @returns True when the level assets or the data directory have the asset.
 */
async function readAssetExistsOf(path: string): Promise<boolean> {
  try {
    const zip = await zipFilesOfLevel()
    const reader = zipFilesWithAssetsOf(zip, levelStore.map.value?.assets ?? NO_ASSETS)

    if (reader !== undefined) {
      for (const candidate of [`game/${path}`, path]) {
        if ((await reader.readByPath(candidate)) !== undefined) {
          return true
        }
      }
    }
  } catch {
    // the model tree of the zip can be unreadable; the data directory is still asked
  }

  if (!hasDataDir()) {
    return false
  }

  try {
    return (await readDataFile(path)) !== undefined
  } catch {
    return false
  }
}

/**
 * Tells whether the assets of the level or the data directory have an asset.
 *
 * @param path The path of the asset inside the data directory.
 *
 * @returns True when the level assets or the data directory have the asset.
 */
async function assetExistsOf(path: string): Promise<boolean> {
  let check = assetChecks.get(path)

  if (check === undefined) {
    check = readAssetExistsOf(path)
    assetChecks.set(path, check)
  }

  return await check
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

  let instanceContent = EMPTY_PANEL

  if (instance !== undefined) {
    instanceContent = panelOf(instance, records.value?.instance, historyKeys.value?.instance)
  }

  panels.value = {
    main: panelOf(main, records.value?.main, historyKeys.value?.main),
    instance: instanceContent,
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
  if (props.mainPanelTitle !== undefined) {
    return props.mainPanelTitle
  }

  if (props.instancePath === undefined) {
    return t('scripts.playerPanel')
  }

  return t('scripts.mainPanel')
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
 * The rename of a name the author pressed `F2` on, with the places of it.
 */
const rename = ref<RenamePopupRequest | null>(null)

/**
 * Opens the input of a rename at the name the author pressed `F2` on.
 *
 * @param request The name of the editor, with the places of it.
 */
function openRename(request: AslRenameRequest): void {
  rename.value = {
    name: request.name,
    label: request.name,
    count: request.count,
    left: request.left,
    top: request.top,
    invalidPattern: /[\s"{}~]/u,
    apply: request.apply,
  }
}

/**
 * Closes the input of a rename without writing the name.
 */
function closeRename(): void {
  rename.value = null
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
  mainPanel.value?.revealPosition(target.line, target.column)
}

/**
 * The entity references of the level on the screen.
 */
const entityReferences = computed(() => {
  return entityReferencesOf(levelStore.map.value)
})

/**
 * Reads the target of an entity reference of a script.
 *
 * @param name The word of the script.
 *
 * @returns The thing the word names, or `undefined` when the level has no such entity or player.
 */
function entityReferenceTargetOf(name: string): EntityReferenceTarget | undefined {
  return entityReferences.value.get(name.toLowerCase())
}

/**
 * Marks the target of an entity reference in the level and moves the camera there.
 *
 * @param target The entity or the player of the reference.
 */
function selectAndJumpToEntityReferenceOf(target: EntityReferenceTarget): void {
  const map = levelStore.map.value

  if (target.kind === 'player') {
    selectionStore.selectMany([SPAWN_ITEM], 'replace')

    if (map !== undefined) {
      jumpToPlayerOf(map)
    }

    return
  }

  selectionStore.selectEntities([target.index], 'replace')

  if (map === undefined) {
    return
  }

  const row = entityRowsOf(map).find((candidate) => {
    return candidate.index === target.index
  })

  if (row !== undefined) {
    jumpToEntityOf(map, row)
  }
}

/**
 * Tells whether the dialog already shows the scripts of an entity reference target.
 *
 * @param target The entity or the player of the reference.
 *
 * @returns True when the same scripts are open.
 */
function isOpenEntityReferenceOf(target: EntityReferenceTarget): boolean {
  const current = scriptDialogTarget.value

  if (target.kind === 'player') {
    return current?.kind === 'player'
  }

  return current?.kind === 'entity' && current.index === target.index
}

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
 * Formats the text of a panel as one step of its history.
 *
 * @param key The panel to format.
 */
function prettifyOf(key: PanelKey): void {
  const panel = panels.value[key]
  const text = prettifyAslOf(panel.text)

  if (text === panel.text) {
    return
  }

  const history = withScriptState(panel.history, text, false)

  lastTypedAt[key] = 0
  panels.value = { ...panels.value, [key]: { ...panel, text, history } }
  saveOf(key, text, history)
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
 * Flushes and closes the dialog before the reference takes the camera away.
 */
function closeForEntityReference(): void {
  flush()
  closeEntityScripts(panelChangesOf())
}

/**
 * Jumps to the target of an entity reference, and closes the dialog.
 *
 * @remarks
 * The call to action of the info popup closes the dialog, because the entity is on the level behind it.
 *
 * @param target The entity or the player of the reference.
 */
function jumpToEntityReferenceOf(target: EntityReferenceTarget): void {
  closeForEntityReference()
  selectAndJumpToEntityReferenceOf(target)
}

/**
 * Opens the scripts of the target of an entity reference, as a double click on the entity would.
 *
 * @remarks
 * A control click on a name of the script selects the target, jumps to it and opens its scripts. The target already
 * open keeps its dialog; the camera and the selection follow the reference.
 *
 * @param target The entity or the player of the reference.
 */
function openEntityReferenceOf(target: EntityReferenceTarget): void {
  if (!isOpenEntityReferenceOf(target)) {
    closeForEntityReference()
  }

  selectAndJumpToEntityReferenceOf(target)

  if (isOpenEntityReferenceOf(target)) {
    return
  }

  if (target.kind === 'player') {
    openPlayerScripts()

    return
  }

  openEntityScriptsOf(target.index)
}

/**
 * The extensions of the names of the two panels: the boxes of the places of the name of the caret, the link of the
 * control key, the jump to the assignment above or to the label, the tooltip of the scope and the type, and the rename
 * of a name (2026-12-14, the owner). The instance panel asks the main script for a name it defines nowhere of its own.
 */
const mainSymbolExtensions = [
  occurrenceHighlightsOf(),
  jumpTargetHighlightsOf(undefined, entityReferenceTargetOf),
  definitionJumpsOf(),
  entityReferenceJumpsOf(entityReferenceTargetOf, openEntityReferenceOf),
  variableTooltipsOf(),
  commandTooltipsOf(),
  entityReferenceTooltipsOf(entityReferenceTargetOf, jumpToEntityReferenceOf),
  renamesOf(openRename),
]

const instanceSymbolExtensions = [
  occurrenceHighlightsOf(),
  jumpTargetHighlightsOf(mainDefinitionOf, entityReferenceTargetOf),
  definitionJumpsOf({ targetOf: mainDefinitionOf, jumpTo: jumpToMainOf }),
  entityReferenceJumpsOf(entityReferenceTargetOf, openEntityReferenceOf),
  variableTooltipsOf(),
  commandTooltipsOf(),
  entityReferenceTooltipsOf(entityReferenceTargetOf, jumpToEntityReferenceOf),
  renamesOf(openRename),
]

/**
 * The line of the footer of a panel: the lines and the characters of its script.
 *
 * @param text The text of the panel.
 *
 * @returns The summary the footer shows when the script has no problem.
 */
function footerSummaryOf(text: string): string {
  return t('scripts.footerSummary', {
    lines: groupedNumberTextOf(lineCountOf(text)),
    characters: groupedNumberTextOf(text.length),
  })
}

/**
 * The asset problems of the two panels, by panel.
 */
const assetDiagnostics = shallowRef<{
  readonly main: readonly CodeDiagnostic[]
  readonly instance: readonly CodeDiagnostic[]
}>({ main: [], instance: [] })

/**
 * The generation of the asset read, so an answer of an older text does not replace the new one.
 */
let assetDiagnosticsToken = 0

/**
 * Reads the missing assets of the two scripts.
 */
async function loadAssetDiagnostics(): Promise<void> {
  const token = ++assetDiagnosticsToken
  let instanceText: string | undefined

  if (props.instancePath !== undefined) {
    instanceText = panels.value.instance.text
  }

  const references = entityScriptAssetReferencesOf({ name: entityNameOfScriptPathOf(props.mainPath) }, [
    panels.value.main.text,
    instanceText,
  ])

  if (references.length === 0) {
    if (token === assetDiagnosticsToken) {
      assetDiagnostics.value = { main: [], instance: [] }
    }

    return
  }

  const source = { hasDataDir: hasDataDir(), exists: assetExistsOf }

  try {
    const [main, instance] = await Promise.all([
      scriptAssetDiagnosticsOf(
        references.filter((reference) => {
          return reference.script === 0
        }),
        source,
      ),
      scriptAssetDiagnosticsOf(
        references.filter((reference) => {
          return reference.script === 1
        }),
        source,
      ),
    ])

    if (token !== assetDiagnosticsToken) {
      return
    }

    assetDiagnostics.value = { main, instance }
  } catch {
    if (token === assetDiagnosticsToken) {
      assetDiagnostics.value = { main: [], instance: [] }
    }
  }
}

/**
 * Reads the asset problems again, with the source of the dialog.
 */
function reloadAssetDiagnostics(): void {
  loadAssetDiagnostics().catch(() => {
    assetDiagnostics.value = { main: [], instance: [] }
  })
}

watch(
  [
    dataDirState,
    dataDirKind,
    dataDirPermission,
    dataDirSettled,
    levelZipData,
    (): ReadonlyMap<string, ArrayBuffer> | undefined => {
      return levelStore.map.value?.assets
    },
  ],
  () => {
    assetChecks.clear()
    reloadAssetDiagnostics()
  },
  { immediate: true },
)

watch(
  [
    (): string => {
      return panels.value.main.text
    },
    (): string => {
      return panels.value.instance.text
    },
    (): string => {
      return props.mainPath
    },
    (): string | undefined => {
      return props.instancePath
    },
  ],
  () => {
    reloadAssetDiagnostics()
  },
)

/**
 * Orders the diagnostics by line and column.
 *
 * @param left The diagnostic to compare.
 * @param right The diagnostic to compare it with.
 *
 * @returns The order of the two diagnostics.
 */
function compareDiagnosticsOf(left: CodeDiagnostic, right: CodeDiagnostic): number {
  const byLine = left.line - right.line

  if (byLine !== 0) {
    return byLine
  }

  return left.column - right.column
}

/**
 * The problems of the main script, which the panel marks and the footer lists.
 */
const mainDiagnostics = computed(() => {
  return [...aslDiagnosticsOf(panels.value.main.text), ...assetDiagnostics.value.main].toSorted(compareDiagnosticsOf)
})

/**
 * The problems of the instance script, which the panel marks and the footer lists.
 */
const instanceDiagnostics = computed(() => {
  return [...aslDiagnosticsOf(panels.value.instance.text), ...assetDiagnostics.value.instance].toSorted(
    compareDiagnosticsOf,
  )
})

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
  let target = instancePanel.value

  if (panel === 'main') {
    target = mainPanel.value
  }

  target?.revealPosition(diagnostic.line, diagnostic.column)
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
      <ScriptPanel
        ref="mainPanel"
        panel-key="main"
        :title="mainTitle"
        :panel="panels.main"
        :path="paths.main"
        :summary="footerSummaryOf(panels.main.text)"
        :can-revert="canRevertOf('main')"
        :can-undo="canUndoOfPanel('main')"
        :can-redo="canRedoOfPanel('main')"
        :segments="mainSegments"
        :whitespace-visible="aslWhitespace.main"
        :read-only="state !== 'ready'"
        :diagnostics="mainDiagnostics"
        :completion-source="completionSource"
        :extensions="mainSymbolExtensions"
        @prettify="prettifyOf('main')"
        @revert="revertOf('main')"
        @undo="undoInPanel('main')"
        @redo="redoInPanel('main')"
        @update:text="updateTextOf('main', $event)"
        @toggle-whitespace="toggleWhitespaceOf('main')"
        @go-to="goToProblemOf('main', $event)"
      />
      <ScriptPanel
        v-if="instancePath !== undefined"
        ref="instancePanel"
        panel-key="instance"
        :title="t('scripts.instancePanel')"
        :panel="panels.instance"
        :path="paths.instance"
        :summary="footerSummaryOf(panels.instance.text)"
        :can-revert="canRevertOf('instance')"
        :can-undo="canUndoOfPanel('instance')"
        :can-redo="canRedoOfPanel('instance')"
        :segments="instanceSegments"
        :whitespace-visible="aslWhitespace.instance"
        :read-only="state !== 'ready'"
        :diagnostics="instanceDiagnostics"
        :completion-source="completionSource"
        :extensions="instanceSymbolExtensions"
        @prettify="prettifyOf('instance')"
        @revert="revertOf('instance')"
        @undo="undoInPanel('instance')"
        @redo="redoInPanel('instance')"
        @update:text="updateTextOf('instance', $event)"
        @toggle-whitespace="toggleWhitespaceOf('instance')"
        @go-to="goToProblemOf('instance', $event)"
      />
    </div>
    <!-- the input of the rename of a name: F2 opens it on the name the caret stands on, and Enter writes the word into
    every place of the script (2026-12-14, the owner) -->
    <Teleport to="body">
      <RenamePopup v-if="rename !== null" :request="rename" input-id="asl-rename-input" @close="closeRename" />
    </Teleport>
  </Modal>
</template>

<style scoped lang="scss">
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
</style>
