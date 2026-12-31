<script setup lang="ts">
import type { ArxLight } from 'arx-convert/types'
import { Eye, EyeOff, Power } from 'lucide-vue-next'
import { computed, onBeforeUnmount, reactive, watch, type ComputedRef } from 'vue'
import { t } from '../../../modules/i18n/i18n.ts'
import { commandOf } from '../../../modules/history/commands.ts'
import { createSetLightRecord } from '../../../modules/history/records/lights.ts'
import type { LightChange, SetLightEdit } from '../../../modules/history/records/types.ts'
import { runStep } from '../../../modules/level/edit/editing.ts'
import { levelStore } from '../../../modules/level/edit/levelStore.ts'
import {
  cloneLightOf,
  lightIndexLabelOf,
  lightsRevision,
  touchLights,
} from '../../../modules/level/edit/lightEditing.ts'
import { fallEndSphereVisible, fallStartSphereVisible } from '../../../modules/level/edit/lightSpheres.ts'
import { refreshLightPalette, type LightPaletteChange } from '../../../modules/level/edit/lightPalette.ts'
import { selectionStore } from '../../../modules/selection/selectionStore.ts'
import Notice from '../../Notice.vue'
import ToggleButton from '../../ToggleButton.vue'
import NumberField from '../../NumberField.vue'
import WidgetHeading from '../../WidgetHeading.vue'
import LightColorPicker from './LightColorPicker.vue'
import {
  LIGHT_FLAGS,
  conditionalLightFlagsOf,
  fieldsOfLight,
  lightMismatchMessageOf,
  lightSelectionOf,
  lightWithFieldsOf,
  sameLightEditableFields,
  showsFireOf,
  showsFlareOf,
  showsFlickerOf,
  type LightFields,
  type LightFlagField,
  type LightSelection,
} from './lightEditor.ts'

const props = defineProps<{
  readonly label: string
}>()

/**
 * A light with nothing in it, so the fields have a shape before the first selection.
 */
const BLANK_LIGHT: ArxLight = {
  position: { x: 0, y: 0, z: 0 },
  color: { r: 0, g: 0, b: 0, a: 255 },
  fallStart: 0,
  fallEnd: 0,
  intensity: 0,
  exFlicker: { r: 0, g: 0, b: 0, a: 255 },
  exRadius: 0,
  exFrequency: 0,
  exSize: 0,
  exSpeed: 0,
  exFlareSize: 0,
  flags: 0,
}

/**
 * The fields the author edits.
 */
const fields = reactive<LightFields>(fieldsOfLight(BLANK_LIGHT))

/**
 * The numeric fields of the widget, with the step of their arrows and the lowest value they take.
 *
 * @remarks
 * The fields were `type="number"` inputs until 2026-11-21: the spinner of the number input is wide in firefox, and the
 * editor writes every number in the same {@link NumberField}. The step is the one the native arrows had; the lowest value
 * is the `min` of the old inputs (the two falloff radii and the intensity never go below zero).
 */
const NUMBER_FIELDS = [
  { name: 'intensity', step: 0.01, min: 0 },
  { name: 'fallStart', step: 1, min: 0 },
  { name: 'fallEnd', step: 1, min: 0 },
  { name: 'exRadius', step: 1, min: undefined },
  { name: 'exFrequency', step: 0.01, min: undefined },
  { name: 'exSize', step: 0.01, min: undefined },
  { name: 'exSpeed', step: 0.01, min: undefined },
  { name: 'exFlareSize', step: 1, min: undefined },
] as const

/**
 * The name of one numeric field.
 */
type NumberFieldName = (typeof NUMBER_FIELDS)[number]['name']

/**
 * The text of every number field, the way the author typed it.
 *
 * @remarks
 * The field shows the text and not the number, so a half typed value is not formatted under the hand. The text goes back
 * to the number when the field is left; a text that is not a number keeps the value the light had, and the field shows
 * the red edge (2026-11-21, the owner).
 */
