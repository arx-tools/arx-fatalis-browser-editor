<script setup lang="ts">
import { computed } from 'vue'
import { Eye, LoaderCircle } from 'lucide-vue-next'
import FieldLabel from '../../FieldLabel.vue'
import ToggleButton from '../../ToggleButton.vue'
import {
  ANCHOR_MODES,
  anchorMode,
  anchorModeOptionOf,
  isAnchorTicksVisible,
  isAnchorsVisible,
  type AnchorMode,
} from '../../../modules/anchors/anchorMode.ts'
import { anchorGraphError, isAnchorGraphComputing } from '../../../modules/anchors/anchorGraphStore.ts'

// Temporary hotkey (2026-12-21, the owner): the label names it until the overlay has its final shortcut.
const anchorsLabel = 'Anchors'
const anchorsHotkey = 'Hotkey: O'

/**
 * The selected mode as a writable computed, so the select and the stored preference stay one value.
 */
const mode = computed<AnchorMode>({
  get: () => {
    return anchorMode.value
  },
  set: (value) => {
    anchorMode.value = value
  },
})

/**
 * The option of the selected mode: the hint under the dropdown is its description.
 */
const modeOption = computed(() => {
  return anchorModeOptionOf(mode.value)
})

/**
 * What the eye button does next, for the tooltip.
 */
const visibilityTooltip = computed<string>(() => {
  if (isAnchorsVisible.value) {
    return 'Hide the anchors'
  }

  return 'Show the anchors'
})

/**
 * Writes the anchor overlay switch.
 *
 * @param value Whether the anchors should be drawn.
 */
function setVisible(value: boolean): void {
  isAnchorsVisible.value = value
}

/**
 * What the ticks eye does next, for the tooltip.
 */
const ticksTooltip = computed<string>(() => {
  if (isAnchorTicksVisible.value) {
    return 'Hide the vertical anchor ticks'
  }

  return 'Show the vertical anchor ticks'
})

/**
 * Writes the vertical anchor ticks switch.
 *
 * @param value Whether the ticks should be drawn.
 */
function setTicksVisible(value: boolean): void {
  isAnchorTicksVisible.value = value
}
</script>

<template>
  <div class="AnchorControlsWidget">
    <div class="anchors-group" :class="{ 'is-ticks-disabled': !isAnchorsVisible }">
      <FieldLabel class="field anchors-field" inline :label="anchorsLabel" for="anchor-visibility">
        <ToggleButton
          id="anchor-visibility"
          :pressed="isAnchorsVisible"
          :label="anchorsLabel"
          :tooltip="visibilityTooltip"
          @update:pressed="setVisible"
        >
          <Eye :size="14" aria-hidden="true" />
        </ToggleButton>
        <span class="anchors-hotkey">{{ anchorsHotkey }}</span>
      </FieldLabel>

      <div class="ticks-field" :class="{ 'is-disabled': !isAnchorsVisible }">
        <label class="ticks-caption" for="anchor-ticks">Ticks</label>
        <ToggleButton
          id="anchor-ticks"
          :pressed="isAnchorTicksVisible"
          label="Ticks"
          :tooltip="ticksTooltip"
          :disabled="!isAnchorsVisible"
          @update:pressed="setTicksVisible"
        >
          <Eye :size="14" aria-hidden="true" />
        </ToggleButton>
      </div>
    </div>

    <div class="mode-group">
      <FieldLabel class="field mode-field" inline label="Mode" for="anchor-mode">
        <div class="row">
          <select id="anchor-mode" v-model="mode" aria-label="Anchor mode">
            <option v-for="option in ANCHOR_MODES" :key="option.id" :value="option.id">{{ option.label }}</option>
          </select>
          <LoaderCircle
            v-if="isAnchorGraphComputing"
            class="spin"
            :size="14"
            aria-hidden="true"
            v-tooltip="'Generating anchors'"
          />
        </div>
      </FieldLabel>

      <p class="hint" :class="{ 'is-error': anchorGraphError !== undefined }">
        {{ anchorGraphError ?? modeOption.description }}
      </p>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use '../../../palette' as *;

// The temporary anchor panel: the eye that shows the graph, the eye that shows the vertical ticks, the mode of the
// graph, and the line that explains the chosen mode. The owner sized the box to 200 px under the group inspector, so
// the content stays centered with air above and below it.
.AnchorControlsWidget {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 10px;
  height: 100%;
  padding: 8px 10px;
  overflow: auto;
  font-size: 13px;

  .field {
    width: 100%;
  }

  // The anchors and their ticks are one group: the ticks sit in the anchor caption column under a tree branch, the
  // way the snap types nest under the snapping switch.
  .anchors-group {
    --anchors-row-height: 22px;
    --anchors-group-gap: 2px;
    display: flex;
    flex-direction: column;
    gap: var(--anchors-group-gap);
    width: 100%;
  }

  .anchors-field :deep(.caption) {
    color: $text;
    font-size: 13px;
  }

  .anchors-field {
    position: relative;
  }

  // The tree stem runs from the bottom of the anchor row to the ticks row, where the branch turns into its label.
  .anchors-field::after {
    content: '';
    position: absolute;
    top: 100%;
    left: 8px;
    height: calc(var(--anchors-row-height) / 2 + var(--anchors-group-gap));
    border-left: 1px solid $border-strong;
  }

  .anchors-hotkey {
    margin-left: auto;
    color: $text-muted;
    font-size: 10px;
    line-height: 1;
    white-space: nowrap;
  }

  // The child keeps the parent's 72 px caption column, so its eye stays on the same x as the anchor eye.
  .ticks-field {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
  }

  .ticks-caption {
    position: relative;
    display: flex;
    flex: none;
    align-items: center;
    box-sizing: border-box;
    width: 72px;
    height: var(--anchors-row-height);
    padding-left: 24px;
    color: $text;
    font-size: 13px;
    line-height: 1;
    white-space: nowrap;
  }

  .ticks-caption::before {
    content: '';
    position: absolute;
    top: 50%;
    left: 8px;
    width: 12px;
    border-bottom: 1px solid $border-strong;
  }

  .ticks-field.is-disabled .ticks-caption {
    opacity: 0.45;
  }

  .anchors-group.is-ticks-disabled .anchors-field::after {
    opacity: 0.45;
  }

  .mode-field :deep(.caption) {
    color: $text;
    font-size: 13px;
  }

  .mode-group {
    display: flex;
    flex-direction: column;
    gap: 4px;
    width: 100%;
  }

  .row {
    display: flex;
    flex: 1;
    min-width: 0;
    align-items: center;
    gap: 6px;
  }

  select {
    flex: 1;
    min-width: 0;
    padding: 3px 5px;
    border: 1px solid $border-dark;
    border-radius: 4px;
    background: $surface-panel;
    color: $text;
    font: inherit;
    line-height: 16px;
    cursor: pointer;

    &:hover {
      border-color: $border;
    }

    &:focus {
      border-color: $interactive;
      outline: 1px solid $interactive;
    }
  }

  .spin {
    flex: none;
    color: $interactive;
    animation: spin 900ms linear infinite;
  }

  .hint {
    // The hint lines up with the dropdown, under the 72 px caption column and its 8 px gap.
    margin: 0 0 0 80px;
    color: $text-muted;
    font-size: 11px;
    line-height: 1.35;
  }

  .hint.is-error {
    color: $danger-bright;
  }

  @keyframes spin {
    from {
      transform: rotate(0deg);
    }

    to {
      transform: rotate(1turn);
    }
  }
}
</style>
