<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'
import Modal from '../../Modal.vue'
import { readDataFile } from '../../../modules/level/source/dataDir.ts'
import { entityScriptPathsOf } from '../../../modules/level/entities/interactiveModel/paths.ts'
import type { EntityRow } from '../../../modules/level/entities/entityRows.ts'
import { aslLinesOf } from '../../../modules/asl/tokens.ts'

/**
 * The scripts of an entity, with their lines and their tokens.
 *
 * @remarks
 * The game keeps two scripts for an entity: the one beside its model (the **main** script), and the one in a folder of
 * the four digit identifier of the instance (the **instance** script). The dialog reads both from the data directory and
 * shows them side by side, each in a panel of its own that scrolls, so the author reads the ASL of an entity without
 * leaving the editor (2026-12-03, the owner).
 *
 * The panels are **line numbered** and **colored** by the ASL tokens (`modules/asl/tokens.ts`): the commands, the
 * events, the flow, the variables (the `£`/`§` sigils of the game's scripts), the labels, the strings and the numbers,
 * with the colors of the VS Code extension of the language (TODO 374).
 *
 * The data directory is the source: a session without one, or without the file, says which path it looked for instead
 * of showing an empty panel.
 */
const props = defineProps<{
  /**
   * The row of the entity the dialog belongs to.
   */
  readonly row: EntityRow
}>()

const emit = defineEmits<{
  close: []
}>()

/**
 * The path of the two scripts of the entity.
 */
const paths = computed(() => {
  return entityScriptPathsOf({ identifier: props.row.identifier, name: props.row.name })
})

/**
 * The text of the two scripts, by their key.
 */
const texts = shallowRef<{ readonly main: string; readonly instance: string }>({
  main: 'Loading...',
  instance: 'Loading...',
})

/**
 * The lines of the two scripts, each as its tokens.
 *
 * @remarks
 * The empty text of a missing script has no line at all: the panel stays empty, without a number in its gutter.
 */
const lines = computed(() => {
  return { main: aslLinesOf(texts.value.main), instance: aslLinesOf(texts.value.instance) }
})

/**
 * What the dialog has to say of the files.
 */
const state = shallowRef<'loading' | 'ready' | 'missing'>('loading')

/**
 * Reads one script, or leaves the panel empty when the file is not there.
 *
 * @remarks
 * The scripts of the game are **ISO 8859-15**, not UTF-8 (2026-12-03, the owner: `npc/human_base/human_base.asl` has the
 * affected characters at its start), so the bytes are decoded with that label; a panel of a file the data directory does
 * not have stays empty, the way the owner asked.
 *
 * @param path The path of the script inside the data directory.
 *
 * @returns The text of the script, or an empty string when the file is not there.
 */
async function readScriptOf(path: string): Promise<string> {
  const bytes = await readDataFile(path)

  if (bytes === undefined) {
    return ''
  }

  return new TextDecoder('iso-8859-15').decode(bytes)
}

/**
 * Reads the two scripts of the entity from the data directory.
 */
async function load(): Promise<void> {
  state.value = 'loading'
  texts.value = { main: 'Loading...', instance: 'Loading...' }

  const main = await readScriptOf(paths.value.main)
  const instance = await readScriptOf(paths.value.instance)

  texts.value = { main, instance }
  state.value = 'ready'
}

watch(
  () => {
    return props.row.index
  },
  () => {
    load().catch(() => {
      texts.value = { main: '', instance: '' }
      state.value = 'missing'
    })
  },
  { immediate: true },
)
</script>

<template>
  <Modal :title="`Scripts of ${row.entityName}`" wider @close="emit('close')">
    <div class="scripts" :data-state="state" :data-entity="row.index">
      <section class="panel">
        <header>
          <h3>Main script</h3>
          <p class="path" data-script-path="main">{{ paths.main }}</p>
        </header>
        <div class="code" data-script="main">
          <div class="gutter" aria-hidden="true">
            <span v-for="(_line, index) in lines.main" :key="index" class="number">{{ index + 1 }}</span>
          </div>
          <pre class="text"><template v-for="(_line, index) in lines.main" :key="index"><span
                v-for="(token, at) in _line"
                :key="at"
                :class="`token-${token.kind}`"
                :data-token="token.kind"
              >{{ token.text }}</span><br v-if="index < lines.main.length - 1" /></template></pre>
        </div>
      </section>
      <section class="panel">
        <header>
          <h3>Instance script</h3>
          <p class="path" data-script-path="instance">{{ paths.instance }}</p>
        </header>
        <div class="code" data-script="instance">
          <div class="gutter" aria-hidden="true">
            <span v-for="(_line, index) in lines.instance" :key="index" class="number">{{ index + 1 }}</span>
          </div>
          <pre class="text"><template v-for="(_line, index) in lines.instance" :key="index"><span
                v-for="(token, at) in _line"
                :key="at"
                :class="`token-${token.kind}`"
                :data-token="token.kind"
              >{{ token.text }}</span><br v-if="index < lines.instance.length - 1" /></template></pre>
        </div>
      </section>
    </div>
  </Modal>
</template>

<style scoped lang="scss">
@use '../../../palette' as *;

.scripts {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  height: min(60vh, 560px);
  padding: 10px;
}

.panel {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;

  // the header takes no line under it: the border of the panels says where the text starts (2026-12-04, the owner)
  header {
    flex: none;
    padding: 0 2px 6px;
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

  // the script: the numbers of the lines in a gutter of their own, and the text beside it, in one scroll box so the two
  // stay in step: the gutter sticks to the left while the text scrolls sideways (TODO 374)
  .code {
    display: flex;
    flex: 1;
    min-height: 0;
    margin: 6px 0 0;
    overflow: auto;
    border: 1px solid $border-dark;
    border-radius: 3px;
    background: $surface-app;
    // the number of the line is the mark of the text under it, not text of its own
    user-select: none;
  }

  .gutter {
    position: sticky;
    left: 0;
    z-index: 1;
    flex: none;
    padding: 6px 6px 6px 8px;
    color: $syntax-gutter;
    font-family: monospace;
    font-size: 11px;
    line-height: 1.35;
    text-align: right;
    background: $surface-app;
    border-right: 1px solid $border-dark;
    user-select: none;

    .number {
      display: block;
      min-width: 4ch;
    }
  }

  .text {
    flex: none;
    margin: 0;
    padding: 6px 8px 6px 6px;
    color: $text;
    font-family: monospace;
    font-size: 11px;
    line-height: 1.35;
    white-space: pre;
    user-select: text;
  }
}

.token-comment {
  color: $syntax-comment;
  font-style: italic;
}

.token-command {
  color: $syntax-command;
}

.token-event {
  color: $syntax-event;
}

.token-flow {
  color: $syntax-flow;
}

.token-variable {
  color: $syntax-variable;
}

.token-string {
  color: $syntax-string;
}

.token-number {
  color: $syntax-number;
}

.token-label {
  color: $syntax-label;
}

.token-operator {
  color: $syntax-operator;
}

.token-interpolation {
  color: $syntax-interpolation;
}

.token-flag {
  color: $syntax-flag;
}

.token-punctuation {
  color: $syntax-punctuation;
}
</style>
