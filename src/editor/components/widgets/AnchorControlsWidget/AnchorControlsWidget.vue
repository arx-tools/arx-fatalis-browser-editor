<script setup lang="ts">
import { computed } from 'vue'
import { Eye, EyeOff, LoaderCircle } from 'lucide-vue-next'
import { t } from '../../../modules/i18n/i18n.ts'
import FieldLabel from '../../FieldLabel.vue'
import TreeBranch from '../../TreeBranch.vue'
import ToggleButton from '../../ToggleButton.vue'
import {
  ANCHOR_MODES,
  anchorMode,
  isAnchorTicksVisible,
  isAnchorsVisible,
  type AnchorMode,
} from '../../../modules/anchors/anchorMode.ts'
import { anchorGraphError, isAnchorGraphComputing } from '../../../modules/anchors/anchorGraphStore.ts'

// Temporary hotkey (2026-12-21, the owner): the label names it until the overlay has its final shortcut.
const anchorsLabel = computed(() => {
  return t('tools.anchors')
})
const anchorsFieldLabel = computed(() => {
  return t('tools.anchorsHotkey')
})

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
 * What the eye button does next, for the tooltip.
 */
const visibilityTooltip = computed<string>(() => {
  if (isAnchorsVisible.value) {
    return t('tools.hideAnchors')
  }

  return t('tools.showAnchors')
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
    return t('tools.hideTicks')
  }

  return t('tools.showTicks')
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
    <div class="anchors-group">
      <FieldLabel class="field anchors-field" inline :label="anchorsFieldLabel" for="anchor-visibility">
        <ToggleButton
          id="anchor-visibility"
          :pressed="isAnchorsVisible"
          :label="anchorsLabel"
          :tooltip="visibilityTooltip"
          @update:pressed="setVisible"
        >
          <component :is="isAnchorsVisible ? Eye : EyeOff" :size="14" aria-hidden="true" />
        </ToggleButton>
      </FieldLabel>

      <FieldLabel
        class="field ticks-field"
        inline
        :label="t('tools.ticks')"
        for="anchor-ticks"
        :class="{ 'is-disabled': !isAnchorsVisible }"
      >
        <template #leading>
          <TreeBranch last arm-side="right" />
        </template>
        <ToggleButton
          id="anchor-ticks"
          :pressed="isAnchorTicksVisible"
          :label="t('tools.ticks')"
          :tooltip="ticksTooltip"
          :disabled="!isAnchorsVisible"
          @update:pressed="setTicksVisible"
        >
          <component :is="isAnchorTicksVisible ? Eye : EyeOff" :size="14" aria-hidden="true" />
        </ToggleButton>
      </FieldLabel>
    </div>

    <div class="mode-group">
      <FieldLabel class="field mode-field" inline :label="t('tools.mode')" for="anchor-mode">
        <div class="row">
          <select id="anchor-mode" v-model="mode" :aria-label="t('tools.anchorMode')">
            <option v-for="option in ANCHOR_MODES" :key="option.id" :value="option.id">{{ option.label }}</option>
          </select>
          <LoaderCircle
            v-if="isAnchorGraphComputing"
            class="spin"
            :size="14"
            aria-hidden="true"
            v-tooltip="t('tools.generatingAnchors')"
          />
        </div>
      </FieldLabel>

      <p v-if="anchorGraphError !== undefined" class="hint is-error">{{ anchorGraphError }}</p>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use '../../../palette' as *;
@use '../shared/settingsWidget' as *;

// The temporary anchor panel: the eye that shows the graph, the eye that shows the vertical ticks, the mode of the
// graph, and the line that explains the chosen mode. The owner sized the box to 200 px under the group inspector, so
// the content stays centered with air above and below it. The rows fill the width and take the 1:1 label and control
// split of the other settings widgets (2026-12-26, the owner).
.AnchorControlsWidget {
  @include settings-widget;
  gap: 10px;

  .field {
    width: 100%;
  }

  // The anchors and their ticks are one group: the ticks sit under the anchor row behind the shared tree branch, the
  // way the snap types nest under the snapping switch.
  .anchors-group {
    display: flex;
    flex-direction: column;
    gap: 2px;
    width: 100%;
  }

  .anchors-field :deep(.caption) {
    color: $text;
    font-size: 13px;
  }

  // The child keeps the parent's half caption column, so its eye stays on the same x as the anchor eye.
  .ticks-field :deep(.caption) {
    color: $text;
    font-size: 13px;
  }

  .ticks-field.is-disabled :deep(.caption),
  .ticks-field.is-disabled :deep(.TreeBranch) {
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
    position: relative;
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

  // The throbber stands in the label column, left of the select, so the dropdown keeps the full control column while
  // the anchor graph is generated.
  .spin {
    position: absolute;
    top: calc(50% - 7px);
    left: -24px;
    color: $interactive;
    animation: spin 900ms linear infinite;
  }

  .hint {
    // The hint lines up with the dropdown, under the half caption column and its 8 px gap.
    margin: 0 0 0 calc((100% - 8px) / 2 + 8px);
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
