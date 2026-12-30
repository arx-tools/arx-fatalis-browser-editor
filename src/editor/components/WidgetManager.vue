<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Check, ChevronDown, LockKeyhole, LockKeyholeOpen, Redo2, Settings, Undo2 } from 'lucide-vue-next'
import { t } from '../modules/i18n/i18n.ts'
import type { PresetId } from '../modules/layout/layoutPresets.ts'
import { useEditorShell } from '../modules/shell/editorShellContext.ts'
import LayoutGridPlus from './LayoutGridPlus.vue'
import LayoutManager from './LayoutManager.vue'
import ToggleButton from './ToggleButton.vue'
import WidgetPicker from './WidgetPicker.vue'

const shell = useEditorShell()
const root = ref<HTMLElement>()
const anchor = ref<HTMLElement>()

/**
 * The left of the popup, in the coordinates of the manager: the right edge of the list hangs under the right edge of
 * the gear.
 *
 * @remarks
 * The value is measured, not guessed: the group grows with the label and the buttons, and the popup is
 * clamped to the window, so a narrow one still shows the whole list.
 */
const pickerLeft = ref<number | undefined>(undefined)

/**
 * The right of the preset menu in the coordinates of its wrapper, so the menu ends at the edge of the window.
 */
const presetMenuRight = ref<number | undefined>(undefined)

/**
 * The presets of the layout dropdown: the factory ones, and the custom slot once there is one.
 */
const presets = computed(() => {
  return shell.value?.presets.value ?? []
})

const selectedPreset = computed(() => {
  return shell.value?.selectedPreset.value ?? 'viewer'
})

const isPresetOpen = ref(false)
const isLayoutManagerOpen = ref(false)

const selectedLabel = computed(() => {
  return (
    presets.value.find((preset) => {
      return preset.id === selectedPreset.value
    })?.label ?? ''
  )
})

function choosePreset(id: string): void {
  shell.value?.applyPreset(id)
  isPresetOpen.value = false
}

function undoPreset(id: PresetId): void {
  shell.value?.undoPreset(id)
}

function redoPreset(id: PresetId): void {
  shell.value?.redoPreset(id)
}

function placePresetMenu(): void {
  const manager = root.value
  const presetBlock = manager?.querySelector('.presets')

  if (manager === undefined || !(presetBlock instanceof HTMLElement)) {
    return
  }

  presetMenuRight.value = presetBlock.getBoundingClientRect().right - window.innerWidth
}

function togglePresets(): void {
  if (!isPresetOpen.value) {
    placePresetMenu()
  }

  isPresetOpen.value = !isPresetOpen.value
}

function setLayoutManagerOpen(open: boolean): void {
  isPresetOpen.value = false
  isLayoutManagerOpen.value = open
}

const isPickerOpen = computed(() => {
  return shell.value?.pickerOpen.value === true
})

const isEditing = computed(() => {
  return shell.value?.isEditing.value === true
})

/**
 * The label of the lock switch of the layout.
 */
const lockLabel = computed(() => {
  if (isEditing.value) {
    return t('widgetManager.lock')
  }

  return t('widgetManager.unlock')
})

function toggleEditing(): void {
  const current = shell.value

  if (current !== undefined) {
    current.setEditing(!current.isEditing.value)
  }
}

/**
 * Places the popup so its right edge is under the right edge of the gear.
 *
 * @remarks
 * The popup is only in the document while it is open, so this runs after the render, and reads the width of
 * the popup itself. The preset menu has a higher layer, so it opens over the right side of the picker.
 */
function placePicker(): void {
  const manager = root.value
  const button = manager?.querySelector('.plus')

  if (manager === undefined || !(button instanceof HTMLElement)) {
    return
  }

  const gear = button.getBoundingClientRect()
  const frame = manager.getBoundingClientRect()
  const width = anchor.value?.firstElementChild?.getBoundingClientRect().width ?? 0
  const half = width / 2
  const margin = 6
  const center = gear.right - half
  const lowest = half + margin
  const highest = window.innerWidth - half - margin
  const left = Math.min(Math.max(center, lowest), highest)

  pickerLeft.value = left - frame.left
}

