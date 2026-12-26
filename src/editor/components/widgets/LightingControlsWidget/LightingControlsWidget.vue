<script setup lang="ts">
import { Eye, LoaderCircle, Power } from 'lucide-vue-next'
import { computed } from 'vue'
import FieldLabel from '../../FieldLabel.vue'
import TreeBranch from '../../TreeBranch.vue'
import ToggleButton from '../../ToggleButton.vue'
import { isDynamicLightsVisible, isStaticLightsVisible } from '../../../modules/level/edit/dynamicLights.ts'
import { particlesVisible } from '../../../modules/particles/controller.ts'
import { isLightsVisible } from '../shared/levelDisplay.ts'
import {
  flatLuminosity,
  flatNormals,
  hasLuminosity,
  isBakingLighting,
  LIGHTING_PROFILES,
  lightingProfile,
  rainbowLuminosity,
  readsPalette,
  type LightingProfile,
} from '../../../modules/level/edit/lighting.ts'

/**
 * The light markers of the level, bound to the eye above the profile.
 *
 * @remarks
 * The same `isLightsVisible` switch as the L hotkey of the keyboard help: the eye and the key flip one state.
 */
const lights = computed<boolean>({
  get: (): boolean => {
    return isLightsVisible.value
  },
  set: (value: boolean): void => {
    isLightsVisible.value = value
  },
})

/**
 * The text of the tooltip of the light markers: what the next click does.
 */
const lightsTooltip = computed<string>(() => {
  if (lights.value) {
    return 'Hide the light markers'
  }

  return 'Show the light markers'
})

/**
 * The profile of the lighting, bound to the select of the widget.
 *
 * @remarks
 * The store holds the profile, and its watches bake the palette of the level when the profile changes or a level
 * arrives: picking one is the bake, and a new map starts with the light of the profile.
 */
const profile = computed<LightingProfile>({
  get: (): LightingProfile => {
    return lightingProfile.value
  },
  set: (value: LightingProfile): void => {
    lightingProfile.value = value
  },
})

/**
 * Whether the profile on the screen is the `Texture Rainbow` one.
 */
const isRainbow = computed<boolean>(() => {
  return lightingProfile.value === 'TextureRainbow'
})

/**
 * Whether the slider of the light belongs to the widget: the two profiles with a light of their own have one.
 */
const showsLuminosity = computed<boolean>(() => {
  return hasLuminosity(lightingProfile.value)
})

/**
 * Whether the switch of the static lights belongs to the widget.
 *
 * @remarks
 * Only the profiles that read the lights have a baked palette under them: the `Flat` and the `Texture Rainbow` profiles
 * draw a light of their own, and the switch would take away nothing there (2026-11-22, the owner).
 */
const showsStaticSwitch = computed<boolean>(() => {
  return readsPalette(lightingProfile.value)
})

/**
 * The identifier of the slider: one per profile, so the label and the field of the browser name the light they set.
 */
const luminosityFieldId = computed<string>(() => {
  if (isRainbow.value) {
    return 'rainbow-luminosity'
  }

  return 'flat-luminosity'
})

/**
 * The name of the slider, for the assistive technology.
 */
const luminosityLabel = computed<string>(() => {
  if (isRainbow.value) {
    return 'Texture Rainbow luminosity'
  }

  return 'Flat luminosity'
})

/**
 * The light of the profile, bound to the slider.
 *
 * @remarks
 * The two profiles that have a light of their own keep their own value: the gray of the flat one, and the value of the
 * colors of the rainbow one. The slider shows the value of the profile on the screen, and writes that one (2026-11-22,
 * the owner: the rainbow got a slider too).
 */
const luminosity = computed<number>({
  get: (): number => {
    if (isRainbow.value) {
      return rainbowLuminosity.value
    }

    return flatLuminosity.value
  },
  set: (value: number): void => {
    if (isRainbow.value) {
      rainbowLuminosity.value = value

      return
    }

    flatLuminosity.value = value
  },
})

/**
 * The light of the flat profile as a whole percent, the readout of the slider.
 *
 * @remarks
 * The range is 0..1 in steps of 0.1, so every step is a whole percent: 0 is black, 0.7 is 70, 1 is the brightest. The
 * product is rounded because the binary fractions of the slider do not multiply cleanly (0.7 * 100 is 70.00000000000001).
 */
const luminosityPercentage = computed<number>(() => {
  return Math.round(luminosity.value * 100)
})

/**
 * The static light of the level, bound to the checkbox.
 *
 * @remarks
 * The palette of the level is the static light the game baked; the switch takes it away, so the level is dark and only
 * the dynamic layer lights it. It is a view preference of the author, kept in the browser like the profile.
 */
const staticLights = computed<boolean>({
  get: (): boolean => {
    return isStaticLightsVisible.value
  },
  set: (value: boolean): void => {
    isStaticLightsVisible.value = value
  },
})

