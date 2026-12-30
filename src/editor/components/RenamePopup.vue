<script setup lang="ts">
import { computed, onMounted, ref, useTemplateRef } from 'vue'
import { Check, X } from 'lucide-vue-next'
import { t, tp } from '../modules/i18n/i18n.ts'
import type { RenamePopupRequest } from './renamePopup.ts'
import RowActionButton from './RowActionButton.vue'

/**
 * The input of a rename: the box of the name the author pressed `F2` on, with the new name and the keys of it.
 *
 * @remarks
 * The input stands in the body of the page, at the name of the source or of the script, and the scrim behind it closes
 * it on a click outside of it. The request owns the name, the places and the `apply` of the host; the box owns the
 * typing, the validation and the focus, so the `.rooms` editor and the script editor show the same rename.
 */
const props = defineProps<{
  /**
   * The name the input edits, with the places of it.
   */
  readonly request: RenamePopupRequest
  /**
   * The id of the input, so the label of it points at the field.
   */
  readonly inputId: string
}>()

const emit = defineEmits<{
  close: []
}>()

/**
 * The new name, the way the author types it.
 */
const value = ref(props.request.name)

/**
 * The input, so it takes the keyboard when the rename opens.
 */
const input = useTemplateRef<HTMLInputElement>('input')

/**
 * The left side of the box, kept inside the screen.
 */
const left = computed<number>(() => {
  return Math.max(8, Math.min(props.request.left, window.innerWidth - 288))
})

/**
 * The top side of the box, kept inside the screen.
 */
const top = computed<number>(() => {
  return Math.max(8, Math.min(props.request.top + 6, window.innerHeight - 104))
})

/**
 * Whether the new name can be written.
 *
 * @remarks
 * The same name is not a rename, and a name with a separator of the language would end it at the wrong place. The
 * input of it waits for another one.
 */
const canRename = computed<boolean>(() => {
  const next = value.value.trim()

  if (next === '' || next === props.request.name) {
    return false
  }

  return !props.request.invalidPattern.test(next)
})

/**
 * Writes the new name into every place of the source the author asks for.
 */
function applyRename(): void {
  if (!canRename.value) {
    return
  }

  props.request.apply(value.value.trim())
  emit('close')
}

onMounted(() => {
  input.value?.focus()
  input.value?.select()
})
</script>

<template>
  <div class="rename-scrim" @mousedown.self="emit('close')" />
  <div class="rename-popup" :style="{ top: `${top}px`, left: `${left}px` }" @mousedown.stop>
    <label class="rename-label" :for="inputId">
      {{ t('rename.label') }} <code>{{ request.label }}</code> {{ t('rename.in') }} {{ request.count }}
      {{ tp('rename.places', request.count) }}
    </label>
    <div class="rename-row">
      <input
        :id="inputId"
        ref="input"
        v-model="value"
        class="rename-input"
        :aria-invalid="!canRename"
        spellcheck="false"
        autocomplete="off"
        @keydown.enter.prevent="applyRename"
        @keydown.esc.stop.prevent="emit('close')"
      />
      <RowActionButton :label="t('rename.apply')" :disabled="!canRename" @click="applyRename">
        <Check :size="14" />
      </RowActionButton>
      <RowActionButton :label="t('rename.cancel')" @click="emit('close')">
        <X :size="14" />
      </RowActionButton>
    </div>
    <p class="rename-hint">{{ t('rename.hint') }}</p>
  </div>
</template>

<style scoped lang="scss">
@use '../palette' as *;

.rename-scrim {
  position: fixed;
  inset: 0;
  z-index: 1001;
}

.rename-popup {
  position: fixed;
  z-index: 1002;
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 272px;
  padding: 8px 10px;
  color: $text;
  background: $surface-float;
  border: 1px solid $border-dark;
  border-radius: 3px;
  box-shadow: 0 4px 12px rgba($ink, 0.4);
  font-size: 11px;
  line-height: 1.4;
}

.rename-label {
  color: $text-muted;

  code {
    color: $text;
    font-family: monospace;
  }
}

.rename-row {
  display: flex;
  align-items: center;
  gap: 4px;
}

.rename-input {
  box-sizing: border-box;
  flex: 1;
  min-width: 0;
  padding: 3px 6px;
  color: $text;
  background: $surface-app;
  border: 1px solid $border-dark;
  border-radius: 2px;
  font-family: monospace;
  font-size: 12px;
  outline: none;

  &:focus {
    border-color: $accent;
  }

  &[aria-invalid='true'] {
    border-color: $diagnostic-warning;
  }
}

.rename-hint {
  margin: 0;
  color: $text-muted;
  font-size: 10px;
}
</style>
