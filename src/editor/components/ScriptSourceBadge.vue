<script setup lang="ts">
import { computed } from 'vue'

/**
 * The source of a script of the ASL dialog: the data directory of the game, or the zip of the level.
 *
 * @remarks
 * A badge of the header of a panel, beside its title: the author reads at once whether the script is one of the game
 * (`arx`, from the data directory) or one the level brought with it (`custom`, from its zip). The two have their own
 * colour, and the word is lower case, the way the kind of a file is written (2026-12-13, the owner).
 */
const props = defineProps<{
  /**
   * Where the script came from: the data directory of the game, or the zip of the level. A panel without a file has no
   * source, and the badge is not drawn.
   */
  readonly source?: 'arx' | 'custom'
}>()

/**
 * The sentence of the tooltip: which source the word stands for.
 */
const tooltip = computed(() => {
  if (props.source === 'arx') {
    return 'The script comes from the data directory of the game'
  }

  if (props.source === 'custom') {
    return 'The script comes from the zip of the level'
  }

  return undefined
})
</script>

<template>
  <span v-if="source !== undefined" class="ScriptSourceBadge" :class="`is-${source}`" v-tooltip="tooltip">
    {{ source }}
  </span>
</template>

<style scoped lang="scss">
@use '../palette' as *;

.ScriptSourceBadge {
  padding: 1px 7px;
  border-radius: 999px;
  font-family: inherit;
  font-size: 10px;
  font-weight: 600;
  line-height: 1.5;
  letter-spacing: 0.02em;
  text-transform: lowercase;
  user-select: none;

  // the script of the game: the data directory of the game is the green of the editor's own files
  &.is-arx {
    color: $ok;
    background: rgba($ok, 0.16);
  }

  // the script of the level: the zip carries its own files, in the colour of the accent
  &.is-custom {
    color: $accent;
    background: rgba($accent, 0.16);
  }
}
</style>
