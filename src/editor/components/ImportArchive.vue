<script setup lang="ts">
import { FolderOpen, LoaderCircle } from 'lucide-vue-next'
import { computed, nextTick, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { t } from '../modules/i18n/i18n.ts'
import { prepareLoadedMap } from '../modules/level/edit/lighting.ts'
import { levelStore } from '../modules/level/edit/levelStore.ts'
import {
  adoptEditorFilesOf,
  adoptHistoryOf,
  applyRoomsDraftOfLevel,
  currentMapId,
  currentMapManifest,
  currentMapSettings,
  moveCameraToPoseOfOpen,
  rememberCustomMap,
  restorePersistedHistory,
  zipManifestOf,
  zipSettingsOf,
} from '../modules/level/source/maps.ts'
import { createZipLevelSource } from '../modules/level/source/zipSource.ts'
import { loadRoomNamesOf } from '../modules/rooms/roomNamesStart.ts'
import { nextFrame } from '../modules/nextFrame.ts'
import Button from './Button.vue'

/**
 * How a level comes back into the editor from a file: an archive (zip, rar, 7z or tar) of a level.
 *
 * @remarks
 * The section is one part of the import dialog: the author chooses the archive, then opens it. The three level files
 * are found by their extension and the name of their level folder, or by the manifest of the archive (see
 * `modules/level/source/zipSource.ts`). A ZIP is read by JSZip and a RAR, 7z or TAR by libarchive. The level it holds
 * replaces the one on the screen.
 */
const emit = defineEmits<{
  busy: [value: boolean]
  opened: []
}>()

const zipInput = useTemplateRef<HTMLInputElement>('zipInput')

const chosenFile = shallowRef<File>()

const busy = ref(false)

const failure = ref('')

watch(busy, (value) => {
  emit('busy', value)
})

const fileName = computed(() => {
  return chosenFile.value?.name ?? ''
})

const hasFileName = computed(() => {
  return fileName.value !== ''
})

const fileNameLabel = computed(() => {
  if (fileName.value === '') {
    return t('import.archive.noFile')
  }

  return fileName.value
})

const canOpen = computed(() => {
  return !busy.value && chosenFile.value !== undefined
})

function chooseArchive(): void {
  const input = zipInput.value

  if (input === undefined || input === null) {
    return
  }

  input.value = ''
  input.click()
}

/**
 * Takes the archive the author chose.
 *
 * @param event The change of the file input.
 */
function readArchive(event: Event): void {
  const input = event.target

  if (!(input instanceof HTMLInputElement)) {
    return
  }

  const file = input.files?.item(0)

  // the input keeps its value otherwise, so the same archive could not be chosen twice
  input.value = ''

  if (file === null || file === undefined) {
    return
  }

  failure.value = ''
  chosenFile.value = file
}

/**
 * Opens the chosen archive and replaces the level on the screen with it.
 *
 * @remarks
 * The load runs through the level store, which reads the three files of the level, prepares its textures and light,
 * and publishes the map. The map keeps the name and the size of the archive, so the camera can find the pose the
 * archive was left at (a zip is a value of the session, its pose belongs to the name and the size of the zip).
 */
async function openArchive(): Promise<void> {
  const file = chosenFile.value

  if (file === undefined || busy.value) {
    return
  }

  busy.value = true
  failure.value = ''

  // the button has to read as busy before the load takes the thread: one frame of it
  await nextFrame()

  try {
    const data = await file.arrayBuffer()

    // the textures of the zip are painted on the level before the views get it (see `openLevel`'s prepare step)
    const source = createZipLevelSource(file.name, data)

    await levelStore.openLevel(source, async (map, onProgress): Promise<void> => {
      await prepareLoadedMap(map, source.data(), onProgress)
    })

    if (levelStore.status.value !== 'ready') {
      failure.value = levelStore.error.value ?? t('import.archive.openFailed')

      return
    }

    // the new level has its own prompt: the zip joins the list first, so the camera can find the pose the zip was left
    // at (a zip is a value of the session, its pose belongs to the name and the size of the zip)
    currentMapId.value = rememberCustomMap(file.name, data)
    currentMapManifest.value = zipManifestOf(source)
    currentMapSettings.value = zipSettingsOf(source)
    adoptHistoryOf(currentMapId.value, source, levelStore.map.value?.fingerprint)
    adoptEditorFilesOf(currentMapId.value, source, levelStore.map.value?.fingerprint)
    await nextTick()
    await applyRoomsDraftOfLevel()

    // the names of the level are the room ids of its file: they are read before the stored steps come back, so a
    // rename of the history writes them under the version of the file this level was loaded as
    loadRoomNamesOf(currentMapId.value, levelStore.map.value, currentMapManifest.value?.roomNames)

    // the steps the archive carries come back on the level the same way they do on a reload, and then the camera goes
    // where the zip was last left, or to the spawn of its player
    await restorePersistedHistory()
    moveCameraToPoseOfOpen(currentMapId.value)

    emit('opened')
  } catch (error: unknown) {
    if (error instanceof Error) {
      failure.value = error.message
    } else {
      failure.value = t('import.archive.openFailed')
    }
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="ImportArchive">
    <input
      ref="zipInput"
      class="zip-input"
      type="file"
      accept=".zip,.rar,.7z,.tar,.tar.gz,.tgz"
      :aria-label="t('import.archive.aria')"
      @change="readArchive"
    />

    <div class="field">
      <div class="file-row">
        <button class="choose" type="button" :disabled="busy" @click="chooseArchive">
          {{ t('import.archive.choose') }}
        </button>
        <span class="file-name" :class="{ 'is-empty': !hasFileName }">{{ fileNameLabel }}</span>
      </div>
      <p class="helper">{{ t('import.archive.formats') }}</p>
    </div>

    <p v-if="failure !== ''" class="failure">{{ failure }}</p>

    <Button class="open-level" :label="t('import.archive.open')" :disabled="!canOpen" @click="openArchive">
      <LoaderCircle v-if="busy" class="spinner" :size="14" />
      <FolderOpen v-else :size="14" />
    </Button>
    <p class="helper">{{ t('import.archive.helper') }}</p>
  </div>
</template>

<style scoped lang="scss">
@use '../palette' as *;

.ImportArchive {
  display: block;

  // the picker of the archive: the button of the section is the way in, the input stays out of the way of the dialog
  .zip-input {
    display: none;
  }
}

.helper {
  margin: 3px 0 0;
  color: $text-subtle;
  font-size: 0.9em;
}

// one value of the import section: the label above the field, the helper lines under it (the same as the export dialog)
.field {
  margin-bottom: 14px;

  .file-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .choose {
    flex: none;
    padding: 4px 8px;
    color: $text-strong;
    font: inherit;
    background: $surface-raised;
    border: 1px solid $border-strong;
    border-radius: 4px;
    cursor: pointer;

    &:hover:not(:disabled) {
      background: $surface-float;
      border-color: $interactive;
    }

    &:disabled {
      opacity: 0.6;
      cursor: default;
    }
  }

  .file-name {
    overflow: hidden;
    color: $text;
    text-overflow: ellipsis;
    white-space: nowrap;

    &.is-empty {
      color: $text-subtle;
    }
  }
}

.failure {
  margin: 0 0 14px;
  color: $danger-bright;
}

.spinner {
  animation: ImportArchive-spin 1s linear infinite;
}

@keyframes ImportArchive-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
