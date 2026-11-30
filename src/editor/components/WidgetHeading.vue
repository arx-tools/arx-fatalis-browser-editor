<script setup lang="ts">
/**
 * The title of an info widget.
 *
 * @remarks
 * The dock hides its own tab bar in the editor, so the title of the block has to be inside the widget: an
 * info widget (`WidgetDefinition.group === 'info'`) says its name here. The text is the label of the
 * definition, which the shell passes to the component as the `label` prop.
 *
 * A widget that owns a switch puts it in the `actions` slot: the button sits on the right of the title, in the
 * same line, so it belongs to the heading and not to the list under it.
 *
 * A widget that edits one thing names it in the `selection` prop: the name sits in the middle of the line, in
 * normal weight, between the title and the actions (2026-11-30, the owner). The widgets that show a selection
 * used to say it in their own way, under the title or in the body; the heading is now the one place of it. An
 * empty selection shows nothing: not a dash, and not a message like `no face`.
 */
import { computed } from 'vue'

const props = defineProps<{
  /**
   * The label of the widget, from the definition registry.
   */
  readonly label: string
  /**
   * The name of the selection the widget edits, or `undefined` when nothing is selected.
   *
   * @remarks
   * The name is a fact about the selection, not a sentence: the widget says what to do with an empty selection
   * in its body (the hint of the uv mapper, the message of the light editor).
   */
  readonly selection?: string
}>()

/**
 * Whether the heading has a name to show in the middle.
 */
const hasSelection = computed<boolean>(() => {
  return props.selection !== undefined && props.selection !== ''
})
</script>

<template>
  <div class="WidgetHeading" :class="{ 'has-selection': hasSelection }">
    <h2 class="title">{{ props.label }}</h2>
    <span v-if="hasSelection" class="selection">{{ props.selection }}</span>
    <div v-if="$slots.actions" class="actions">
      <slot name="actions"></slot>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use '../palette' as *;

.WidgetHeading {
  display: flex;
  align-items: center;
  gap: 6px;
  // the line of the heading is as tall as the action a widget may put in it (22px), so the title sits in the same place
  // with and without an action; the padding is the same above and below it, so the title sits in the middle of the line
  // the border draws (2026-11-22, the owner)
  min-height: 22px;
  margin: 0 0 6px;
  padding: 5px 6px;
  border-bottom: 1px solid $border-dark;
  color: $text-strong;
  font-size: 12px;
  font-weight: bold;

  .title {
    flex: 1;
    min-width: 0;
    margin: 0;
    font: inherit;
  }

  // the name sits in the middle of the line: the two `1fr` sides around it are equal, so the free space of the title and
  // of the actions does not push it off the middle (2026-11-30, the owner)
  &.has-selection {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, auto) minmax(0, 1fr);

    .title {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .actions {
      justify-self: end;
    }
  }

  // the name of the selection: normal weight, the same color as the title, and no room to push the line apart
  .selection {
    min-width: 0;
    overflow: hidden;
    color: $text-strong;
    font-weight: normal;
    text-align: center;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .actions {
    display: flex;
    flex: none;
    align-items: center;
    gap: 6px;
  }
}
</style>
