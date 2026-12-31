<script setup lang="ts">
import { computed } from 'vue'
import { Eye, EyeOff } from 'lucide-vue-next'
import { t } from '../../../modules/i18n/i18n.ts'
import FieldLabel from '../../FieldLabel.vue'
import TreeBranch from '../../TreeBranch.vue'
import ToggleButton from '../../ToggleButton.vue'
import { isNormalsVisible } from '../shared/levelDisplay.ts'
import { faceNormalsVisible, vertexNormalsVisible } from '../shared/normalsOverlay.ts'

/**
 * What a click on the power switch does, for the tooltip.
 *
 * @remarks
 * The label of the switch names it for the screen reader; the tooltip says the next step, the way every other switch of
 * the dock does.
 */
const powerTooltip = computed<string>(() => {
  if (isNormalsVisible.value) {
    return t('tools.hideNormals')
  }

  return t('tools.showNormals')
})

/**
 * The text of the tooltip of the vertex normals: what the next click does.
 */
const vertexTooltip = computed<string>(() => {
  if (vertexNormalsVisible.value) {
    return t('tools.hideVertexNormals')
  }

  return t('tools.showVertexNormals')
})

/**
 * The text of the tooltip of the face normals: what the next click does.
 */
const faceTooltip = computed<string>(() => {
  if (faceNormalsVisible.value) {
    return t('tools.hideFaceNormals')
  }

  return t('tools.showFaceNormals')
})

/**
 * Writes the switch of the normals.
 *
 * @param value Whether the normals should be drawn.
 */
function setVisible(value: boolean): void {
  isNormalsVisible.value = value
}

/**
 * Writes the switch of the vertex normals.
 *
 * @param value Whether the corner normals should be drawn.
 */
function setVertex(value: boolean): void {
  vertexNormalsVisible.value = value
}

/**
 * Writes the switch of the face normals.
 *
 * @param value Whether the face normals should be drawn.
 */
function setFace(value: boolean): void {
  faceNormalsVisible.value = value
}
</script>

<template>
  <div class="NormalsWidget">
    <!-- the switch of the layer: the `N` flips the same ref, so the key help's eye and this button are one switch -->
    <FieldLabel class="field" inline :label="t('tools.normalsHotkey')">
      <ToggleButton
        :pressed="isNormalsVisible"
        :label="t('tools.normals')"
        :tooltip="powerTooltip"
        @update:pressed="setVisible"
      >
        <component :is="isNormalsVisible ? Eye : EyeOff" :size="14" aria-hidden="true" />
      </ToggleButton>
    </FieldLabel>

    <!-- the two layers: independent switches, the way the snap types are, so the author can show either or both. Both
    off is a state of its own: the switch of the normals is on, and nothing is drawn. The buttons wait while the
    normals are off -->
    <FieldLabel class="field" inline :label="t('tools.vertexNormals')" :class="{ 'is-disabled': !isNormalsVisible }">
      <template #leading>
        <TreeBranch arm-side="right" />
      </template>
      <ToggleButton
        :pressed="vertexNormalsVisible"
        :label="t('tools.vertexNormals')"
        :tooltip="vertexTooltip"
        :disabled="!isNormalsVisible"
        @update:pressed="setVertex"
      >
        <component :is="vertexNormalsVisible ? Eye : EyeOff" :size="14" aria-hidden="true" />
      </ToggleButton>
    </FieldLabel>

    <FieldLabel class="field" inline :label="t('tools.faceNormals')" :class="{ 'is-disabled': !isNormalsVisible }">
      <template #leading>
        <TreeBranch last arm-side="right" />
      </template>
      <ToggleButton
        :pressed="faceNormalsVisible"
        :label="t('tools.faceNormals')"
        :tooltip="faceTooltip"
        :disabled="!isNormalsVisible"
        @update:pressed="setFace"
      >
        <component :is="faceNormalsVisible ? Eye : EyeOff" :size="14" aria-hidden="true" />
      </ToggleButton>
    </FieldLabel>
  </div>
</template>

<style scoped lang="scss">
@use '../../../palette' as *;
@use '../shared/settingsWidget' as *;

// The normals of the walkable view: the switch of the layer and the choice of its lines, the way the snapping settings
// show theirs (2026-11-23, the owner): a caption beside every switch, and the two layers as the rows of the snap types.
// The widget has no heading of its own (the dock says its name), and its rows fill the column, so the labels and the
// controls take the 1:1 split and the controls start at the same x as the lighting settings (2026-12-26, the owner).
.NormalsWidget {
  @include settings-widget;

  // the children wait while the normals are off: their label and their own branches dim with the buttons
  .field.is-disabled :deep(.caption-text),
  .field.is-disabled .TreeBranch {
    opacity: 0.45;
  }

  // two dim branches would overlap in the gap and read lighter there: the stem of a disabled row stops at its own
  // bottom, the next row's top brings the line through the gap
  .field.is-disabled .TreeBranch:not(.is-last-child)::before {
    bottom: 0;
  }
}
</style>
