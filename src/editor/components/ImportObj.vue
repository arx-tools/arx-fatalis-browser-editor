<script setup lang="ts">
import { FileUp, LoaderCircle } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { BLANK_LEVEL_TEXTURE } from '../../generator/assets.ts'
import { commandOf } from '../modules/history/commands.ts'
import { createImportMeshRecord } from '../modules/history/records/import.ts'
import type { ImportMeshTexture } from '../modules/history/records/types.ts'
import { runStep } from '../modules/level/edit/editing.ts'
import { registerLevelTexture } from '../modules/level/edit/levelTextures.ts'
import { levelStore } from '../modules/level/edit/levelStore.ts'
import { fileNameOfPath, mtllibsOfObj, parseMtl, type MtlMaterial } from '../modules/level/import/objMaterials.ts'
import { DEFAULT_OBJ_SCALE, polygonsOfObj } from '../modules/level/import/objPolygons.ts'
import { NO_ROOM } from '../modules/rooms/roomList.ts'
import { selectionStore } from '../modules/selection/selectionStore.ts'
import { addDroppedTextures, entryOfName, stemOf } from '../modules/textures/textureCatalog.ts'
import Button from './Button.vue'
import Modal from './Modal.vue'

/**
 * How an OBJ file comes into the level: a mesh of its own, at the origin of the level, in a room of its own.
 *
 * @remarks
 * The dialog is the way in of the mesh (TODO 304): a file, the scale and the three turns, and the faces are built into
 * the level with the step of the history (see `importMeshCommandOf`), so the undo takes them out again. The mesh goes to
 * the **origin of the level**, which is the scene position and the middle of the editor's own space (2026-11-26, the
 * owner), and it makes a **room of its own**: the faces of the level and the faces of the file do not share a room, and
 * the room map reads the new mesh as one piece. After the step the new faces are the **selection**, so the gizmos, the
 * texture mapper and the selection inspector work on them right away.
 *
 * The material libraries of the file come with the OBJ: the author picks the `.mtl` and its texture files beside the
 * OBJ, and the faces take the container of their material's `map_Kd` texture. A material without a texture (or a
 * texture the editor cannot find) keeps the **missing texture of the generator** (`jorge-[stone].jpg`), and a hand
 * painted face is a `setTexture` step the editor already has.
 */
const isOpen = ref(false)

const fileName = ref('')

/**
 * The text of the file, ready for the step.
 */
const raw = ref<string>()

/**
 * The files the author chose, the OBJ and the companions of its materials.
 */
const selectedFiles = ref<File[]>([])

/**
 * How much a unit of the file grows, in the units of the game.
 */
const scale = ref<number>(DEFAULT_OBJ_SCALE)

/**
 * How the mesh is turned, in degrees, around the axes of the game.
 */
const rotation = ref({ x: 0, y: 0, z: 0 })

/**
 * What the import does now: the parse of a big file is not a moment, so the button says when it runs.
 */
const busy = ref(false)

const failure = ref('')

const map = computed(() => {
  return levelStore.map.value
})

const canImport = computed(() => {
  return !busy.value && raw.value !== undefined && map.value !== undefined
})

/**
 * The line under the file field: the name of the file, or the invitation to choose one.
 */
const fileNameLabel = computed(() => {
  if (fileName.value === '') {
    return 'no file chosen'
  }

  const companions = selectedFiles.value.length - 1

  if (companions > 0) {
    return `${fileName.value} (+${companions} file(s))`
  }

  return fileName.value
})

const hasFileName = computed(() => {
  return fileName.value !== ''
})

/**
 * The file input of the dialog, which the button of the dialog opens.
 */
const fileInput = ref<HTMLInputElement>()

function open(): void {
  failure.value = ''
  isOpen.value = true
}

function close(): void {
  if (busy.value) {
    return
  }

  isOpen.value = false
}

function chooseFile(): void {
  if (fileInput.value !== undefined) {
    fileInput.value.value = ''
  }

  fileInput.value?.click()
}

