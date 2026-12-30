<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useTemplateRef } from 'vue'
import { Check, GripVertical, Pencil, Plus, Redo2, Trash2, Undo2, UndoDot } from 'lucide-vue-next'
import { t } from '../modules/i18n/i18n.ts'
import type { PresetOption } from '../modules/shell/createEditorShell.ts'
import { useEditorShell } from '../modules/shell/editorShellContext.ts'
import IconButton from './IconButton.vue'
import Modal from './Modal.vue'
import InlineNameInput from './widgets/shared/InlineNameInput.vue'
import { useDelayedRowClick } from './widgets/shared/useDelayedClick.ts'

const emit = defineEmits<{
  close: []
}>()

const shell = useEditorShell()
const draggingId = ref<string | undefined>(undefined)
const previewLayouts = ref<readonly PresetOption[] | undefined>(undefined)
const layoutTable = useTemplateRef<HTMLTableElement>('layoutTable')
let dragMoved = false
let dragStartY = 0

/**
 * The layouts of the header, in their current order.
 */
const layouts = computed(() => {
  return previewLayouts.value ?? shell.value?.presets.value ?? []
})

const selectedLayout = computed(() => {
  return shell.value?.selectedPreset.value ?? ''
})

const canReset = computed(() => {
  return shell.value?.canResetLayouts.value === true
})

const renaming = ref<string | undefined>(undefined)
const draft = ref('')
const rowClick = useDelayedRowClick()

/**
 * Opens the inline name field of a row.
 *
 * @param id The layout to rename.
 */
function startRename(id: string): void {
  renaming.value = id
  draft.value =
    layouts.value.find((layout) => {
      return layout.id === id
    })?.label ?? ''
}

/**
 * Opens the name field from a gesture that must win over the click of the row.
 *
 * @param id The layout to rename.
 */
function startRenameFromRow(id: string): void {
  rowClick.cancel(id)
  startRename(id)
}

/**
 * Writes the name on the row.
 */
function commitRename(): void {
  const id = renaming.value

  if (id === undefined) {
    return
  }

  renaming.value = undefined
  shell.value?.renameLayout(id, draft.value)
}

/**
 * Closes the name field and keeps the old name.
 */
function cancelRename(): void {
  renaming.value = undefined
}

function addLayout(): void {
  shell.value?.addLayout()
}

function deleteLayout(id: string): void {
  shell.value?.removeLayout(id)
}

function resetLayouts(): void {
  shell.value?.resetLayouts()
}

function undoLayout(id: string): void {
  shell.value?.undoPreset(id)
}

function redoLayout(id: string): void {
  shell.value?.redoPreset(id)
}

/**
 * Moves the rows around the pointer while the drag is on, so the drop position is visible before the release.
 *
 * @param event The pointer move event.
 */
function previewAt(event: PointerEvent): void {
  const dragged = draggingId.value
  const current = previewLayouts.value
  const table = layoutTable.value

  if (dragged === undefined || current === undefined || table === null) {
    return
  }

  if (Math.abs(event.clientY - dragStartY) > 4) {
    dragMoved = true
  }

  const withoutDragged = current.filter((layout) => {
    return layout.id !== dragged
  })
  let target = withoutDragged.length

  for (const row of table.querySelectorAll<HTMLTableRowElement>('.layout-row')) {
    const id = row.dataset.layoutId

    if (id === undefined || id === dragged) {
      continue
    }

    const box = row.getBoundingClientRect()
    const halfHeight = box.height / 2

    if (event.clientY <= box.top + halfHeight) {
      const index = withoutDragged.findIndex((layout) => {
        return layout.id === id
      })

      if (index !== -1) {
        target = index
      }

      break
    }
  }

  const draggedLayout = current.find((layout) => {
    return layout.id === dragged
  })

  if (draggedLayout === undefined) {
    return
  }

  const next = [...withoutDragged]
  next.splice(target, 0, draggedLayout)

  if (
    next.some((layout, index) => {
      return layout.id !== current[index]?.id
    })
  ) {
    previewLayouts.value = next
  }
}

function finishDrag(event: PointerEvent): void {
  const dragged = draggingId.value
  const current = previewLayouts.value

  globalThis.removeEventListener('pointermove', previewAt)
  globalThis.removeEventListener('pointerup', finishDrag)
  globalThis.removeEventListener('pointercancel', finishDrag)

  if (dragged !== undefined && current !== undefined && event.type === 'pointerup') {
    if (dragMoved) {
      const finalIndex = current.findIndex((layout) => {
        return layout.id === dragged
      })

      if (finalIndex !== -1) {
        shell.value?.moveLayout(dragged, finalIndex)
      }
    } else {
      rowClick.schedule(dragged, () => {
        shell.value?.applyPreset(dragged)
      })
    }
  }

  draggingId.value = undefined
  previewLayouts.value = undefined
}

