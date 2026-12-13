<script setup lang="ts">
import { RotateCcw } from 'lucide-vue-next'
import { computed, onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch } from 'vue'
import Modal from '../../Modal.vue'
import RowActionButton from '../../RowActionButton.vue'
import ScriptSourceBadge from '../../ScriptSourceBadge.vue'
import CodeEditorFooter from '../../codeEditor/CodeEditorFooter.vue'
import CodeMirrorEditor from '../../codeEditor/CodeMirrorEditor.vue'
import { readDataFile } from '../../../modules/level/source/dataDir.ts'
import { levelZipData } from '../../../modules/level/source/levelZip.ts'
import { zipFilesOf, type ZipFiles } from '../../../modules/level/source/zipFiles.ts'
import { aslWhitespace, type AslPanel } from '../../../modules/asl/editorPrefs.ts'
import type { CodeDiagnostic } from '../../../modules/editorText/diagnostics.ts'
import { lineCountOf } from '../../../modules/editorText/lines.ts'
import {
  createScriptEditWriter,
  normalizeScriptTextOf,
  scriptEditKeyOf,
  scriptEditStore,
  scriptMarkOf,
  type ScriptEdit,
  type ScriptEditWriter,
  type ScriptMark,
} from '../../../modules/asl/scriptEdits.ts'
import { aslSegmentsOf, type AslSegment } from '../../../modules/asl/segments.ts'

/**
 * The scripts of an entity, and the editor of them.
 *
 * @remarks
 * The game keeps two scripts for an entity: the one beside its model (the **main** script), and the one in a folder of
 * the four digit identifier of the instance (the **instance** script). The dialog shows them side by side, each in a
 * panel of its own that scrolls, so the author reads the ASL of an entity without leaving the editor (2026-12-03, the
 * owner).
 *
 * The panels are **editors**: a `textarea` holds the text, and the browser keeps its own undo (`Ctrl+Z`), so the undo of
 * the field is the undo of the text and not the undo of the level (2026-12-04, the owner: the two must not be mixed).
 * The text of the field is transparent, and the shared editor of the sources draws the colors of the language under it,
 * piece by piece, from the tokens of {@link aslSegmentsOf} (2026-12-06, the owner: the one editor of the two).
 *
 * The text goes into the browser storage as the author types it ({@link scriptEditStore}), a record for the level and
 * the path, so a reload of the page does not lose the work. The file of the data directory is the baseline of the
 * **Edited** mark: the mark says the text of the panel is not the one of the game any more. A panel can be reverted to
 * the file, which forgets the record.
 *
 * A panel reads its file from the **zip the level came from** first, and from the data directory after it: a level of
 * a zip carries the scripts of its own entities (a mod's `marker.asl` beside its model), and the game's own scripts are
 * in the data directory (2026-12-13, the owner: a level of a zip showed empty panels until the data directory arrived).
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
   * text of the session, the marks compare it to the file.
   */
  readonly levelFingerprint: string | undefined
}>()

