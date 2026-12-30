<script setup lang="ts">
import { ChevronLeft, ChevronRight } from 'lucide-vue-next'
import { computed } from 'vue'
import { t } from '../modules/i18n/i18n.ts'
import { pageItemsOf } from '../modules/pager.ts'

const props = defineProps<{
  /**
   * The page on the screen, counted from one.
   */
  readonly page: number
  /**
   * How many pages the list has, at least one.
   */
  readonly pageCount: number
}>()

const emit = defineEmits<{
  /**
   * The page the user asked for.
   */
  go: [page: number]
}>()

/**
 * The places of the row: the pages around the current one, the ends, and the gaps between them.
 */
const items = computed(() => {
  return pageItemsOf(props.page, props.pageCount)
})

/**
 * Goes to a page of the row, when it is not the one on the screen.
 *
 * @param page The page to go to.
 */
function go(page: number): void {
  if (page < 1 || page > props.pageCount || page === props.page) {
    return
  }

  emit('go', page)
}

/**
 * The aria value of a page button, so the screen reader hears the page on the screen.
 *
 * @param page The page of the button.
 *
 * @returns `page` for the current page, nothing for the others.
 */
function ariaCurrentOf(page: number): 'page' | undefined {
  if (page === props.page) {
    return 'page'
  }

  return undefined
}
</script>

<template>
  <nav class="Pager" :aria-label="t('pager.label')">
    <button
      type="button"
      class="step"
      :aria-label="t('pager.previousPage')"
      :disabled="page <= 1"
      @click="go(page - 1)"
    >
      <ChevronLeft :size="14" aria-hidden="true" />
      {{ t('pager.back') }}
    </button>
    <template v-for="(item, index) in items" :key="index">
      <span v-if="item.kind === 'gap'" class="gap" aria-hidden="true">…</span>
      <button
        v-else
        type="button"
        :class="{ 'is-current': item.page === page }"
        :aria-current="ariaCurrentOf(item.page)"
        :aria-label="t('pager.page', { page: item.page })"
        @click="go(item.page)"
      >
        {{ item.page }}
      </button>
    </template>
    <button
      type="button"
      class="step"
      :aria-label="t('pager.nextPage')"
      :disabled="page >= pageCount"
      @click="go(page + 1)"
    >
      {{ t('pager.next') }}
      <ChevronRight :size="14" aria-hidden="true" />
    </button>
  </nav>
</template>

<style scoped lang="scss">
@use '../palette' as *;

// the row of the pages: the steps and the numbers are the buttons of the editor, and the page on the screen is the
// accent (2026-12-12, the owner)
.Pager {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  align-items: center;
  justify-content: center;
  // the row is a control: a drag over it must not select the words of the steps and the numbers
  user-select: none;

  button,
  .gap {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 26px;
    min-height: 24px;
    padding: 3px 7px;
    font-size: 11px;
    color: $text-icon;
    background: $surface-panel;
    border: 1px solid $border-dark;
    border-radius: 4px;
  }

  button {
    cursor: pointer;

    &:hover:not(:disabled) {
      color: $text-strong;
      border-color: $border;
    }

    &:focus-visible {
      outline: 1px solid $accent;
      outline-offset: 1px;
    }

    &:disabled {
      cursor: default;
      opacity: 0.4;
    }

    &.is-current {
      color: $surface-widget;
      background: $accent;
      border-color: $accent;
    }
  }

  .step {
    gap: 4px;
    padding: 3px 9px;
  }

  .gap {
    color: $text-muted;
    background: transparent;
    border-color: transparent;
  }
}
</style>