const numberTexts = reactive<Record<NumberFieldName, string>>({
  intensity: fields.intensity.toString(),
  fallStart: fields.fallStart.toString(),
  fallEnd: fields.fallEnd.toString(),
  exRadius: fields.exRadius.toString(),
  exFrequency: fields.exFrequency.toString(),
  exSize: fields.exSize.toString(),
  exSpeed: fields.exSpeed.toString(),
  exFlareSize: fields.exFlareSize.toString(),
})

/**
 * Whether the text of a number field is not a number the light can take.
 */
const invalidNumberFields = reactive<Partial<Record<NumberFieldName, boolean>>>({})

/**
 * The step and the lowest value of a numeric field.
 *
 * @param name The field to look up.
 *
 * @returns The entry of the field.
 */
function numberFieldOf(name: NumberFieldName): (typeof NUMBER_FIELDS)[number] {
  return (
    NUMBER_FIELDS.find((field) => {
      return field.name === name
    }) ?? NUMBER_FIELDS[0]
  )
}

/**
 * The lights of the selection at the last load or commit, so the step has its two snapshots.
 */
let before: Array<{ readonly index: number; readonly light: ArxLight }> = []

/**
 * Whether the fields were edited since the last load or commit.
 */
let dirty = false

/**
 * Reads the selection from the level and the store, fresh.
 *
 * @remarks
 * The lights of the map are a plain list, so a light the editor just wrote is not a signal: a caller that wants the
 * current lights (the revision watch) reads them again instead of the cached selection of the render.
 *
 * @returns What the widget can do with the selection.
 */
function readSelection(): LightSelection {
  const map = levelStore.map.value

  if (map === undefined) {
    return { kind: 'empty' }
  }

  return lightSelectionOf(map.lights, selectionStore.lights.value)
}

/**
 * The lights the editor sees: the selection, and what the widget can do with it.
 */
const selection: ComputedRef<LightSelection> = computed(() => {
  return readSelection()
})

/**
 * The names of the lights the editor edits, like `light 23, light 24`.
 *
 * @remarks
 * The names are the labels of the Light Inspector's rows ({@link lightIndexLabelOf}), so the heading of the editor and
 * the list say the same thing about the light of the moment (2026-11-23, the owner). The selection may hold lights the
 * editor can not show together (the mismatch): the names are what tells which ones they are.
 */
const lightLabels = computed(() => {
  return [...selectionStore.lights.value]
    .toSorted((one, other) => {
      return one - other
    })
    .map((index) => {
      return lightIndexLabelOf(index)
    })
})

/**
 * The sentence of the mismatch, when the selection has more than one light and they differ.
 */
const mismatchMessage = computed(() => {
  const current = selection.value

  if (current.kind !== 'mismatch') {
    return ''
  }

  return lightMismatchMessageOf(current.reasons)
})

/**
 * Writes the fields to the selected lights, and tells the markers.
 *
 * @remarks
 * This is the live half of the edit: the fields of the draft go to every selected light on the frame of the input, the
 * palette of the level is baked again where the light changed it, and the Light Inspector and the markers follow the
 * revision. The history does not see it yet; {@link commit} writes the step when the field is left.
 */
function writeLive(): void {
  const map = levelStore.map.value
  const current = selection.value

  if (map === undefined || current.kind !== 'ready') {
    return
  }

  const changes: LightChange[] = []
  const paletteChanges: LightPaletteChange[] = []

  for (const index of current.indices) {
    const base = map.lights[index]

    if (base !== undefined) {
      const light = lightWithFieldsOf(base, fields)

      changes.push({ index, light })
      // the map writes into the light it holds, so the before state is copied: the partial bake needs the two states
      paletteChanges.push({ before: cloneLightOf(base), after: light })
    }
  }

  if (changes.length === 0) {
    return
  }

  map.setLights(changes)
  refreshLightPalette(map, paletteChanges)
  dirty = true
  touchLights()
}

