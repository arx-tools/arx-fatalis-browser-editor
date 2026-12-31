<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { GripVertical, Trash2 } from 'lucide-vue-next'
import { t } from '../modules/i18n/i18n.ts'
import { dragWidget } from '../modules/layout/dragDrop.ts'
import { pickerRows } from '../modules/layout/pickerRows.ts'
import { useEditorShell } from '../modules/shell/editorShellContext.ts'

const emit = defineEmits<{
  close: []
}>()

const shell = useEditorShell()
const isDragging = ref(false)

/**
 * The categories of the popup: the count of a kind on the dock, and the rows to drag another widget in.
 */
const groups = computed(() => {
  const current = shell.value

  if (current === undefined) {
    return []
  }

  return pickerRows(current.definitions, current.placedKinds.value)
})

/**
 * Asks the editor to locate the widget of a placed row, or clears the spotlight.
 *
 * @param kind The kind of the hovered row, or `null` when the pointer left it.
 */
function spotlight(kind: string | null): void {
  shell.value?.editor.spotlight(kind)
}

function remove(kind: string): void {
  shell.value?.removeWidgetByKind(kind)
  spotlight(null)
}

/**
 * The label of the trash of a row: it removes every widget of the kind.
 *
 * @param label The name of the kind.
 * @param count How many widgets of the kind are on the dock.
 *
 * @returns The label of the trash button.
 */
function removalLabelOf(label: string, count: number): string {
  if (count > 1) {
    return t('widgetPicker.removeAll', { name: label })
  }

  return t('widgetPicker.removeOne', { name: label })
}

// if the popup closes while a row is hovered, no pointerleave arrives, so the marks are cleared here
onBeforeUnmount(() => {
  spotlight(null)
})

/**
 * Drags a kind out of the popup and puts a new widget where it is dropped.
 *
 * @param event The press that arms the drag.
 * @param kind The kind of the widget to create.
 */
async function startDrag(event: PointerEvent, kind: string): Promise<void> {
  const current = shell.value
  const row = groups.value
    .flatMap((group) => {
      return group.rows
    })
    .find((candidate) => {
      return candidate.kind === kind
    })

  if (current === undefined || row === undefined || event.button !== 0) {
    return
  }

  event.preventDefault()

  const target = await dragWidget({
    label: row.label,
    clientX: event.clientX,
    clientY: event.clientY,
    pointerId: event.pointerId,
    dock: current.dock,
    container: current.host,
    onDragStateChange: (dragging) => {
      isDragging.value = dragging
    },
  })

  if (target === null) {
    return
  }

  current.addWidget(kind, { mode: target.mode, ref: target.ref })
  emit('close')
}
</script>

<template>
  <div
    class="WidgetPicker"
    :class="{ 'is-dragging': isDragging }"
    role="menu"
    :aria-label="t('widgetManager.addWidget')"
  >
    <div v-for="group in groups" :key="group.group" class="group">
      <span class="heading">{{ group.label }}</span>
      <div class="rows">
        <div
          v-for="row in group.rows"
          :key="row.kind"
          class="row"
          :class="{ 'is-placed': row.count > 0 }"
          role="menuitem"
          :data-picker-kind="row.kind"
          @pointerdown="startDrag($event, row.kind)"
          @pointerenter="spotlight(row.count > 0 ? row.kind : null)"
          @pointerleave="spotlight(null)"
        >
          <GripVertical class="grip" :size="14" aria-hidden="true" />
          <span class="title">
            <span class="name">{{ row.label }}</span>
            <span v-if="row.count > 0" class="count">({{ row.count }})</span>
          </span>
          <button
            v-if="row.count > 0"
            class="trash"
            type="button"
            v-tooltip="removalLabelOf(row.label, row.count)"
            :aria-label="removalLabelOf(row.label, row.count)"
            @pointerdown.stop
            @click="remove(row.kind)"
          >
            <Trash2 :size="14" />
          </button>
          <!-- the place of the trash stays in a free row too, so the names of a column line up -->
          <span v-else class="trash-slot" aria-hidden="true" />
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use '../palette' as *;

// The popup of the `+` button: one row per widget kind. The left slot is the grip of every row (a kind
// can be dragged in more than once), the right one is the trash of a kind that is on the dock, with its
// count next to the name; while a widget is dragged out of the popup it fades to 75% transparency.
.WidgetPicker {
  position: absolute;
  z-index: 50;
  top: 4px;
  left: 0;
  transform: translateX(-50%);
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0 4px;
  width: max-content;
  max-width: calc(100vw - 16px);
  padding: 4px;
  background: $surface-float;
  border: 1px solid $border;
  border-radius: 6px;
  box-shadow: 0 10px 28px rgba($ink, 0.55);
  transition: opacity 120ms ease-out;

  &.is-dragging {
    opacity: 0.25;
  }

  // the heading of a category: never a drag source, its only job is to separate the rows
  .heading {
    display: block;
    padding: 6px 8px 2px;
    font-size: 10px;
    font-weight: bold;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: $text-subtle;
  }

  // the categories are the three columns of the popup: rendering, controls and info, each one a list of its own
  .group + .group {
    border-left: 1px solid $border;
    padding-left: 4px;
  }

  // the rows of a category are one column: the categories sit side by side, so the list of the widgets is as tall as
  // the longest category and not as tall as all of them
  .rows {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    padding: 6px;
    border-radius: 4px;
    cursor: grab;
    touch-action: none;
    user-select: none;

    &:hover {
      color: $text-strong;
      background: $surface-panel;
    }

    .grip {
      flex: none;
      color: $text-subtle;
    }

    .title {
      display: flex;
      flex: 1;
      gap: 4px;
      align-items: baseline;
      min-width: 0;
      line-height: 1.15;
      white-space: nowrap;
    }

    .name {
      min-width: 0;
      overflow-wrap: normal;
    }

    .count {
      flex: none;
      color: $text-subtle;
      font-variant-numeric: tabular-nums;
    }

    .trash-slot {
      display: inline-flex;
      flex: none;
      width: 20px;
      height: 20px;
    }

    .trash {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 20px;
      height: 20px;
      padding: 0;
      color: $danger-muted;
      background: transparent;
      border: none;
      border-radius: 3px;
      cursor: pointer;

      &:hover {
        color: $text-strong;
        background: rgba($danger, 0.85);
      }
    }
  }
}
</style>
