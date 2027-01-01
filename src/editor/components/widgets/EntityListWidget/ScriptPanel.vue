<script setup lang="ts">
import type { CompletionSource } from '@codemirror/autocomplete'
import type { Extension } from '@codemirror/state'
import { Redo2, Undo2, UndoDot, WandSparkles } from 'lucide-vue-next'
import { useTemplateRef } from 'vue'
import { t } from '../../../modules/i18n/i18n.ts'
import RowActionButton from '../../RowActionButton.vue'
import ScriptSourceBadge from '../../ScriptSourceBadge.vue'
import CodeEditorFooter from '../../codeEditor/CodeEditorFooter.vue'
import CodeMirrorEditor from '../../codeEditor/CodeMirrorEditor.vue'
import type { AslSegment } from '../../../modules/asl/segments.ts'
import type { CodeDiagnostic } from '../../../modules/editorText/diagnostics.ts'

/**
 * One script of the entity dialog: its title, its source, its editor and the history of it.
 *
 * @remarks
 * The main and the instance script of an entity are two panels of one dialog. They show the same pieces: the title with
 * the source and the edited badge, the path, the revert and the history actions, the shared editor of the sources and
 * its footer. The panel keeps the drawing; the dialog keeps the files, the history and the records.
 */
defineProps<{
  /**
   * Which script the panel is.
   */
  readonly panelKey: 'main' | 'instance'
  /**
   * The title of the panel.
   */
  readonly title: string
  /**
   * The panel with the source, the found flag and the text of the editor.
   */
  readonly panel: {
    readonly source: 'arx' | 'custom' | undefined
    readonly found: boolean
    readonly text: string
  }
  /**
   * The path of the script in the data directory.
   */
  readonly path: string | undefined
  /**
   * The line of the footer with the count of the text.
   */
  readonly summary: string
  /**
   * Whether the text differs from the file of the data directory.
   */
  readonly canRevert: boolean
  /**
   * Whether the script has a step to take back.
   */
  readonly canUndo: boolean
  /**
   * Whether the script has a step to make again.
   */
  readonly canRedo: boolean
  /**
   * The pieces of the text, with the kind of the color of each.
   */
  readonly segments: readonly AslSegment[]
  /**
   * Whether the marks of the whitespace are drawn.
   */
  readonly whitespaceVisible: boolean
  /**
   * Whether the field takes no edit.
   */
  readonly readOnly: boolean
  /**
   * The problems of the script, which the field underlines and the footer lists.
   */
  readonly diagnostics: readonly CodeDiagnostic[]
  /**
   * The source of the completions of the field.
   */
  readonly completionSource?: CompletionSource
  /**
   * The extensions of the names of the script.
   */
  readonly extensions: readonly Extension[]
}>()

const emit = defineEmits<{
  prettify: []
  revert: []
  undo: []
  redo: []
  'update:text': [text: string]
  'toggle-whitespace': []
  'go-to': [diagnostic: CodeDiagnostic]
}>()

/**
 * The editor of the panel, so the dialog can put the caret on a definition or a problem.
 */
const core = useTemplateRef<InstanceType<typeof CodeMirrorEditor>>('core')

/**
 * The name of a panel, as its labels read: `main` or `instance`.
 *
 * @param panelKey Which script the panel is.
 *
 * @returns The translated name of the panel.
 */
function panelNameOf(panelKey: 'main' | 'instance'): string {
  if (panelKey === 'main') {
    return t('scripts.panel.main')
  }

  return t('scripts.panel.instance')
}

/**
 * Puts the caret of the panel on a line and a column.
 *
 * @param line The line of the script, from one.
 * @param column The column of the line, from one.
 */
function revealPosition(line: number, column: number): void {
  core.value?.revealPosition(line, column)
}

defineExpose({ revealPosition })
</script>

<template>
  <section class="panel" :data-panel="panelKey">
    <header>
      <div class="titles">
        <div class="heading">
          <h3>{{ title }}</h3>
          <ScriptSourceBadge :source="panel.source" />
          <span v-if="canRevert" class="edited-badge" data-mark="edited" v-tooltip="t('scripts.editedTooltip')">
            {{ t('scripts.edited') }}
          </span>
        </div>
        <p class="path" :data-script-path="panelKey">{{ path }}</p>
      </div>
      <div class="marks">
        <span v-if="!panel.found" class="mark is-missing" data-mark="missing">
          {{ t('scripts.notInDataDir') }}
        </span>
        <div class="panel-actions">
          <RowActionButton
            class="prettify"
            :label="t('scripts.prettifyPanel', { panel: panelNameOf(panelKey) })"
            :disabled="readOnly"
            @click="emit('prettify')"
          >
            <WandSparkles :size="14" />
          </RowActionButton>
          <RowActionButton class="revert" :label="t('scripts.revert')" :disabled="!canRevert" @click="emit('revert')">
            <UndoDot :size="14" />
          </RowActionButton>
          <RowActionButton
            class="history-undo"
            data-history="undo"
            :label="t('scripts.undoPanel', { panel: panelNameOf(panelKey) })"
            :tooltip="t('scripts.undoPanelTooltip', { panel: panelNameOf(panelKey) })"
            :disabled="!canUndo"
            @click="emit('undo')"
          >
            <Undo2 :size="14" />
          </RowActionButton>
          <RowActionButton
            class="history-redo"
            data-history="redo"
            :label="t('scripts.redoPanel', { panel: panelNameOf(panelKey) })"
            :tooltip="t('scripts.redoPanelTooltip', { panel: panelNameOf(panelKey) })"
            :disabled="!canRedo"
            @click="emit('redo')"
          >
            <Redo2 :size="14" />
          </RowActionButton>
        </div>
      </div>
    </header>
    <CodeMirrorEditor
      ref="core"
      class="code"
      :data-script="panelKey"
      language="asl"
      :text="panel.text"
      :segments="segments"
      :completion-source="completionSource"
      :field-label="t('scripts.thePanel', { panel: panelNameOf(panelKey) })"
      :extra-extensions="extensions"
      :diagnostics="diagnostics"
      :gutter-min-digits="4"
      :whitespace-visible="whitespaceVisible"
      comment-prefix="//"
      guides-visible
      host-history
      :read-only="readOnly"
      @update:text="emit('update:text', $event)"
      @undo="emit('undo')"
      @redo="emit('redo')"
    />
    <CodeEditorFooter
      :diagnostics="diagnostics"
      :summary="summary"
      :whitespace-visible="whitespaceVisible"
      :whitespace-label="t('diagnostics.whitespace')"
      @toggle-whitespace="emit('toggle-whitespace')"
      @go-to="emit('go-to', $event)"
    />
  </section>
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

.panel {
  // the look of the shared editor: the panel is a little denser than the `.rooms` widget, so the two scripts fit beside
  // each other (the colors, the marks and the guides come from the editor, the size and the padding from here)
  --code-font-size: 11px;
  --code-line-height: 1.35;
  --code-padding: 6px 8px 6px 0;
  --code-gutter-inset: 6px;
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
  text-underline-offset: 4px;
  cursor: pointer;
}
</style>