/**
 * Whether the bake uses the flat normals of the faces, bound to the switch.
 */
const flatNormalShading = computed<boolean>({
  get: (): boolean => {
    return flatNormals.value
  },
  set: (value: boolean): void => {
    flatNormals.value = value
  },
})

/**
 * The text of the tooltip of the flat normals: what the next click does.
 */
const flatNormalsTooltip = computed<string>(() => {
  if (flatNormalShading.value) {
    return 'Bake the light with the smooth corner normals. Affects the export.'
  }

  return 'Bake the light with the flat face normals. Affects the export.'
})

/**
 * The dynamic light layer of the level, bound to the checkbox.
 *
 * @remarks
 * The layer draws the semi-dynamic lights of the level on top of the baked palette (the torches and the candles, with
 * their flicker): it is the look of the game, and a view preference of the author, kept in the browser like the profile.
 */
const dynamicLights = computed<boolean>({
  get: (): boolean => {
    return isDynamicLightsVisible.value
  },
  set: (value: boolean): void => {
    isDynamicLightsVisible.value = value
  },
})

/**
 * The text of the tooltip of the static lights: what the next click does, and what the export carries.
 *
 * @remarks
 * The two light layers are of the level, so the export writes them: a layer that is off here is off in the archive too
 * (2026-11-27, the owner: the switch of an export setting is the power, and its tooltip says so).
 */
const staticLightsTooltip = computed<string>(() => {
  if (staticLights.value) {
    return 'Turn the static lights off. Affects the export.'
  }

  return 'Turn the static lights on. Affects the export.'
})

/**
 * The text of the tooltip of the dynamic light layer: what the next click does, and what the export carries.
 *
 * @remarks
 * The semi-dynamic lights of the layer are left out of the archive while the layer is off, the same way the static light
 * is left out of the palette.
 */
const dynamicLightsTooltip = computed<string>(() => {
  if (dynamicLights.value) {
    return 'Turn the dynamic lights off. Affects the export.'
  }

  return 'Turn the dynamic lights on. Affects the export.'
})

/**
 * The particles of the level, bound to the switch.
 *
 * @remarks
 * The fire of the fireplaces, the smoke of a fire and the fog of a level are the layer of the particles: the author turns
 * it on to see the level the way the game draws it. It is a view preference of the author, kept in the browser like the
 * profile.
 *
 * The particles are the emitters of the **dynamic lights**, so the switch is disabled and the layer is hidden while the
 * light layer is off: a fizz without its light is as false as the other way round (2026-11-24, the owner). The state of
 * the switch is kept, so turning the lights back on brings the particles back the way they were left.
 */
const particles = computed<boolean>({
  get: (): boolean => {
    return particlesVisible.value
  },
  set: (value: boolean): void => {
    particlesVisible.value = value
  },
})
/**
 * The text of the tooltip of the particles: what the next click does, the way every switch of the dock says it.
 */
const particlesTooltip = computed<string>(() => {
  if (particles.value) {
    return 'Hide the particles'
  }

  return 'Show the particles'
})
</script>

