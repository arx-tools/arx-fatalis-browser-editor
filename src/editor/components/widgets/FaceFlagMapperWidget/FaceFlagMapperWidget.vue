<script setup lang="ts">
import { computed } from 'vue'
import { ArxPolygonFlags, type ArxPolygon } from 'arx-convert/types'
import { blendModeOf, POLYGON_BLEND_MODES, type PolygonBlendMode } from '../../../../generator/polygons.ts'
import { t } from '../../../modules/i18n/i18n.ts'
import { commandOf } from '../../../modules/history/commands.ts'
import { createSetBlendRecord, createSetFlagsRecord } from '../../../modules/history/records/faceAppearance.ts'
import { createMergeTrianglesRecord } from '../../../modules/history/records/mergeTriangles.ts'
import { levelRevision, runStep } from '../../../modules/level/edit/editing.ts'
import { levelStore } from '../../../modules/level/edit/levelStore.ts'
import {
  BLEND_VALUES,
  FACE_FLAGS,
  flagsOfBlend,
  flagsWithBit,
  type FaceFlag,
} from '../../../modules/level/edit/faceAppearance.ts'
import { mergeTrianglesOf, type MergeTrianglesResult } from '../../../modules/level/edit/mergeTriangles.ts'
import { selectionStore } from '../../../modules/selection/selectionStore.ts'
import WidgetHeading from '../../WidgetHeading.vue'

const props = defineProps<{
  readonly label: string
}>()

/**
 * The selected faces with their polygon, in the order of the selection.
 */
const selectedPolygons = computed<Array<{ readonly index: number; readonly polygon: ArxPolygon }>>(() => {
  // the polygons are plain objects the edits change in place: the revision says they changed
  // eslint-disable-next-line no-void -- the read is the dependency of the computed, not a value to use
  void levelRevision.value

  const map = levelStore.map.value

  if (map === undefined) {
    return []
  }

  return [...selectionStore.faces.value]
    .toSorted((one, other) => {
      return one - other
    })
    .flatMap((index) => {
      const polygon = map.polygons[index]

      if (polygon === undefined) {
        return []
      }

      return [{ index, polygon }]
    })
})

/**
 * The state of one flag on the selection: on when every face has it, off when none, mixed otherwise.
 *
 * @param bit The flag to read from the bits of `ArxPolygonFlags`.
 *
 * @returns On when every face has it, off when none does, and mixed for both.
 */
function flagStateOf(bit: number): 'on' | 'off' | 'mixed' {
  const polygons = selectedPolygons.value

  if (polygons.length === 0) {
    return 'off'
  }

  let on = 0

  for (const { polygon } of polygons) {
    if ((polygon.flags & bit) !== 0) {
      on = on + 1
    }
  }

  if (on === 0) {
    return 'off'
  }

  if (on === polygons.length) {
    return 'on'
  }

  return 'mixed'
}

/**
 * The blend mode of the selection, or `mixed` when the faces disagree.
 */
const blendState = computed<PolygonBlendMode | 'mixed'>(() => {
  const polygons = selectedPolygons.value

  if (polygons.length === 0) {
    return 'opaque'
  }

  const first = blendModeOf(polygons[0].polygon)

  const same = polygons.every(({ polygon }) => {
    return blendModeOf(polygon) === first
  })

  if (same) {
    return first
  }

  return 'mixed'
})

/**
 * Tells whether a value is one of the blend modes of the game.
 *
 * @param value The value of the select.
 *
 * @returns True when it names a blend mode.
 */
function isBlendMode(value: string): value is PolygonBlendMode {
  return POLYGON_BLEND_MODES.includes(value as PolygonBlendMode)
}

/**
 * Turns a flag of the selected faces on or off.
 *
 * @param flag The flag to toggle.
 */
function toggleFlag(flag: FaceFlag): void {
  const map = levelStore.map.value
  const polygons = selectedPolygons.value

  if (map === undefined || polygons.length === 0) {
    return
  }

  const on = flagStateOf(flag.bit) !== 'on'

  if (flag.bit === ArxPolygonFlags.Transparent) {
    const command = commandOf(
      createSetBlendRecord(
        polygons.map(({ index, polygon }) => {
          const afterFlags = flagsWithBit(polygon.flags, flag.bit, on)
          let afterTransval = polygon.transval

          if (on && afterTransval <= 0) {
            afterTransval = BLEND_VALUES.alpha.transval
          }

          return {
            index,
            beforeFlags: polygon.flags,
            beforeTransval: polygon.transval,
            afterFlags,
            afterTransval,
          }
        }),
      ),
      map,
    )

    if (command !== undefined) {
      runStep(command)
    }

    return
  }

  const command = commandOf(
    createSetFlagsRecord(
      polygons.map(({ index, polygon }) => {
        return {
          index,
          before: polygon.flags,
          after: flagsWithBit(polygon.flags, flag.bit, on),
        }
      }),
    ),
    map,
  )

  if (command !== undefined) {
    runStep(command)
  }
}

/**
 * Sets the blend mode of the selected faces.
 *
 * @param event The change of the select.
 */
