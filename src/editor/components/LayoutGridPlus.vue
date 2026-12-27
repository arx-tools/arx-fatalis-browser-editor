<script setup lang="ts">
/**
 * Lucide's `layout-grid-plus` icon.
 *
 * @remarks
 * The installed `lucide-vue-next` predates the icon (Lucide 1.73.0 added it), so the small widget-list button keeps the
 * shape it asks for without a package upgrade.
 */
withDefaults(
  defineProps<{
    readonly size?: number
  }>(),
  {
    size: 24,
  },
)
</script>

<template>
  <svg
    :width="size"
    :height="size"
    class="lucide lucide-layout-grid-plus"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    <path d="M15 18h6" />
    <path d="M18 15v6" />
    <rect x="14" y="3" width="7" height="7" rx="1" />
    <rect x="3" y="14" width="7" height="7" rx="1" />
    <rect x="3" y="3" width="7" height="7" rx="1" />
  </svg>
</template>