function togglePicker(): void {
  shell.value?.setPickerOpen(!isPickerOpen.value)
}

/**
 * Follows the open state: the popup is placed right after it appears.
 */
watch(isPickerOpen, async (open) => {
  if (!open) {
    pickerLeft.value = undefined

    return
  }

  await nextTick()
  placePicker()
})

function closePicker(): void {
  shell.value?.setPickerOpen(false)
}

/**
 * Moves the open picker after its button, when the header or the manager changes its width.
 */
function repositionPicker(): void {
  if (isPickerOpen.value) {
    placePicker()
  }
}

/**
 * Closes the picker when the pointer goes down outside of it.
 *
 * @param event The pointer event of the document.
 */
function handlePointerDown(event: PointerEvent): void {
  if (!isPickerOpen.value && !isPresetOpen.value) {
    return
  }

  if (event.target instanceof Node && root.value?.contains(event.target) === true) {
    return
  }

  closePicker()
  isPresetOpen.value = false
}

let pickerObserver: ResizeObserver | undefined

onMounted(() => {
  document.addEventListener('pointerdown', handlePointerDown, { capture: true })
  window.addEventListener('resize', repositionPicker)

  if (root.value !== undefined) {
    pickerObserver = new ResizeObserver(repositionPicker)
    pickerObserver.observe(root.value)
  }
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', handlePointerDown, { capture: true })
  window.removeEventListener('resize', repositionPicker)
  pickerObserver?.disconnect()
})
</script>

<template>
  <div ref="root" class="WidgetManager">
    <span class="label">{{ t('widgetManager.layout') }}</span>
    <ToggleButton class="lock" tone="ok" :pressed="isEditing" :label="lockLabel" @update:pressed="toggleEditing">
      <template #on><LockKeyholeOpen :size="14" /></template>
      <template #off><LockKeyhole :size="14" /></template>
    </ToggleButton>
    <ToggleButton
      class="plus"
      tone="quiet"
      :pressed="isPickerOpen"
      :label="t('widgetManager.addWidget')"
      aria-haspopup="menu"
      :aria-expanded="isPickerOpen"
      @update:pressed="togglePicker"
    >
      <LayoutGridPlus :size="14" />
    </ToggleButton>
    <!-- the divider between the tools of the widgets and the presets: the quiet dot of the header, so the two groups of
         the right side read as two (2026-11-14, the owner) -->
    <span class="dot" aria-hidden="true"></span>
    <span class="presets">
      <span class="label">{{ t('widgetManager.presets') }}</span>
      <button
        class="preset"
        type="button"
        aria-haspopup="menu"
        :aria-expanded="isPresetOpen"
        :aria-label="t('widgetManager.presets')"
        v-tooltip="t('widgetManager.choosePreset')"
        @click="togglePresets"
      >
        <span class="name">{{ selectedLabel }}</span>
        <ChevronDown :size="12" />
      </button>
      <div
        v-if="isPresetOpen"
        class="preset-menu"
        role="menu"
        :style="presetMenuRight === undefined ? undefined : { right: `${presetMenuRight}px` }"
      >
        <!-- every layout carries its own history: the row is the chip of the preset and its two steps, and a row shows
             how far its own history got. The layout has no hotkey of its own: the menu chooses it -->
        <template v-for="preset in presets" :key="preset.id">
          <div class="preset-row" :class="{ 'is-selected': preset.id === selectedPreset }" role="menuitem">
            <button class="choose" type="button" @click="choosePreset(preset.id)">
              <Check v-if="preset.id === selectedPreset" :size="12" />
              <span v-else class="spacer"></span>
              <span class="name">{{ preset.label }}</span>
            </button>
            <button
              class="step"
              type="button"
              :disabled="!preset.canUndo"
              :aria-label="t('widgetManager.undoPreset', { name: preset.label })"
              v-tooltip="t('widgetManager.undoPreset', { name: preset.label })"
              @click="undoPreset(preset.id)"
            >
              <Undo2 :size="14" />
            </button>
            <button
              class="step"
              type="button"
              :disabled="!preset.canRedo"
              :aria-label="t('widgetManager.redoPreset', { name: preset.label })"
              v-tooltip="t('widgetManager.redoPreset', { name: preset.label })"
              @click="redoPreset(preset.id)"
            >
              <Redo2 :size="14" />
            </button>
          </div>
        </template>
      </div>
    </span>
    <ToggleButton
      class="manage-layouts"
      tone="quiet"
      :pressed="isLayoutManagerOpen"
      :label="t('widgetManager.manageLayouts')"
      :tooltip="t('widgetManager.manageLayoutsTooltip')"
      @update:pressed="setLayoutManagerOpen"
    >
      <Settings :size="14" />
    </ToggleButton>
    <div v-if="isPickerOpen" ref="anchor" class="picker-anchor" :style="{ left: `${pickerLeft ?? 0}px` }">
      <WidgetPicker @close="closePicker" />
    </div>
    <LayoutManager v-if="isLayoutManagerOpen" @close="isLayoutManagerOpen = false" />
  </div>