function onChangeBlend(event: Event): void {
  const map = levelStore.map.value
  const polygons = selectedPolygons.value
  const { value } = event.target as HTMLSelectElement

  if (map === undefined || polygons.length === 0 || !isBlendMode(value)) {
    return
  }

  const blend = BLEND_VALUES[value]
  const command = commandOf(
    createSetBlendRecord(
      polygons.map(({ index, polygon }) => {
        return {
          index,
          beforeFlags: polygon.flags,
          beforeTransval: polygon.transval,
          afterFlags: flagsOfBlend(polygon.flags, value),
          afterTransval: blend.transval,
        }
      }),
    ),
    map,
  )

  if (command !== undefined) {
    runStep(command)
  }
}

/**
 * The two selected faces and whether they can become a quad.
 */
const mergeResult = computed<
  { readonly indices: readonly [number, number]; readonly result: MergeTrianglesResult } | undefined
>(() => {
  const polygons = selectedPolygons.value

  if (polygons.length !== 2) {
    return undefined
  }

  const [first, second] = polygons

  if (first === undefined || second === undefined) {
    return undefined
  }

  return {
    indices: [first.index, second.index],
    result: mergeTrianglesOf(first.polygon, second.polygon),
  }
})

/**
 * The text under the merge button: what the two selected faces are, or why they can not be merged.
 */
const mergeHint = computed<string>(() => {
  if (selectedPolygons.value.length !== 2) {
    return t('faceFlag.selectTwo')
  }

  const merge = mergeResult.value

  if (merge === undefined) {
    return t('faceFlag.selectTwo')
  }

  if ('reason' in merge.result) {
    return merge.result.reason
  }

  return t('faceFlag.mergeSuccess')
})

/**
 * Whether the merge button can run.
 */
const canMerge = computed<boolean>(() => {
  const merge = mergeResult.value

  return merge !== undefined && 'polygon' in merge.result
})

/**
 * Merges the two selected triangles into one quad and selects it.
 */
function mergeSelected(): void {
  const map = levelStore.map.value
  const merge = mergeResult.value

  if (map === undefined || merge === undefined || !('polygon' in merge.result)) {
    return
  }

  const command = commandOf(createMergeTrianglesRecord(merge.indices, merge.result.polygon), map)

  if (command === undefined) {
    return
  }

  runStep(command)
  selectionStore.selectFaces([Math.min(...merge.indices)], 'replace')
}
</script>

<template>
  <div class="FaceFlagMapperWidget">
    <WidgetHeading :label="props.label" />

    <div class="content">
      <div class="appearance">
        <label class="blend">
          <span>{{ t('faceFlag.blend') }}</span>
          <select
            :value="blendState"
            :disabled="selectedPolygons.length === 0"
            :aria-label="t('faceFlag.blendMode')"
            @change="onChangeBlend"
          >
            <option v-if="blendState === 'mixed'" value="mixed">{{ t('faceFlag.mixed') }}</option>
            <option v-for="mode in POLYGON_BLEND_MODES" :key="mode" :value="mode">{{ mode }}</option>
          </select>
        </label>

        <div class="flags">
          <label v-for="flag in FACE_FLAGS" :key="flag.label" class="flag">
            <input
              type="checkbox"
              :checked="flagStateOf(flag.bit) === 'on'"
              :indeterminate.prop="flagStateOf(flag.bit) === 'mixed'"
              :disabled="selectedPolygons.length === 0"
              :aria-label="flag.label"
              @change="toggleFlag(flag)"
            />
            <span>{{ flag.label }}</span>
          </label>
        </div>
      </div>

      <div class="merge">
        <button class="merge-button" type="button" :disabled="!canMerge" @click="mergeSelected">
          {{ t('faceFlag.merge') }}
        </button>
        <p class="merge-hint">{{ mergeHint }}</p>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use '../../../palette' as *;

.FaceFlagMapperWidget {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 0 8px 8px;
  overflow: hidden;
}

.content {
  display: grid;
  gap: 10px;
  align-content: start;
  flex: 1;
  min-height: 0;
  padding-right: 6px;
  overflow: auto;
}

.appearance {
  display: grid;
  gap: 6px;
}

.blend {
  display: flex;
  align-items: center;
  gap: 6px;
  color: $text;
  font-size: 12px;

  select {
    min-width: 110px;
    color: $text;
    font: inherit;
    background: $surface-widget;
    border: 1px solid $border;
    border-radius: 4px;
  }
}

.flags {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
  gap: 2px 8px;
}

.flag {
  display: flex;
  align-items: center;
  gap: 4px;
  color: $text;
  font-size: 11px;
  cursor: pointer;

  input {
    margin: 0;
  }
}

.merge {
  display: grid;
  gap: 4px;
  padding-top: 8px;
  border-top: 1px solid $border;
}

.merge-button {
  width: 100%;
  padding: 4px 8px;
  color: $text-strong;
  font: inherit;
  background: $surface-raised;
  border: 1px solid $border-strong;
  border-radius: 4px;
  cursor: pointer;

  &:hover:not(:disabled) {
    background: $surface-float;
    border-color: $interactive;
  }

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
}

.merge-hint {
  margin: 0;
  color: $text-muted;
  font-size: 11px;
}
</style>
