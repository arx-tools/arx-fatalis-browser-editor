<script setup lang="ts">
import { FileUp } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { t } from '../modules/i18n/i18n.ts'
import ImportArchive from './ImportArchive.vue'
import ImportObj from './ImportObj.vue'
import Modal from './Modal.vue'
import SectionTitle from './SectionTitle.vue'

/**
 * The import dialog of the editor: a level archive and an OBJ mesh in one place.
 *
 * @remarks
 * The two imports were two buttons of the header, and their width squeezed the brand and the tools of the layout on a
 * narrower window (TODO 340). The dialog keeps the two ways in together (2026-12-24, the owner): the sections follow
 * each other on one page, each with its own file field and action. The data directory keeps its own button in the
 * header (2026-12-24, the owner's correction after the review).
 */
const isOpen = ref(false)

const archiveBusy = ref(false)

const objBusy = ref(false)

const busy = computed(() => {
  return archiveBusy.value || objBusy.value
})

function open(): void {
  isOpen.value = true
}

function close(): void {
  if (busy.value) {
    return
  }

  isOpen.value = false
}

/**
 * Closes the dialog when the archive replaced the level on the screen.
 */
function onArchiveOpened(): void {
  archiveBusy.value = false
  isOpen.value = false
}

/**
 * Closes the dialog when the mesh is in the level.
 */
function onMeshImported(): void {
  objBusy.value = false
  isOpen.value = false
}
</script>

<template>
  <div class="ImportMap">
    <button class="open" type="button" :aria-label="t('import.open')" v-tooltip="t('import.tooltip')" @click="open">
      <FileUp :size="14" />
      <span class="label">{{ t('import.open') }}</span>
    </button>

    <Modal v-if="isOpen" :title="t('import.open')" @close="close">
      <section class="section">
        <SectionTitle>{{ t('import.archive.section') }}</SectionTitle>
        <ImportArchive @busy="archiveBusy = $event" @opened="onArchiveOpened" />
      </section>

      <section class="section">
        <SectionTitle>{{ t('import.obj.section') }}</SectionTitle>
        <ImportObj @busy="objBusy = $event" @imported="onMeshImported" />
      </section>
    </Modal>
  </div>
</template>

<style scoped lang="scss">
@use '../palette' as *;

// the way in of everything importable: the same frame as the buttons of the header, with its own label
.ImportMap {
  display: inline-flex;
  align-items: center;

  .open {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 22px;
    padding: 0 8px;
    color: $text-icon;
    font: inherit;
    background: transparent;
    border: 1px solid $border;
    border-radius: 4px;
    cursor: pointer;

    &:hover {
      background: $surface-panel;
    }

    .label {
      white-space: nowrap;
    }
  }
}

// the dialog: `Modal.vue` teleports its content to the body, so these elements are **not** under `.ImportMap`, and the
// styles of the dialog are at the top level of the block

.section {
  + .section {
    margin-top: 26px;
    padding-top: 24px;
    border-top: 1px dashed $border-dark;
  }

  // the title of the section carries the inset of the panel's rows; in the dialog the sections start where the fields
  // start, so the two lines keep no horizontal padding
  :deep(.SectionTitle) {
    padding: 0;
  }
}
</style>
