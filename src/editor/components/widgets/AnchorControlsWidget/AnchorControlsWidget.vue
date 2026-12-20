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
    <FieldLabel class="field" inline label="Anchors">
      <ToggleButton
        :pressed="isAnchorsVisible"
        label="Anchors"
        :tooltip="visibilityTooltip"
        @update:pressed="setVisible"
      >
        <Eye :size="14" aria-hidden="true" />
      </ToggleButton>
    </FieldLabel>

    <FieldLabel class="field" inline label="Ticks">
      <ToggleButton
        :pressed="isAnchorTicksVisible"
        label="Ticks"
        :tooltip="ticksTooltip"
        @update:pressed="setTicksVisible"
      >
        <Eye :size="14" aria-hidden="true" />
      </ToggleButton>
    </FieldLabel>

    <FieldLabel class="field" inline label="Mode" for="anchor-mode">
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
    margin: 0;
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
