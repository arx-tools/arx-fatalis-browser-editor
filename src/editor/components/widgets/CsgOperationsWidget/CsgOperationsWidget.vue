<script setup lang="ts">
import { computed, shallowRef, watch, type Component } from 'vue'
import { ArrowLeftRight, Blend, SquaresExclude, SquaresIntersect, SquaresSubtract } from 'lucide-vue-next'
import { t, tp } from '../../../modules/i18n/i18n.ts'
import type { CsgOperation } from '../../../../generator/csg/csg.ts'
import { levelRevision } from '../../../modules/level/edit/editing.ts'
import { applyCsgOf, csgPairErrorOf, csgVolumeOfFaces, type CsgVolume } from '../../../modules/level/edit/csgEdit.ts'
import { levelStore } from '../../../modules/level/edit/levelStore.ts'
import { selectionStore } from '../../../modules/selection/selectionStore.ts'

/**
 * One operation of the CSG widget: what it does, what it is called, and the icon of its button.
 */
type CsgOperationButton = {
  readonly operation: CsgOperation
  readonly label: string
  readonly tooltip: string
  readonly icon: Component
}

/**
 * The four operations of the widget, in the order of the Inkscape path menu the owner showed.
 */
const operations = computed<readonly CsgOperationButton[]>(() => {
  return [
    {
      operation: 'union',
      label: t('csg.union'),
      tooltip: t('csg.unionTooltip'),
      icon: Blend,
    },
    {
      operation: 'subtract',
      label: t('csg.difference'),
      tooltip: t('csg.differenceTooltip'),
      icon: SquaresSubtract,
    },
    {
      operation: 'intersect',
      label: t('csg.intersection'),
      tooltip: t('csg.intersectionTooltip'),
      icon: SquaresIntersect,
    },
    {
      operation: 'exclusion',
      label: t('csg.exclusion'),
      tooltip: t('csg.exclusionTooltip'),
      icon: SquaresExclude,
    },
  ]
})

/**
 * The two captured volumes of the widget.
 *
 * @remarks
 * A slot holds only a volume the CSG can work with: the capture checks the selected faces before it fills the slot. An
 * open selection is refused with the reason, so the two slots are always two closed solids and the buttons of the
 * operations only need to wait for both of them.
 */
const volumeA = shallowRef<CsgVolume | undefined>(undefined)
const volumeB = shallowRef<CsgVolume | undefined>(undefined)

/**
 * The last error of a capture or of an operation, shown under the buttons.
 */
const message = shallowRef<string | undefined>(undefined)

/**
 * Whether both volumes are set, so the operations and the swap can run.
 */
const canApply = computed(() => {
  return volumeA.value !== undefined && volumeB.value !== undefined
})

/**
 * Reads the status line of a slot.
 *
 * @param volume The captured volume, or `undefined` when the slot is empty.
 *
 * @returns The text the slot shows.
 */
function volumeLabelOf(volume: CsgVolume | undefined): string {
  if (volume === undefined) {
    return t('csg.noVolume')
  }

  return tp('csg.closed', volume.faceCount)
}

/**
 * The text of the first slot: no volume, or the closed volume's face count.
 */
const labelA = computed(() => {
  return volumeLabelOf(volumeA.value)
})

/**
 * The text of the second slot.
 */
const labelB = computed(() => {
  return volumeLabelOf(volumeB.value)
})

/**
 * Captures the selected faces as one of the two volumes.
 *
 * @remarks
 * The volume is read before the slot changes: a selection that is not a closed solid, or that does not fit beside the
 * other volume, leaves the slot as it was and says why. The two volumes have to look the same way and may not share a
 * face; both checks are here and again in the step of the operation.
 *
 * @param slot Which side of the operation the captured volume takes.
 */
function capture(slot: 'a' | 'b'): void {
  const map = levelStore.map.value

  if (map === undefined) {
    message.value = t('csg.openLevelFirst')

    return
  }

  const selected = csgVolumeOfFaces(map, [...selectionStore.faces.value])

  if (!selected.ok) {
    message.value = selected.error

    return
  }

  let other = volumeA.value

  if (slot === 'b') {
    other = volumeB.value
  }

  if (other !== undefined) {
    let pairError: string | undefined

    if (slot === 'a') {
      pairError = csgPairErrorOf(selected.volume, other)
    } else {
      pairError = csgPairErrorOf(other, selected.volume)
    }

    if (pairError !== undefined) {
      message.value = pairError

      return
    }
  }

  if (slot === 'a') {
    volumeA.value = selected.volume
  } else {
    volumeB.value = selected.volume
  }

  message.value = undefined
}