/**
 * Reads the text of the file the author chose.
 *
 * @param event The change of the file input.
 */
async function readFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  const file = files.find((entry) => {
    return entry.name.toLowerCase().endsWith('.obj')
  })

  if (file === undefined) {
    fileName.value = ''
    raw.value = undefined
    selectedFiles.value = []
    failure.value = 'Choose an .obj file.'

    return
  }

  failure.value = ''
  fileName.value = file.name
  selectedFiles.value = files
  raw.value = await file.text()
}

/**
 * Waits for the next frame, so a long step shows the dialog of its state before it runs.
 *
 * @returns A promise that resolves on the next frame.
 */
function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      resolve()
    })
  })
}

/**
 * The extensions of the texture files an OBJ may draw with.
 */
const TEXTURE_FILE_END = /\.(?:jpe?g|bmp|png|tga)$/iu

/**
 * Tells whether a file of the selection is a texture.
 *
 * @param file The file of the selection.
 *
 * @returns True when it is an image.
 */
function isTextureFile(file: File): boolean {
  return file.type.startsWith('image/') || TEXTURE_FILE_END.test(file.name)
}

/**
 * Reads the materials of the MTL files beside an OBJ.
 *
 * @remarks
 * The OBJ names its material libraries in `mtllib`; the author picks those `.mtl` files with the OBJ. A missing library
 * is an error of the import, because the faces would silently keep the placeholder instead of the material's texture.
 *
 * @param objText The OBJ source, as the author chose it.
 * @param files The files the author selected.
 *
 * @returns The materials, by their name.
 *
 * @throws {Error} When the OBJ names a library and the selection has no matching MTL file.
 */
async function selectedMaterialsOf(objText: string, files: readonly File[]): Promise<Map<string, MtlMaterial>> {
  const libraries = mtllibsOfObj(objText)
  const mtlFiles = files.filter((file) => {
    return file.name.toLowerCase().endsWith('.mtl')
  })
  let chosen = mtlFiles

  if (libraries.length > 0) {
    chosen = mtlFiles.filter((file) => {
      return libraries.some((name) => {
        return fileNameOfPath(name).toLowerCase() === file.name.toLowerCase()
      })
    })

    if (chosen.length === 0) {
      throw new Error(`The OBJ names its material library (${libraries.join(', ')}), choose the .mtl file with it.`)
    }
  }

  const materials = new Map<string, MtlMaterial>()

  for (const file of chosen) {
    const parsed = parseMtl(await file.text())

    for (const [name, material] of parsed) {
      materials.set(name, material)
    }
  }

  return materials
}

/**
 * The texture of a material, when the editor can find its file.
 *
 * @param material The material of the MTL.
 * @param imageFiles The texture files the author selected.
 *
 * @returns The name of the texture the editor knows, or `undefined` when it has no file for it.
 */
function textureNameOfMaterial(material: MtlMaterial, imageFiles: readonly File[]): string | undefined {
  if (material.textureName === undefined) {
    return undefined
  }

  const path = fileNameOfPath(material.textureName)
  const selected = imageFiles.find((file) => {
    return stemOf(file.name) === stemOf(path)
  })
  const entry = entryOfName(selected?.name ?? path)

  return entry?.name
}

/**
 * Builds the faces of the file into the level, as one step of the history.
 *
 * @remarks
 * The containers of the materials are the ones the level has for their textures, and new ones otherwise (the level
 * keeps them after the step, and the undo takes the ones this step added away with the faces). The material without a
 * texture, and the one whose texture the editor does not have, draw with the missing texture of the generator.
 */