/**
 * Writes the step of the edit.
 *
 * @remarks
 * The step is the difference of the two snapshots; a field that went back to where it was is not a step. The palette is
 * not baked here: the live write has already moved the corners of the light, and the step bakes them again where it
 * changed the light (on the undo and the redo too, see `refreshLightPaletteOf`), so the two agree.
 */
function commit(): void {
  if (!dirty) {
    return
  }

  const map = levelStore.map.value

  if (map === undefined) {
    dirty = false
    return
  }

  const edits: SetLightEdit[] = []

  for (const entry of before) {
    const current = map.lights[entry.index]

    if (current !== undefined) {
      edits.push({ index: entry.index, before: entry.light, after: current })
    }
  }

  const changed = edits.filter((edit) => {
    return !sameLightEditableFields(edit.before, edit.after)
  })
  const snapshots: Array<{ readonly index: number; readonly light: ArxLight }> = []

  for (const entry of before) {
    const current = map.lights[entry.index]

    if (current !== undefined) {
      snapshots.push({ index: entry.index, light: cloneLightOf(current) })
    }
  }

  dirty = false
  before = snapshots

  if (changed.length === 0) {
    return
  }

  const command = commandOf(createSetLightRecord(changed), map)

  if (command !== undefined) {
    runStep(command)
  }
}

/**
 * Writes the text of a number field, and the value when the text is a number the light can take.
 *
 * @remarks
 * A text that is empty, not a number, or below the lowest value keeps the value the light had, and the field shows the
 * red edge: a half cleared field must not blank the light of the level (2026-11-21, the owner).
 *
 * @param name The field that was typed in.
 * @param raw The text of the field.
 */
function onNumberInput(name: NumberFieldName, raw: string): void {
  numberTexts[name] = raw

  const parsed = Number(raw)
  const field = numberFieldOf(name)
  const valid = raw.trim() !== '' && Number.isFinite(parsed) && (field.min === undefined || parsed >= field.min)

  if (!valid) {
    invalidNumberFields[name] = true

    return
  }

  invalidNumberFields[name] = false
  fields[name] = parsed
  writeLive()
}

/**
 * Steps a numeric field with the arrows, and writes the step.
 *
 * @param name The field to step.
 * @param direction `1` steps up, `-1` steps down.
 */
function onNumberStep(name: NumberFieldName, direction: 1 | -1): void {
  const field = numberFieldOf(name)
  let current = fields[name]

  if (!Number.isFinite(current)) {
    current = 0
  }

  const stepSize = direction * field.step
  let next = Number((current + stepSize).toFixed(6))

  if (field.min !== undefined) {
    next = Math.max(field.min, next)
  }

  fields[name] = next
  numberTexts[name] = next.toString()
  invalidNumberFields[name] = false
  writeLive()
  commit()
}

/**
 * Leaves a numeric field: the text goes back to the value of the light, and the edit becomes a step.
 *
 * @param name The field that lost the focus.
 */
function onNumberBlur(name: NumberFieldName): void {
  numberTexts[name] = fields[name].toString()
  invalidNumberFields[name] = false
  commit()
}

/**
 * Loads the fields and the snapshots of a ready selection.
 *
 * @param current The selection the widget edits.
 */
function load(current: Extract<LightSelection, { kind: 'ready' }>): void {
  const map = levelStore.map.value

  if (map === undefined) {
    return
  }

  Object.assign(fields, fieldsOfLight(current.light))

  for (const field of NUMBER_FIELDS) {
    numberTexts[field.name] = fields[field.name].toString()
    invalidNumberFields[field.name] = false
  }

  before = []

  for (const index of current.indices) {
    const light = map.lights[index]

    if (light !== undefined) {
      before.push({ index, light: cloneLightOf(light) })
    }
  }

  dirty = false
}

