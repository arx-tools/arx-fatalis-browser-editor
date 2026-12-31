<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Magnet, Power } from 'lucide-vue-next'
import { t } from '../../../modules/i18n/i18n.ts'
import FieldLabel from '../../FieldLabel.vue'
import TreeBranch from '../../TreeBranch.vue'
import NumberField from '../../NumberField.vue'
import ToggleButton from '../../ToggleButton.vue'
import {
  snapEdgeEnabled,
  snapEnabled,
  snapPlaneEnabled,
  snapThresholdPx,
  snapVertexEnabled,
} from '../shared/snapping.ts'

/**
 * The master switch of the snapping, bound to the power button.
 *
 * @remarks
 * It is the same state the magnet of the 3D view writes: the two are one switch, so the author can turn the snap on
 * here and grab a face in the view, and the magnet lights up.
 */
const enabled = computed<boolean>({
  get: (): boolean => {
    return snapEnabled.value
  },
  set: (value: boolean): void => {
    snapEnabled.value = value
  },
})

/**
 * Whether the snap may take a corner to a vertex of the level.
 */
const vertex = computed<boolean>({
  get: (): boolean => {
    return snapVertexEnabled.value
  },
  set: (value: boolean): void => {
    snapVertexEnabled.value = value
  },
})

/**
 * Whether the snap may rail the edge of the selection on an edge of the level.
 */
const edge = computed<boolean>({
  get: (): boolean => {
    return snapEdgeEnabled.value
  },
  set: (value: boolean): void => {
    snapEdgeEnabled.value = value
  },
})

/**
 * Whether the snap may land a corner on the plane of a face of the level.
 */
const plane = computed<boolean>({
  get: (): boolean => {
    return snapPlaneEnabled.value
  },
  set: (value: boolean): void => {
    snapPlaneEnabled.value = value
  },
})

/**
 * The text of the tooltip of the master switch: what the next click does.
 */
const snappingTooltip = computed<string>(() => {
  if (enabled.value) {
    return t('tools.snappingOff')
  }

  return t('tools.snappingOn')
})

/**
 * The farthest a snap may take the selection, as the text of the field.
 *
 * @remarks
 * The field is a text input and not a number one: the spinners of the number field of firefox are ugly (the owner,
 * 2026-11-21, the same reason the camera form is text), and the value is a whole number between 1 and 80, written out
 * by this ref. The ref below is the one the snaps read.
 */
const thresholdText = ref<string>(snapThresholdPx.value.toString())

/**
 * The farthest a snap may take the selection, in pixels, between the allowed ends.
 *
 * @param value The number to clamp.
 *
 * @returns The value inside the range.
 */
function clamped(value: number): number {
  return Math.min(80, Math.max(1, value))
}

watch(snapThresholdPx, (value) => {
  thresholdText.value = value.toString()
})

/**
 * Writes the number of the field, and shows the value the ref took.
 *
 * @remarks
 * A number out of the range is clamped as it is typed, and the field shows the clamped value: the stored setting is
 * always one the next build can read (the `deserialize` of the ref checks it too). An empty or half typed field keeps
 * its text and does not touch the setting; the blur puts the number back.
 *
 * @param raw The text of the field.
 */
function onThresholdInput(raw: string): void {
  const parsed = Number.parseInt(raw, 10)

  if (!Number.isFinite(parsed)) {
    thresholdText.value = raw

    return
  }

  snapThresholdPx.value = clamped(parsed)

  if (parsed === snapThresholdPx.value) {
    thresholdText.value = raw

    return
  }

  thresholdText.value = snapThresholdPx.value.toString()
}

/**
 * Steps the threshold with the arrows of the keyboard, the way the camera form does.
 *
 * @param direction The step: up is one more, down is one less.
 */
function stepThreshold(direction: 1 | -1): void {
  snapThresholdPx.value = clamped(snapThresholdPx.value + direction)
  thresholdText.value = snapThresholdPx.value.toString()
}

/**
 * Puts the number of the setting back into the field, when the focus leaves it.
 */
function onThresholdBlur(): void {
  thresholdText.value = snapThresholdPx.value.toString()
}
</script>

