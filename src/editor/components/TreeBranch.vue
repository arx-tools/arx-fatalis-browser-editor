<script setup lang="ts">
/**
 * The branch of a tree row: a vertical stem and the short arm that turns into the label.
 *
 * @remarks
 * The keyboard help drew the children of a switch this way, and the Global Lighting Controls now draws the rows under
 * the L eye the same way. The stem runs through the rows and closes on the middle of the last child's row, so the last
 * arm ends the line. The component is only the visual; the row provides the label and the control.
 */
withDefaults(
  defineProps<{
    /**
     * Whether this row is the last child at its depth: the stem closes at the height of the arm.
     */
    readonly last?: boolean
    /**
     * Whether the arm turns toward the label. The stem-only branch carries a deeper line through the siblings of a
     * nested child.
     */
    readonly arm?: boolean
    /**
     * Which side of the stem the arm turns to: the keyboard help puts it after the label (left), the settings trees
     * put it before the label (right).
     */
    readonly armSide?: 'left' | 'right'
  }>(),
  {
    last: false,
    arm: true,
    armSide: 'left',
  },
)
</script>

<template>
  <span
    class="TreeBranch"
    :class="{ 'is-last-child': last, 'has-no-arm': !arm, 'is-arm-right': armSide === 'right' }"
    aria-hidden="true"
  ></span>
</template>

<style scoped lang="scss">
@use '../palette' as *;

.TreeBranch {
  position: relative;
  flex: none;
  align-self: stretch;
  width: 14px;
  margin-right: 4px;

  &::before {
    content: '';
    position: absolute;
    top: -4px;
    bottom: -4px;
    left: 50%;
    border-left: 1px solid $border-strong;
  }

  &::after {
    content: '';
    position: absolute;
    top: 50%;
    left: 0;
    width: 50%;
    border-bottom: 1px solid $border-strong;
  }

  &.is-last-child::before {
    bottom: 50%;
  }

  &.is-arm-right::after {
    left: 50%;
  }

  &.has-no-arm::after {
    display: none;
  }
}
</style>