/**
 * Swaps the two volumes: the difference and the exclusion read the slots in order.
 */
function swap(): void {
  const first = volumeA.value

  volumeA.value = volumeB.value
  volumeB.value = first
  message.value = undefined
}

/**
 * Runs one operation on the two captured volumes.
 *
 * @param operation The operation to run.
 */
function apply(operation: CsgOperation): void {
  const map = levelStore.map.value

  if (map === undefined || volumeA.value === undefined || volumeB.value === undefined) {
    return
  }

  const result = applyCsgOf(map, operation, volumeA.value.faces, volumeB.value.faces)

  if (!result.ok) {
    message.value = result.error

    return
  }

  volumeA.value = undefined
  volumeB.value = undefined
  message.value = undefined
  selectionStore.clearFaces()

  if (result.resultFaces.length > 0) {
    selectionStore.selectFaces(result.resultFaces, 'add')
  }
}

watch([levelRevision, levelStore.map], (): void => {
  volumeA.value = undefined
  volumeB.value = undefined
  message.value = undefined
})
</script>

<template>
  <div class="CsgOperationsWidget">
    <div class="slots">
      <div class="slot">
        <span class="letter" aria-hidden="true">{{ t('csg.volumeA') }}</span>
        <span class="state" :class="{ 'is-empty': volumeA === undefined }" data-slot="a">{{ labelA }}</span>
        <button
          class="set"
          type="button"
          :aria-label="t('csg.useFacesA')"
          v-tooltip="t('csg.useFacesA')"
          @click="capture('a')"
        >
          {{ t('csg.setA') }}
        </button>
      </div>

      <div class="slot">
        <span class="letter" aria-hidden="true">{{ t('csg.volumeB') }}</span>
        <span class="state" :class="{ 'is-empty': volumeB === undefined }" data-slot="b">{{ labelB }}</span>
        <button
          class="set"
          type="button"
          :aria-label="t('csg.useFacesB')"
          v-tooltip="t('csg.useFacesB')"
          @click="capture('b')"
        >
          {{ t('csg.setB') }}
        </button>
      </div>

      <button
        class="swap"
        type="button"
        :disabled="!canApply"
        :aria-label="t('csg.swapVolumes')"
        v-tooltip="t('csg.swapVolumes')"
        @click="swap"
      >
        <ArrowLeftRight :size="14" aria-hidden="true" />
        <span>{{ t('csg.swap') }}</span>
      </button>
    </div>

    <div class="operations" role="group" :aria-label="t('csg.operations')">
      <button
        v-for="item of operations"
        :key="item.operation"
        class="operation"
        type="button"
        :disabled="!canApply"
        :data-operation="item.operation"
        v-tooltip="item.tooltip"
        @click="apply(item.operation)"
      >
        <component :is="item.icon" :size="14" aria-hidden="true" />
        <span>{{ item.label }}</span>
      </button>
    </div>

    <p v-if="message !== undefined" class="message" role="alert">{{ message }}</p>
  </div>
</template>

<style scoped lang="scss">
@use '../../../palette' as *;

.CsgOperationsWidget {
  display: flex;
  flex-direction: column;
  gap: 6px;
  height: 100%;
  padding: 8px;
  overflow: auto;

  button {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 8px;
    color: $text-icon;
    font: inherit;
    background: $surface-panel;
    border: 1px solid $border;
    border-radius: 4px;
    cursor: pointer;

    &:hover:not(:disabled) {
      color: $text-strong;
      background: $surface-widget;
      border-color: $border-strong;
    }

    &:focus-visible {
      border-color: $interactive;
      outline: 1px solid $interactive;
    }

    &:disabled {
      opacity: 0.45;
      cursor: default;
    }
  }

  .slots {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto auto;
    align-items: center;
    gap: 4px 6px;

    .letter {
      color: $text-strong;
      font-weight: 600;
    }

    .slot {
      display: contents;
    }

    .state {
      overflow: hidden;
      color: $text-muted;
      text-overflow: ellipsis;
      white-space: nowrap;

      &.is-empty {
        color: $text-subtle;
      }
    }

    .swap {
      grid-row: 1 / span 2;
      grid-column: 4;
      justify-self: end;
    }
  }

  .operations {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 4px;

    .operation {
      justify-content: flex-start;
    }
  }

  .message {
    margin: 0;
    color: $danger-bright;
  }
}
</style>
