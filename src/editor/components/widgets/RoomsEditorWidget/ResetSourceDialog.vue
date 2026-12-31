<script setup lang="ts">
import { UndoDot } from 'lucide-vue-next'
import { t } from '../../../modules/i18n/i18n.ts'
import Button from '../../Button.vue'
import Modal from '../../Modal.vue'

/**
 * The dialog that asks before the source and the history of the level are reset.
 */
defineProps<{
  /**
   * What the reset goes back to.
   */
  readonly explanation: string
}>()

const emit = defineEmits<{
  close: []
  reset: []
}>()
</script>

<template>
  <Modal :title="t('roomsEditor.resetTitle')" @close="emit('close')">
    <div class="reset-dialog">
      <p>{{ explanation }}</p>
      <p>{{ t('roomsEditor.resetMessage') }}</p>
    </div>
    <template #actions>
      <Button :label="t('roomsEditor.resetTitle')" @click="emit('reset')">
        <UndoDot :size="14" />
      </Button>
    </template>
  </Modal>
</template>

<style scoped lang="scss">
@use '../../../palette' as *;

// the words of the dialog of the reset
.reset-dialog {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;

  p {
    margin: 0 0 8px;

    &:last-child {
      margin-bottom: 0;
      color: $diagnostic-warning;
    }
  }
}
</style>
