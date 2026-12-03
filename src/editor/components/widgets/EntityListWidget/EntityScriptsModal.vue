<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'
import Modal from '../../Modal.vue'
import { readDataFile } from '../../../modules/level/source/dataDir.ts'
import { entityScriptPathsOf } from '../../../modules/level/entities/interactiveModel/paths.ts'
import type { EntityRow } from '../../../modules/level/entities/entityRows.ts'

/**
 * The scripts of an entity, as plain text.
 *
 * @remarks
 * The game keeps two scripts for an entity: the one beside its model (the **main** script), and the one in a folder of
 * the four digit identifier of the instance (the **instance** script). The dialog reads both from the data directory and
 * shows them side by side, each in a panel of its own that scrolls, so the author reads the ASL of an entity without
 * leaving the editor (2026-12-03, the owner).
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
        <pre data-script="main">{{ texts.main }}</pre>
      </section>
      <section class="panel">
        <header>
          <h3>Instance script</h3>
          <p class="path" data-script-path="instance">{{ paths.instance }}</p>
        </header>
        <pre data-script="instance">{{ texts.instance }}</pre>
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

  header {
    flex: none;
    padding: 0 2px 6px;
    border-bottom: 1px solid $border-dark;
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

  // the script: plain text, the way the game writes it, and the panel scrolls on its own
  pre {
    flex: 1;
    min-height: 0;
    margin: 6px 0 0;
    padding: 6px;
    overflow: auto;
    color: $text;
    font-family: monospace;
    font-size: 11px;
    line-height: 1.35;
    white-space: pre;
    background: $surface-app;
    border: 1px solid $border-dark;
    border-radius: 3px;
  }
}
</style>
