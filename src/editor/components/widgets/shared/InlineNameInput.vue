<script setup lang="ts">
import { onMounted, useTemplateRef } from 'vue'
import { Check, X } from 'lucide-vue-next'
import RowActionButton from '../../RowActionButton.vue'
import { t } from '../../../modules/i18n/i18n.ts'

/**
 * The field of a rename in a row: the name, the field and the keys of it.
 *
 * @remarks
 * The group inspector and the room inspector rename a row in the row itself. The field owns the focus and the selection
 * of the whole name, so a double click and a typing is a rename: the author does not have to clear the old name first.
 */
const props = defineProps<{
  /**
   * The text of the field.
   */
  readonly modelValue: string
  /**
   * The text of the field when it is empty.
   */
  readonly placeholder: string
  /**
   * The name of the field, for the screen reader.
   */
  readonly label: string
  /**
   * The id of the field, when a label or a test points at it.
   */
  readonly inputId?: string
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
  commit: []
  cancel: []
}>()

/**
 * The field, so it takes the focus when the rename opens.
 */
const input = useTemplateRef<HTMLInputElement>('input')

/**
 * Reads the text of the field.
 *
 * @param event The input of the field.
 */
function onInput(event: Event): void {
  emit('update:modelValue', (event.target as HTMLInputElement).value)
}

onMounted(() => {
  input.value?.focus()
  input.value?.select()
})
</script>

<template>
  <span class="InlineNameInput" @pointerdown.stop @click.stop @dblclick.stop>
    <input
      :id="props.inputId"
      ref="input"
      :value="props.modelValue"
      class="rename"
      type="text"
      :placeholder="props.placeholder"
      :aria-label="props.label"
      data-inline-rename
      @input="onInput"
      @click.stop
      @dblclick.stop
      @keydown.enter="emit('commit')"
      @keydown.esc.stop="emit('cancel')"
      @blur="emit('commit')"
    />
    <RowActionButton :label="t('rename.apply')" @mousedown.prevent @click.stop="emit('commit')">
      <Check :size="14" />
    </RowActionButton>
    <RowActionButton :label="t('rename.cancel')" @mousedown.prevent @click.stop="emit('cancel')">
      <X :size="14" />
    </RowActionButton>
    <span class="hint">{{ t('rename.hint') }}</span>
  </span>
</template>

<style scoped lang="scss">
@use '../../../palette' as *;

.InlineNameInput {
  position: absolute;
  z-index: 10;
  top: 0;
  right: 0;
  left: 0;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px;
  min-width: 0;
  padding: 3px 4px;
  background: $surface-float;
  border: 1px solid $border-dark;
  border-radius: 4px;
  box-shadow: 0 4px 12px rgba($ink, 0.4);
}

// the field of a row being renamed: the row sets the rest of the line, and the click on the field stays in it
.rename {
  flex: 1;
  min-width: 0;
  height: 20px;
  padding: 0 4px;
  color: $text;
  font: inherit;
  background: $surface-panel;
  border: 1px solid $border;
  border-radius: 3px;

  &:focus {
    border-color: $interactive;
    outline: 1px solid $interactive;
  }
}

.hint {
  flex-basis: 100%;
  color: $text-subtle;
  font-size: 10px;
  line-height: 1.2;
}
</style>
