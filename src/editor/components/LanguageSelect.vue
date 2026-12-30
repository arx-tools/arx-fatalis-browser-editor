<script setup lang="ts">
import { isLocaleOf, LOCALE_LABELS, LOCALES } from '../modules/i18n/locale.ts'
import { isLocaleLoading, locale, setLocale, t } from '../modules/i18n/i18n.ts'

/**
 * Switches the language of the interface.
 *
 * @remarks
 * The names are in their own language, the way a language list is read. The choice is stored by the i18n module, and
 * the selector waits while the bundle of the new language arrives (TODO 553).
 *
 * @param event The change of the select.
 */
function choose(event: Event): void {
  const { value } = event.target as HTMLSelectElement

  if (!isLocaleOf(value)) {
    return
  }

  setLocale(value).catch(() => {
    // the i18n module falls back to English when the bundle can not be read
  })
}
</script>

<template>
  <select
    class="LanguageSelect"
    :value="locale"
    :aria-label="t('language.label')"
    :title="t('language.label')"
    :disabled="isLocaleLoading"
    @change="choose"
  >
    <option v-for="code in LOCALES" :key="code" :value="code">{{ LOCALE_LABELS[code] }}</option>
  </select>
</template>

<style scoped lang="scss">
@use '../palette' as *;

.LanguageSelect {
  height: 22px;
  padding: 0 4px;
  color: $text;
  font: inherit;
  font-size: 12px;
  background: $surface-panel;
  border: 1px solid $border;
  border-radius: 4px;
  cursor: pointer;

  &:disabled {
    color: $text-subtle;
    cursor: default;
  }
}
</style>