<template>
  <div class="EditSettingsWidget">
    <FieldLabel class="field" inline :label="t('tools.translateSnappingHotkey')">
      <ToggleButton
        :pressed="enabled"
        :label="t('tools.translateSnapping')"
        :tooltip="snappingTooltip"
        @update:pressed="enabled = $event"
      >
        <Magnet :size="14" aria-hidden="true" />
      </ToggleButton>
    </FieldLabel>

    <FieldLabel class="field" inline :label="t('tools.vertex')" :class="{ 'is-disabled': !enabled }">
      <template #leading>
        <TreeBranch arm-side="right" />
      </template>
      <ToggleButton
        :pressed="vertex"
        :label="t('tools.vertex')"
        :tooltip="t('tools.vertexTooltip')"
        :disabled="!enabled"
        @update:pressed="vertex = $event"
      >
        <Power :size="14" aria-hidden="true" />
      </ToggleButton>
    </FieldLabel>

    <FieldLabel class="field" inline :label="t('tools.edge')" :class="{ 'is-disabled': !enabled }">
      <template #leading>
        <TreeBranch arm-side="right" />
      </template>
      <ToggleButton
        :pressed="edge"
        :label="t('tools.edge')"
        :tooltip="t('tools.edgeTooltip')"
        :disabled="!enabled"
        @update:pressed="edge = $event"
      >
        <Power :size="14" aria-hidden="true" />
      </ToggleButton>
    </FieldLabel>

    <FieldLabel class="field" inline :label="t('tools.face')" :class="{ 'is-disabled': !enabled }">
      <template #leading>
        <TreeBranch last arm-side="right" />
      </template>
      <ToggleButton
        :pressed="plane"
        :label="t('tools.face')"
        :tooltip="t('tools.faceTooltip')"
        :disabled="!enabled"
        @update:pressed="plane = $event"
      >
        <Power :size="14" aria-hidden="true" />
      </ToggleButton>
    </FieldLabel>

    <FieldLabel class="field" inline :label="t('tools.threshold')" for="snap-threshold">
      <div class="row">
        <NumberField
          id="snap-threshold"
          :model-value="thresholdText"
          class="threshold"
          :label="t('tools.thresholdAria')"
          inputmode="numeric"
          step
          v-tooltip="t('tools.thresholdTooltip')"
          @update:model-value="onThresholdInput"
          @blur="onThresholdBlur"
          @step="stepThreshold"
        />
        <span class="unit">{{ t('tools.px') }}</span>
      </div>
    </FieldLabel>
  </div>
</template>

<style scoped lang="scss">
@use '../../../palette' as *;
@use '../shared/settingsWidget' as *;

// The settings of the edit: the master switch of the snapping, the snaps it runs and the threshold they use. The widget
// has no heading of its own: the dock says its name. The caption sits beside the control, the same way the lighting
// widget does, so a short widget keeps its rows on one line each. The snap types are the power buttons of the lighting
// widget (2026-11-21, the owner), in three rows under the caption. The rows fill the column and the 1:1 split
// starts their controls at the same x as the other settings widgets (2026-12-26, the owner).
.EditSettingsWidget {
  @include settings-widget;

  .row {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  // the children wait while the translate snapping is off: their label and their own branches dim with the buttons
  .field.is-disabled :deep(.caption-text),
  .field.is-disabled .TreeBranch {
    opacity: 0.45;
  }

  // two dim branches would overlap in the gap and read lighter there: the stem of a disabled row stops at its own
  // bottom, the next row's top brings the line through the gap
  .field.is-disabled .TreeBranch:not(.is-last-child)::before {
    bottom: 0;
  }

  .threshold {
    width: 56px;
    padding: 3px 5px;
    border: 1px solid $border-dark;
    border-radius: 4px;
    background: $surface-panel;
    color: $text;
    font: inherit;
    line-height: 16px;
    text-align: right;

    &:hover {
      border-color: $border;
    }

    &:focus {
      border-color: $interactive;
      outline: 1px solid $interactive;
    }
  }

  .unit {
    color: $text-muted;
    font-size: 11px;
  }
}
</style>