async function importMesh(): Promise<void> {
  const level = map.value
  const text = raw.value

  if (level === undefined || text === undefined) {
    return
  }

  busy.value = true
  failure.value = ''

  // the parse of a file of a few thousand faces ties the frame: the dialog says it runs before the work starts
  await nextFrame()

  try {
    const files = selectedFiles.value
    const materials = await selectedMaterialsOf(text, files)
    const imageFiles = files.filter(isTextureFile)

    if (imageFiles.length > 0) {
      await addDroppedTextures(imageFiles)
    }

    const textureNames = new Map<string, string>()

    for (const [name, material] of materials) {
      const textureName = textureNameOfMaterial(material, imageFiles)

      if (textureName !== undefined) {
        textureNames.set(name, textureName)
      }
    }

    for (const textureName of new Set(textureNames.values())) {
      const file = imageFiles.find((entry) => {
        return stemOf(entry.name) === stemOf(textureName)
      })

      if (file !== undefined) {
        await registerLevelTexture(textureName, await file.arrayBuffer())
      }
    }

    let nextContainerId = level.nextTextureContainerId()
    const containers = new Map<number, ImportMeshTexture>()
    const idsByName = new Map<string, number>()

    /**
     * The container of a texture, the one of the level or a new one.
     *
     * @param name The name of the texture.
     *
     * @returns The id of the container.
     */
    function containerOf(name: string): number {
      const existing = level?.textureContainerIdOfName(name)

      if (existing !== undefined) {
        if (!containers.has(existing)) {
          containers.set(existing, { texture: { id: existing, name }, addedTexture: false })
        }

        return existing
      }

      const known = idsByName.get(name)

      if (known !== undefined) {
        return known
      }

      const id = nextContainerId

      nextContainerId = nextContainerId + 1
      idsByName.set(name, id)
      containers.set(id, { texture: { id, name }, addedTexture: true })

      return id
    }

    const defaultContainer = containerOf(BLANK_LEVEL_TEXTURE)
    const polygons = polygonsOfObj(text, {
      scale: scale.value,
      rotation: rotation.value,
      origin: level.scenePosition,
      textureContainerId: defaultContainer,
      textureContainerIdOfMaterial: (material): number => {
        const textureName = textureNames.get(material)

        if (textureName === undefined) {
          return defaultContainer
        }

        return containerOf(textureName)
      },
      // the faces of the mesh are in no room: the game draws the polygons from the rooms of the level, so a face in no
      // room has a collision and no picture (2026-11-27, the owner's test). A room of its own does not help, because the
      // faces of the level are in theirs: the author puts the mesh into the rooms of the level it stands in (the Room
      // Inspector's moves), and until then the export says that the faces have no room (2026-11-27, the owner)
      room: NO_ROOM,
    })

    if (polygons.length === 0) {
      failure.value = 'The file has no face the editor can import.'

      return
    }

    const first = level.polygons.length
    const usedContainers = containers.values().toArray()
    const primary = usedContainers[0]

    if (primary === undefined) {
      failure.value = 'The file has no texture container the editor can import.'

      return
    }

    const command = commandOf(
      createImportMeshRecord(polygons, primary.texture, primary.addedTexture, { textures: usedContainers }),
      level,
    )

    if (command === undefined) {
      failure.value = 'The level can not take the mesh.'

      return
    }

    runStep(command)
    selectionStore.selectFaces(
      Array.from({ length: polygons.length }, (_unused, position) => {
        return first + position
      }),
      'replace',
    )

    isOpen.value = false
  } catch (error: unknown) {
    if (error instanceof Error) {
      failure.value = error.message
    } else {
      // eslint-disable-next-line no-restricted-syntax -- the value is unknown, and the wrapper is the coercion that can not throw
      failure.value = String(error)
    }
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="ImportObj">
    <button
      class="open"
      type="button"
      :disabled="!map"
      aria-label="Import a mesh from an OBJ file"
      v-tooltip="'Import a mesh from an OBJ file'"
      @click="open"
    >
      <FileUp :size="14" />
      <span class="label">Import OBJ</span>
    </button>
    <input
      ref="fileInput"
      class="file-input"
      type="file"
      accept=".obj,.mtl,.bmp,.jpg,.jpeg,.png,.tga,image/*,text/plain"
      multiple
      aria-label="An OBJ file"
      @change="readFile"
    />

    <Modal v-if="isOpen" title="Import OBJ" @close="close">
      <div class="field">
        <label for="import-obj-file">File</label>
        <div class="file-row">
          <button class="choose" type="button" @click="chooseFile">Choose file</button>
          <span class="file-name" :class="{ 'is-empty': !hasFileName }">{{ fileNameLabel }}</span>
        </div>
        <p class="helper">
          Choose the .obj with its .mtl and texture files. The mesh goes to the origin of the level, in a room of its
          own, and the faces take the textures of their materials. A material without a texture keeps the missing
          texture.
        </p>
      </div>

      <div class="field">
        <label for="import-obj-scale">Scale</label>
        <input id="import-obj-scale" v-model.number="scale" type="number" step="1" min="0" autocomplete="off" />
        <p class="helper">
          How much a unit of the file grows: one keeps the units of the file, and a hundred puts a meter of the model
          into the centimeters of the game.
        </p>
      </div>

      <div class="field">
        <label>Rotation</label>
        <div class="turns">
          <label for="import-obj-rotation-x">
            <span>X</span>
            <input id="import-obj-rotation-x" v-model.number="rotation.x" type="number" step="15" autocomplete="off" />
          </label>
          <label for="import-obj-rotation-y">
            <span>Y</span>
            <input id="import-obj-rotation-y" v-model.number="rotation.y" type="number" step="15" autocomplete="off" />
          </label>
          <label for="import-obj-rotation-z">
            <span>Z</span>
            <input id="import-obj-rotation-z" v-model.number="rotation.z" type="number" step="15" autocomplete="off" />
          </label>
        </div>
        <p class="helper">In degrees, applied in the order of the axes. The new faces are selected after the import.</p>
      </div>

      <p v-if="failure !== ''" class="failure">{{ failure }}</p>

      <template #actions>
        <Button class="import" label="Import" :disabled="!canImport" @click="importMesh">
          <LoaderCircle v-if="busy" class="spinner" :size="14" />
          <FileUp v-else :size="14" />
        </Button>
      </template>
    </Modal>
  </div>
</template>

<style scoped lang="scss">
@use '../palette' as *;

// the way in of a mesh: the same frame as the buttons of the header, with its own label
.ImportObj {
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

    &:hover:not(:disabled) {
      background: $surface-panel;
    }

    &:disabled {
      opacity: 0.5;
      cursor: default;
    }

    .label {
      white-space: nowrap;
    }
  }

  // the picker of the file: the button of the dialog is the way in, the input stays out of the way of the header
  .file-input {
    display: none;
  }
}

// the dialog: `Modal.vue` teleports its content to the body, so these elements are **not** under `.ImportObj`, and the
// styles of the dialog are at the top level of the block

// one value of the dialog: the label above the field, the helper lines under it (the same as the export dialog)
.field {
  margin-bottom: 14px;

  > label {
    display: block;
    margin-bottom: 3px;
    color: $text;
  }

  input {
    box-sizing: border-box;
    width: 100%;
    padding: 4px 6px;
    color: $text-strong;
    font: inherit;
    background: $surface-panel;
    border: 1px solid $border;
    border-radius: 4px;

    &:focus {
      border-color: $interactive;
      outline: none;
    }
  }

  .helper {
    margin: 3px 0 0;
    color: $text-subtle;
    font-size: 0.9em;
  }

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

    &:hover {
      background: $surface-float;
      border-color: $interactive;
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

  .turns {
    display: flex;
    gap: 8px;

    label {
      display: flex;
      flex: 1;
      align-items: center;
      gap: 6px;

      span {
        flex: none;
        width: 12px;
        color: $text-muted;
      }
    }
  }
}

.failure {
  margin: 0 0 14px;
  color: $danger-bright;
}

.spinner {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