watch(
  selection,
  (current, previous) => {
    // the draft of the old selection is a step of its own before the new one arrives
    if (previous?.kind === 'ready') {
      commit()
    }

    if (current.kind === 'ready') {
      load(current)
    } else {
      before = []
      dirty = false
    }
  },
  // the widget can mount with a light already selected (a preset that shows it, after a pick in a layout without it):
  // the fields have to read the selection at the mount, not only on a change
  { immediate: true },
)

// the steps that come from outside (the undo and the redo, another widget) move the fields with the level, but the draft
// of a running edit is the source while it is dirty
watch(lightsRevision, () => {
  if (dirty) {
    return
  }

  const current = readSelection()

  if (current.kind === 'ready') {
    load(current)
  }
})

onBeforeUnmount(() => {
  commit()
})

/**
 * Tells whether a flag of the fields is on.
 *
 * @param bit The bit of `ArxLightFlags`.
 *
 * @returns True when the flag is on.
 */
function hasFlag(bit: number): boolean {
  return (fields.flags & bit) !== 0
}

/**
 * Flips a flag of the fields, and writes the step at once.
 *
 * @param bit The bit of `ArxLightFlags`.
 * @param pressed Whether the flag is being turned on.
 */
function toggleFlag(bit: number, pressed: boolean): void {
  let flags = fields.flags & ~bit

  if (pressed) {
    flags = fields.flags | bit
  }

  fields.flags = flags
  writeLive()
  commit()
}

/**
 * Whether the widget shows the flicker of the light.
 */
const showsFlicker = computed<boolean>(() => {
  return showsFlickerOf(fields.flags)
})

/**
 * Whether the widget shows the fields of the fire and the smoke.
 */
const showsFire = computed<boolean>(() => {
  return showsFireOf(fields.flags)
})

/**
 * Whether the widget shows the fields of the flare.
 */
const showsFlare = computed<boolean>(() => {
  return showsFlareOf(fields.flags)
})

/**
 * The flags the widget shows: the ones the engine reads, and the two a fire or a flare brings.
 *
 * @remarks
 * The two brought flags stay in the grid with the others, so the columns of the flags keep their rule: a flag of its own
 * row would be a second grid with a switch on the other edge (TODO 278).
 */
const visibleFlags = computed<readonly LightFlagField[]>(() => {
  return [...LIGHT_FLAGS, ...conditionalLightFlagsOf(fields.flags)]
})

/**
 * The text of the tooltip of the fall start sphere: what the next click does.
 */
const fallStartTooltip = computed<string>(() => {
  if (fallStartSphereVisible.value) {
    return t('lightEditor.hideFallStartSphere')
  }

  return t('lightEditor.showFallStartSphere')
})

/**
 * The text of the tooltip of the fall end sphere: what the next click does.
 */
const fallEndTooltip = computed<string>(() => {
  if (fallEndSphereVisible.value) {
    return t('lightEditor.hideFallEndSphere')
  }

  return t('lightEditor.showFallEndSphere')
})
</script>