const emit = defineEmits<{
  close: []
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
 * The panel of a script the dialog does not show: the player has no instance script.
 */
const EMPTY_PANEL: Panel = { fileText: '', found: false, source: undefined, text: '' }

/**
 * The text of the editor, the file behind it and the export, by the panel.
 */
const panels = shallowRef<{ readonly main: Panel; readonly instance: Panel }>({
  main: EMPTY_PANEL,
  instance: EMPTY_PANEL,
})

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
 * The tooltip of the mark of an edited script.
 *
 * @remarks
 * The file of the data directory is the original of the game: the mark says the text of the panel is not that one any
 * more, so the export of the level is the way the text goes back to the game (2026-12-05, the owner).
 */
const EDITED_TOOLTIP = 'The code differs from the original script that can be found in the pak files'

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
 * Reads the file of a script: the zip of the level first, the data directory after it.
 *
 * @remarks
 * The files of the level win over the files of the game: a zip carries the scripts of its own entities, and the data
 * directory has the ones the game ships (the player, `human_base`, the doors). A zip without the file falls back to the
 * data directory, so a level of the game opens as it did.
 *
 * @param path The path of the script, inside the level and inside the data directory.
 *
 * @returns The text of the file, and whether the two sources have it.
 */
async function readScriptOf(path: string): Promise<ScriptFile> {
  try {
    const zip = await zipFilesOfLevel()

    if (zip !== undefined) {
      // the path of the script, and not its name: the instance script of another entity is another file
      const bytes = await zip.readByPath(path)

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
 * Builds the state of a panel from its file and its record.
 *
 * @remarks
 * A record that holds the text of the file says nothing (the author typed and undid the whole of it): it is dropped, so
 * the entity list does not mark a row the dialog shows the file for.
 *
 * @param file The file of the data directory.
 * @param recordKey The key of the record of the panel, when the level has a fingerprint.
 *
 * @returns The state of the panel.
 */
function panelOf(file: ScriptFile, recordKey: string | undefined): Panel {
  if (recordKey === undefined) {
    return { fileText: file.text, found: file.found, source: file.source, text: file.text }
  }

  const edit = scriptEditStore.readOf(recordKey)

  if (edit === undefined) {
    return { fileText: file.text, found: file.found, source: file.source, text: file.text }
  }

  if (edit.text === file.text) {
    writer.forgetOf(recordKey)

    return { fileText: file.text, found: file.found, source: file.source, text: file.text }
  }

  return { fileText: file.text, found: file.found, source: file.source, text: edit.text }
}

/**
 * Reads the two scripts of the entity, with the records of the edits.
 */
async function load(): Promise<void> {
  // a target that changes while the dialog is open writes what the panel before it waited on
  writer.flush()
  state.value = 'loading'

  const main = await readScriptOf(props.mainPath)
  const { instancePath } = props
  let instance: ScriptFile | undefined

  if (instancePath !== undefined) {
    instance = await readScriptOf(instancePath)
  }

  let instancePanel = EMPTY_PANEL

  if (instance !== undefined) {
    instancePanel = panelOf(instance, records.value?.instance)
  }

  panels.value = { main: panelOf(main, records.value?.main), instance: instancePanel }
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
 * Says what a panel marks.
 *
 * @param panel The state of the panel.
 *
 * @returns The marks of the panel.
 */
function markOf(panel: Panel): ScriptMark {
  let edit: ScriptEdit | undefined

  if (panel.text !== panel.fileText) {
    edit = { text: panel.text }
  }

  let fileText: string | undefined

  if (panel.found) {
    fileText = panel.fileText
  }

  return scriptMarkOf(edit, fileText)
}

/**
 * The marks of the two panels.
 */
const marks = computed<{ readonly main: ScriptMark; readonly instance: ScriptMark }>(() => {
  return { main: markOf(panels.value.main), instance: markOf(panels.value.instance) }
})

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
 * Writes the record of a panel, or forgets it when the text is the file's.
 *
 * @param key The panel to save.
 * @param text The text of the editor.
 */
function saveOf(key: PanelKey, text: string): void {
  const recordKey = records.value?.[key]

  if (recordKey === undefined) {
    return
  }

  const panel = panels.value[key]

  if (panel.found && text === panel.fileText) {
    writer.forgetOf(recordKey)

    return
  }

  writer.saveOf(recordKey, { text })
}

/**
 * Takes the text of a panel from the field of the shared editor.
 *
 * @param key The panel to write.
 * @param text The text of the field.
 */
function updateTextOf(key: PanelKey, text: string): void {
  const panel = panels.value[key]

  if (text === panel.text) {
    return
  }

  panels.value = { ...panels.value, [key]: { ...panel, text } }
  saveOf(key, text)
}

/**
 * Reverts a panel to the file of the data directory.
 *
 * @remarks
 * It is the way back of an edit the author does not want: the record goes, and the panel shows the file again. A file
 * the data directory does not have is an empty text, which is what the panel goes back to.
 *
 * @param key The panel to revert.
 */
function revertOf(key: PanelKey): void {
  const panel = panels.value[key]

  if (panel.text === panel.fileText) {
    return
  }

  const recordKey = records.value?.[key]

  if (recordKey !== undefined) {
    writer.forgetOf(recordKey)
  }

  panels.value = { ...panels.value, [key]: { ...panel, text: panel.fileText } }
}

/**
 * Writes what the dialog waits on (the page is going away).
 */
function flush(): void {
  writer.flush()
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
})
</script>

<template>
  <Modal :title="title" wider @close="emit('close')">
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
            </div>
            <p class="path" data-script-path="main">{{ paths.main }}</p>
          </div>
          <div class="marks">
            <span v-if="marks.main.edited" class="mark is-edited" data-mark="edited" v-tooltip="EDITED_TOOLTIP">
              Edited
            </span>
            <span v-if="!panels.main.found" class="mark is-missing" data-mark="missing">Not in the data directory</span>
            <RowActionButton
              class="revert"
              label="Revert to the data directory"
              :disabled="!canRevertOf('main')"
              muted
              @click="revertOf('main')"
            >
              <RotateCcw :size="14" />
            </RowActionButton>
          </div>
        </header>
        <CodeMirrorEditor
          ref="mainCore"
          class="code"
          data-script="main"
          language="asl"
          :text="panels.main.text"
          :segments="mainSegments"
          field-label="The main script"
          :gutter-min-digits="4"
          :whitespace-visible="aslWhitespace.main"
          guides-visible
          :read-only="state !== 'ready'"
          @update:text="updateTextOf('main', $event)"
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
            </div>
            <p class="path" data-script-path="instance">{{ paths.instance }}</p>
          </div>
          <div class="marks">
            <span v-if="marks.instance.edited" class="mark is-edited" data-mark="edited" v-tooltip="EDITED_TOOLTIP">
              Edited
            </span>
            <span v-if="!panels.instance.found" class="mark is-missing" data-mark="missing">
              Not in the data directory
            </span>
            <RowActionButton
              class="revert"
              label="Revert to the data directory"
              :disabled="!canRevertOf('instance')"
              muted
              @click="revertOf('instance')"
            >
              <RotateCcw :size="14" />
            </RowActionButton>
          </div>
        </header>
        <CodeMirrorEditor
          ref="instanceCore"
          class="code"
          data-script="instance"
          language="asl"
          :text="panels.instance.text"
          :segments="instanceSegments"
          field-label="The instance script"
          :gutter-min-digits="4"
          :whitespace-visible="aslWhitespace.instance"
          guides-visible
          :read-only="state !== 'ready'"
          @update:text="updateTextOf('instance', $event)"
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
  </Modal>
</template>

<style scoped lang="scss">
@use '../../../palette' as *;

.heading {
  display: flex;
  align-items: center;
  gap: 8px;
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

  // the marks and the revert of the panel: the author sees what the dialog holds, and the way back to the file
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

  .is-edited {
    color: $accent;
    border-color: rgba($accent, 0.45);
  }

  .is-pending {
    color: $danger-muted;
    border-color: rgba($danger-muted, 0.45);
  }

  .is-missing {
    color: $text-muted;
    border-color: $border-dark;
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
</style>
