<script setup lang="ts">
/**
 * The marks of the whitespace of a source: a dot for every space and an arrow for every tab.
 *
 * @remarks
 * The layer stands under the text of an editor with the same font and the same padding, so a mark is under the
 * character it marks. The text of the layer has one character for every column of the source (a blank for the words),
 * which the module of the marks builds ({@link ../../../modules/editorText/marks.ts}); the host owns the color and the
 * font, because the two editors are set in a font of their own.
 *
 * The box of the layer stays on the field, and only its text moves under the scroll of the field: a layer that moved
 * its own box would slip out of the field, which does not clip.
 */
withDefaults(
  defineProps<{
    /**
     * The text of the layer, one row for every line of the source.
     *
     * @remarks
     * An empty text draws no marks: the switch of a host takes the layer off without unmounting it.
     */
    readonly text: string
    /**
     * The transform of the text of the layer, when the field it marks scrolls.
     */
    readonly transform?: string
  }>(),
  {
    transform: undefined,
  },
)
</script>

<template>
  <pre class="whitespaceLayer" aria-hidden="true"><span
    class="whitespaceLayer-content"
    :style="{ transform }"
  >{{ text }}</span></pre>
</template>

<style scoped lang="scss">
// the layer is an overlay of the field: the text of the field stands over it, and its marks fill the box of the field
.whitespaceLayer {
  position: absolute;
  inset: 0;
  // the padding of the field, so a mark stands under the character it marks (the host sets the same padding on the field)
  padding: var(--code-padding, 0);
  margin: 0;
  overflow: hidden;
  white-space: pre;
  pointer-events: none;
  user-select: none;
}

// the text of the marks: the box of the layer stays on the field, and this text moves under its scroll
.whitespaceLayer-content {
  display: block;
  white-space: pre;
}
</style>