<template>
  <div class="LightEditorWidget">
    <WidgetHeading :label="props.label" :selection="lightLabels.join(', ')" />
    <Notice v-if="selection.kind === 'empty'" class="message">{{ t('lightEditor.select') }}</Notice>
    <Notice v-else-if="selection.kind === 'mismatch'" class="message is-mismatch">
      {{ mismatchMessage }}
    </Notice>
    <div v-else class="fields">
      <div class="field">
        <span class="caption">{{ t('lightEditor.color') }}</span>
        <LightColorPicker v-model="fields.color" @update:model-value="writeLive" @change="commit" />
      </div>
      <div class="row">
        <span class="caption">{{ t('lightEditor.intensity') }}</span>
        <NumberField
          :model-value="numberTexts.intensity"
          :invalid="invalidNumberFields.intensity"
          :label="t('lightEditor.intensity')"
          step
          @update:model-value="onNumberInput('intensity', $event)"
          @blur="onNumberBlur('intensity')"
          @step="onNumberStep('intensity', $event)"
        />
      </div>
      <div class="row with-toggle">
        <span class="caption">{{ t('lightEditor.fallStart') }}</span>
        <NumberField
          :model-value="numberTexts.fallStart"
          :invalid="invalidNumberFields.fallStart"
          :label="t('lightEditor.fallStart')"
          step
          @update:model-value="onNumberInput('fallStart', $event)"
          @blur="onNumberBlur('fallStart')"
          @step="onNumberStep('fallStart', $event)"
        />
        <ToggleButton
          :pressed="fallStartSphereVisible"
          :label="t('lightEditor.fallStartSphere')"
          :tooltip="fallStartTooltip"
          @update:pressed="fallStartSphereVisible = $event"
        >
          <component :is="fallStartSphereVisible ? Eye : EyeOff" :size="14" aria-hidden="true" />
        </ToggleButton>
      </div>
      <div class="row with-toggle">
        <span class="caption">{{ t('lightEditor.fallEnd') }}</span>
        <NumberField
          :model-value="numberTexts.fallEnd"
          :invalid="invalidNumberFields.fallEnd"
          :label="t('lightEditor.fallEnd')"
          step
          @update:model-value="onNumberInput('fallEnd', $event)"
          @blur="onNumberBlur('fallEnd')"
          @step="onNumberStep('fallEnd', $event)"
        />
        <ToggleButton
          :pressed="fallEndSphereVisible"
          :label="t('lightEditor.fallEndSphere')"
          :tooltip="fallEndTooltip"
          @update:pressed="fallEndSphereVisible = $event"
        >
          <component :is="fallEndSphereVisible ? Eye : EyeOff" :size="14" aria-hidden="true" />
        </ToggleButton>
      </div>
      <div class="flags">
        <div v-for="flag in visibleFlags" :key="flag.bit" class="flag">
          <span>{{ flag.label }}</span>
          <ToggleButton
            :pressed="hasFlag(flag.bit)"
            :label="flag.label"
            :tooltip="t('lightEditor.flagTooltip')"
            @update:pressed="toggleFlag(flag.bit, $event)"
          >
            <Power :size="14" />
          </ToggleButton>
        </div>
      </div>
      <div v-if="showsFlicker || showsFire || showsFlare" class="separator" aria-hidden="true" />
      <div v-if="showsFlicker" class="field">
        <span class="caption">{{ t('lightEditor.flicker') }}</span>
        <LightColorPicker v-model="fields.exFlicker" @update:model-value="writeLive" @change="commit" />
      </div>
      <template v-if="showsFire">
        <div class="row">
          <span class="caption">{{ t('lightEditor.exRadius') }}</span>
          <NumberField
            :model-value="numberTexts.exRadius"
            :invalid="invalidNumberFields.exRadius"
            :label="t('lightEditor.exRadius')"
            step
            @update:model-value="onNumberInput('exRadius', $event)"
            @blur="onNumberBlur('exRadius')"
            @step="onNumberStep('exRadius', $event)"
          />
        </div>
        <div class="row">
          <span class="caption">{{ t('lightEditor.exFrequency') }}</span>
          <NumberField
            :model-value="numberTexts.exFrequency"
            :invalid="invalidNumberFields.exFrequency"
            :label="t('lightEditor.exFrequency')"
            step
            @update:model-value="onNumberInput('exFrequency', $event)"
            @blur="onNumberBlur('exFrequency')"
            @step="onNumberStep('exFrequency', $event)"
          />
        </div>
        <div class="row">
          <span class="caption">{{ t('lightEditor.exSize') }}</span>
          <NumberField
            :model-value="numberTexts.exSize"
            :invalid="invalidNumberFields.exSize"
            :label="t('lightEditor.exSize')"
            step
            @update:model-value="onNumberInput('exSize', $event)"
            @blur="onNumberBlur('exSize')"
            @step="onNumberStep('exSize', $event)"
          />
        </div>
        <div class="row">
          <span class="caption">{{ t('lightEditor.exSpeed') }}</span>
          <NumberField
            :model-value="numberTexts.exSpeed"
            :invalid="invalidNumberFields.exSpeed"
            :label="t('lightEditor.exSpeed')"
            step
            @update:model-value="onNumberInput('exSpeed', $event)"
            @blur="onNumberBlur('exSpeed')"
            @step="onNumberStep('exSpeed', $event)"
          />
        </div>
      </template>
      <div v-if="showsFlare" class="row">
        <span class="caption">{{ t('lightEditor.exFlareSize') }}</span>
        <NumberField
          :model-value="numberTexts.exFlareSize"
          :invalid="invalidNumberFields.exFlareSize"
          :label="t('lightEditor.exFlareSize')"
          step
          @update:model-value="onNumberInput('exFlareSize', $event)"
          @blur="onNumberBlur('exFlareSize')"
          @step="onNumberStep('exFlareSize', $event)"
        />
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use '../../../palette' as *;

