<script setup lang="ts">
/**
 * The mark of the game, traced from its logo.
 *
 * @remarks
 * The path is the outer contour of the 256 pixel logo and its triangular hole, scaled into the 24 unit box of the
 * editor's icons. The mark keeps the outline weight of the lucide icons and takes the color of the row (TODO 484).
 */
withDefaults(
  defineProps<{
    readonly size?: number
  }>(),
  {
    size: 14,
  },
)
</script>

<template>
  <svg
    class="ArxLogoIcon"
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.6"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path
      d="M3.29 2 L7.86 3.24 L7.86 9.33 L9.29 9.33 L9.29 3.24 L12.24 2.67 L20.71 11.9 L20.71 12.29 L19.38 12.29 L13.29 11.81 L12.33 12.48 L10.05 22 L9.29 12.48 L3.76 13.14 Z M12.43 6.76 L12.24 9.24 L14.71 9.24 Z"
    />
  </svg>
</template>

<style scoped lang="scss">
.ArxLogoIcon {
  flex: 0 0 auto;
}
</style>