<template>
  <div class="LightingControlsWidget">
    <FieldLabel class="field lights-field" inline label="Light markers (hotkey: L)">
      <ToggleButton :pressed="lights" label="Light markers" :tooltip="lightsTooltip" @update:pressed="lights = $event">
        <Eye :size="14" aria-hidden="true" />
      </ToggleButton>
    </FieldLabel>

    <FieldLabel class="field" inline label="Lighting Profile" for="lighting-profile">
      <div class="row">
        <select id="lighting-profile" v-model="profile" aria-label="Lighting profile">
          <option v-for="option in LIGHTING_PROFILES" :key="option.value" :value="option.value">
            {{ option.label }}
          </option>
        </select>
        <LoaderCircle
          class="spin"
          :class="{ 'is-baking': isBakingLighting }"
          :size="14"
          aria-hidden="true"
          v-tooltip="'Baking the light'"
        />
      </div>
    </FieldLabel>

    <FieldLabel v-if="showsLuminosity" class="field flat-field" inline label="Luminosity" :for="luminosityFieldId">
      <template #leading>
        <TreeBranch arm-side="right" />
      </template>
      <div class="row">
        <input
          :id="luminosityFieldId"
          v-model.number="luminosity"
          class="slider"
          type="range"
          min="0"
          max="1"
          step="0.1"
          :aria-label="luminosityLabel"
        />
        <span class="value">{{ luminosityPercentage }}%</span>
      </div>
    </FieldLabel>

    <FieldLabel v-if="showsStaticSwitch" class="field" inline label="Static lights" for="static-lights">
      <template #leading>
        <TreeBranch arm-side="right" />
      </template>
      <div class="row">
        <ToggleButton
          id="static-lights"
          :pressed="staticLights"
          label="Static lights"
          :tooltip="staticLightsTooltip"
          @update:pressed="staticLights = $event"
        >
          <Power :size="14" aria-hidden="true" />
        </ToggleButton>
      </div>
    </FieldLabel>

    <FieldLabel class="field" inline label="Dynamic lights" for="dynamic-lights">
      <template #leading>
        <TreeBranch :last="!showsStaticSwitch" arm-side="right" />
      </template>
      <div class="row">
        <ToggleButton
          id="dynamic-lights"
          :pressed="dynamicLights"
          label="Dynamic lights"
          :tooltip="dynamicLightsTooltip"
          @update:pressed="dynamicLights = $event"
        >
          <Power :size="14" aria-hidden="true" />
        </ToggleButton>
      </div>
    </FieldLabel>

    <FieldLabel class="field" inline label="Particles" for="particles" :class="{ 'is-disabled': !dynamicLights }">
      <template #leading>
        <TreeBranch v-if="showsStaticSwitch" :arm="false" arm-side="right" />
        <span v-else class="nested-indent" aria-hidden="true"></span>
        <TreeBranch class="particles-branch" last arm-side="right" />
      </template>
      <div class="row">
        <ToggleButton
          id="particles"
          :pressed="particles"
          :disabled="!dynamicLights"
          label="Particles"
          :tooltip="particlesTooltip"
          @update:pressed="particles = $event"
        >
          <Eye :size="14" aria-hidden="true" />
        </ToggleButton>
      </div>
    </FieldLabel>

    <FieldLabel v-if="showsStaticSwitch" class="field" inline label="Flat normals" for="flat-normals">
      <template #leading>
        <TreeBranch last arm-side="right" />
      </template>
      <div class="row">
        <ToggleButton
          id="flat-normals"
          :pressed="flatNormalShading"
          label="Flat normals"
          :tooltip="flatNormalsTooltip"
          @update:pressed="flatNormalShading = $event"
        >
          <Power :size="14" aria-hidden="true" />
        </ToggleButton>
      </div>
    </FieldLabel>
  </div>
</template>

<style scoped lang="scss">
@use '../../../palette' as *;
@use '../shared/settingsWidget' as *;

// The column of a control: the dropdown and the slider of the light take one width, so a profile change (which shows or
// takes away the slider) does not move the captions and the controls under the hand of the author (2026-11-22, the
// owner). The slider takes what the readout of the percentage leaves.
$control-width: 176px;

// The lighting of the level: the L eye above the profile, the profile of the bake, the slider of the light, and the
// layers and particles under it. The widget fills its column and keeps one line per setting; the labels and the
// controls split the row in the golden ratio, so every settings widget starts its controls at the same x (2026-12-26,
// the owner). The L eye is the root of the tree, the rows under it carry the branch, and the particles nest under the
// dynamic lights.
.LightingControlsWidget {
  @include settings-widget;

  // the labels of the lighting follow the anchor panel: the active rows are bright, the particle label waits dimmed
  // while the dynamic lights are off
  .field :deep(.caption) {
    color: $text;
  }

  .field.is-disabled :deep(.caption-text),
  .field.is-disabled .particles-branch {
    opacity: 0.45;
  }

  // the particles keep the second indent when the flat normals switch is not there, so the nested branch stays under
  // the dynamic lights row
  .nested-indent {
    flex: none;
    width: 14px;
    margin-right: 4px;
  }

  .row {
    position: relative;
    display: flex;
    align-items: center;
  }

  // the throbber of the bake: it is out of the layout (absolute, beside the select), so the hidden one does not
  // shift the dropdown off the middle of the widget; only the bake shows it. The translate of the transform holds the
  // mark in the middle of the row, so the turn has to keep it: a keyframe that writes only the rotation would take it
  // away, and the mark would slide down while it should spin.
  .spin {
    position: absolute;
    top: 50%;
    right: -20px;
    color: $interactive;
    transform: translateY(-50%);
    visibility: hidden;

    &.is-baking {
      visibility: visible;
      animation: spin 900ms linear infinite;
    }
  }

  @keyframes spin {
    from {
      transform: translateY(-50%) rotate(0deg);
    }

    to {
      transform: translateY(-50%) rotate(1turn);
    }
  }

  .flat-field .row {
    width: $control-width;
  }

  .slider {
    flex: 1;
    min-width: 0;
    margin: 0;
    accent-color: $interactive;
    cursor: pointer;
  }

  // the readout of the slider: it shares the row with the range, so its field has one width for every value (0% is
  // narrower than 100%), otherwise the slider would move under the hand of the author while the light is dragged
  .value {
    flex: none;
    width: 36px;
    color: $text-muted;
    font-variant-numeric: tabular-nums;
    text-align: right;
  }

  select {
    width: $control-width;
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
}
</style>