.LightEditorWidget {
  display: flex;
  flex-direction: column;
  height: 100%;
  // the same inset as the other widgets of the info work: the heading's rule and the content start at the same place
  // (2026-11-22, the owner)
  padding: 0 8px 8px;
  overflow: hidden;

  .message {
    margin: 0;
    padding: 8px 0;
    color: $text-muted;
    font-size: 12px;
  }

  .message.is-mismatch {
    line-height: 1.4;
  }

  .fields {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-height: 0;
    padding: 4px 0 2px;
    overflow-y: auto;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin-top: 2px;

    > .caption {
      color: $text-muted;
      font-size: 12px;
      text-align: left;
    }
  }

  .row {
    display: grid;
    grid-template-columns: 72px 1fr;
    align-items: center;
    gap: 8px;
  }

  // the row of a number and the debug switch of its sphere: the field keeps the rest of the row, and the switch sits at
  // the end of it (2026-11-23, the owner)
  .row.with-toggle {
    grid-template-columns: 72px 1fr 26px;
  }

  .caption {
    color: $text-muted;
    font-size: 12px;
    text-align: right;
  }

  p + .fields,
  .row + .row {
    margin-top: 0;
  }

  .NumberField {
    width: 100%;
    height: 22px;
    padding: 0 6px;
    color: $text;
    font: inherit;
    font-size: 12px;
    background: $surface-panel;
    border: 1px solid $border;
    border-radius: 4px;
  }

  .NumberField:focus-visible {
    border-color: $interactive;
    outline: 1px solid $interactive;
  }

  // the line between the flags and the fields a flag brings (2026-11-23, the owner): the same rule as the one between
  // the two columns of the flags, laid down, with the half of the 16px column gap above and below (the 4px gap of the
  // column and the 4px margin of the line)
  .separator {
    flex: none;
    height: 1px;
    margin: 4px 0;
    background: $border;
  }

  // the Flicker field carries the 2px of a field, and the line has its 8px above and below: the gap of the column and
  // the margin of the line make the 8, so the field under the line starts without its own margin
  .separator + .field {
    margin-top: 0;
  }

  .flags {
    position: relative;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 2px 16px;
    margin-top: 4px;
  }

  // the rule between the two columns of the flags: the switches are right aligned against it, and the captions of the
  // next column start a breath later. It is a pseudo-element, so the flags stay one two-column grid (the rule is not a
  // third column the auto-placement would have to skip), and the line spans the rows of the group
  .flags::after {
    position: absolute;
    inset-block: 0;
    left: calc(50% - 0.5px);
    width: 1px;
    background: $border;
    content: '';
    pointer-events: none;
  }

  .flag {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    color: $text-muted;
    font-size: 11px;
  }

  .flag input {
    margin: 0;
    accent-color: $interactive;
    cursor: pointer;
  }
}
</style>