</template>

<style scoped lang="scss">
@use '../palette' as *;

// The widget manager: the label of the group and the buttons that act on the widgets of the dock.
// The lock carries the mode: green when the layout is locked, orange (and a lighter plate) when the
// layout editor is open. The popup of the `+` is positioned against this element.
.WidgetManager {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;

  .label {
    margin-right: 2px;
    opacity: 0.65;
  }

  // the divider between the groups of the right side: the color of the header's quiet dots, drawn as a circle instead of
  // the glyph, so it stands in the middle of the row of a button and a label and not on their baseline
  .dot {
    flex: none;
    width: 3px;
    height: 3px;
    border-radius: 50%;
    background: $text-subtle;
  }

  // the preset menu hangs from here, so the wrapper is the positioning context
  .presets {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 6px;

    > .preset {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      height: 22px;
      padding: 0 4px 0 6px;
      color: $text;
      font: inherit;
      font-size: 12px;
      background: $surface-panel;
      border: 1px solid $border;
      border-radius: 4px;
      cursor: pointer;

      &:hover {
        background: $surface-raised;
      }
    }
  }

  // the list of the presets: the factory ones, and the custom slot under a line when it exists
  .preset-menu {
    position: absolute;
    // above the widget picker: the two lists can stand together, and the presets are the layer on top
    z-index: 60;
    top: calc(100% + 4px);
    right: 0;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    // the fixed width keeps the menu the same when a layout name is long: the name ellipses instead of pushing the
    // row out
    width: 242px;
    padding: 4px;
    background: $surface-float;
    border: 1px solid $border;
    border-radius: 6px;
    box-shadow: 0 10px 28px rgba($ink, 0.55);
  }

  .preset-row {
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 2px;
    border-radius: 4px;

    &:hover {
      background: $surface-panel;
    }

    // the preset on the dock takes the accent of the picked rows; the hover is the panel, so the two never look the same
    &.is-selected {
      background: rgba($accent, 0.15);
    }

    // the chip of the preset: the check, the name, and the whole left side of the row
    .choose {
      display: flex;
      flex: 1;
      align-items: center;
      gap: 6px;
      min-width: 0;
      padding: 4px 6px;
      color: $text;
      font: inherit;
      font-size: 12px;
      text-align: left;
      background: transparent;
      border: 0;
      border-radius: 4px;
      cursor: pointer;

      .name {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
    }

    &.is-selected .choose {
      color: $text-strong;
    }

    // the check keeps its place on the rows that are not selected
    .spacer {
      width: 12px;
    }

    // the two steps of the history: they are only live on the active row (and when the layout has the step)
    .step {
      display: inline-flex;
      flex: none;
      align-items: center;
      justify-content: center;
      width: 22px;
      height: 22px;
      color: $text;
      background: transparent;
      border: 0;
      border-radius: 4px;
      cursor: pointer;

      &:hover:not(:disabled) {
        color: $text-strong;
        background: $surface-float;
      }

      &:disabled {
        opacity: 0.3;
        cursor: default;
      }
    }
  }

  // the popup hangs from here: a zero sized box at the middle of the gear (the left comes from the script)
  .picker-anchor {
    position: absolute;
    top: 100%;
    width: 0;
    height: 0;
  }
}
</style>