function startDrag(event: PointerEvent, id: string): void {
  if (
    event.button !== 0 ||
    (event.target instanceof Element && event.target.closest('button, input, textarea, select, a') !== null)
  ) {
    return
  }

  event.preventDefault()
  rowClick.cancel(id)
  dragMoved = false
  dragStartY = event.clientY
  draggingId.value = id
  previewLayouts.value = [...(shell.value?.presets.value ?? [])]
  globalThis.addEventListener('pointermove', previewAt)
  globalThis.addEventListener('pointerup', finishDrag)
  globalThis.addEventListener('pointercancel', finishDrag)
}

onBeforeUnmount(() => {
  globalThis.removeEventListener('pointermove', previewAt)
  globalThis.removeEventListener('pointerup', finishDrag)
  globalThis.removeEventListener('pointercancel', finishDrag)
  draggingId.value = undefined
  previewLayouts.value = undefined
})
</script>

<template>
  <Modal :title="t('layoutManager.title')" @close="emit('close')">
    <template #title-actions>
      <IconButton
        :label="t('layoutManager.reset')"
        :tooltip="t('layoutManager.resetTooltip')"
        :disabled="!canReset"
        @click="resetLayouts"
      >
        <UndoDot :size="14" />
      </IconButton>
      <IconButton :label="t('layoutManager.add')" :tooltip="t('layoutManager.addTooltip')" @click="addLayout">
        <Plus :size="14" />
      </IconButton>
    </template>

    <table ref="layoutTable" class="layout-table" :aria-label="t('layoutManager.table')">
      <tbody>
        <tr
          v-for="layout in layouts"
          :key="layout.id"
          :data-layout-id="layout.id"
          class="layout-row"
          :class="{ 'is-dragging': draggingId === layout.id }"
          :aria-current="layout.id === selectedLayout ? 'true' : undefined"
          @pointerdown="startDrag($event, layout.id)"
        >
          <td class="handle">
            <GripVertical :size="14" aria-hidden="true" />
          </td>
          <td class="mark" aria-hidden="true">
            <Check v-if="layout.id === selectedLayout" :size="12" />
          </td>
          <td class="name">
            <div class="name-wrap">
              <InlineNameInput
                v-if="renaming === layout.id"
                v-model="draft"
                :placeholder="layout.label"
                :label="t('layoutManager.nameOf', { name: layout.label })"
                @commit="commitRename"
                @cancel="cancelRename"
              />
              <span v-else class="layout-name" @dblclick.stop="startRenameFromRow(layout.id)">
                {{ layout.label }}
              </span>
            </div>
          </td>
          <td class="actions">
            <div class="row-actions">
              <IconButton
                :label="t('layoutManager.undoOf', { name: layout.label })"
                :disabled="!layout.canUndo"
                @click="undoLayout(layout.id)"
              >
                <Undo2 :size="14" />
              </IconButton>
              <IconButton
                :label="t('layoutManager.redoOf', { name: layout.label })"
                :disabled="!layout.canRedo"
                @click="redoLayout(layout.id)"
              >
                <Redo2 :size="14" />
              </IconButton>
              <IconButton
                :label="t('layoutManager.renameOf', { name: layout.label })"
                @click.stop="startRenameFromRow(layout.id)"
              >
                <Pencil :size="14" />
              </IconButton>
              <IconButton :label="t('layoutManager.deleteOf', { name: layout.label })" @click="deleteLayout(layout.id)">
                <Trash2 :size="14" />
              </IconButton>
            </div>
          </td>
        </tr>
      </tbody>
    </table>
  </Modal>
</template>

<style scoped lang="scss">
@use '../palette' as *;

.layout-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
  color: $text;
}

.layout-row {
  cursor: grab;
  touch-action: none;
  user-select: none;

  &:nth-child(even) {
    background: rgba($text-strong, 0.03);
  }

  &:hover {
    background: $surface-panel;
  }

  &.is-dragging {
    opacity: 0.4;
    cursor: grabbing;
  }
}

td {
  padding: 3px 6px;
}

.handle {
  width: 20px;
  color: $text-subtle;
}

.mark {
  width: 16px;
  color: $text;
}

.name {
  overflow-wrap: anywhere;
}

.name-wrap {
  position: relative;
  display: flex;
  align-items: center;
  min-width: 0;
}

.layout-name {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}

.actions {
  width: 114px;
}

.row-actions {
  display: flex;
  justify-content: flex-end;
  gap: 2px;
}
</style>
