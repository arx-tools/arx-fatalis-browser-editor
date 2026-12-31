<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'
import flagEn from 'flag-icons/flags/4x3/us.svg'
import flagHu from 'flag-icons/flags/4x3/hu.svg'
import flagRu from 'flag-icons/flags/4x3/ru.svg'
import { LOCALE_LABELS, LOCALES, type Locale } from '../modules/i18n/locale.ts'
import { isLocaleLoading, locale, setLocale, t } from '../modules/i18n/i18n.ts'

/**
 * The flags of the languages the editor speaks.
 *
 * @remarks
 * English uses the flag of the United States, because the editor's source language is American English. The flags of
 * the later languages (German, Spanish, French) join this map with one more import and one more case.
 */
const FLAGS: Readonly<Record<Locale, string>> = {
  en: flagEn,
  ru: flagRu,
  hu: flagHu,
}

const root = useTemplateRef<HTMLDivElement>('root')

/**
 * Whether the list of the languages is open.
 */
const isOpen = ref(false)

/**
 * Closes the list while the pointer is outside of it.
 *
 * @param event The press of the window.
 */
function closeOnOutsidePointer(event: PointerEvent): void {
  const { target } = event

  if (target instanceof Node && root.value?.contains(target) !== true) {
    isOpen.value = false
  }
}

/**
 * Switches the language of the interface and closes the list.
 *
 * @param code The chosen language.
 */
function choose(code: Locale): void {
  isOpen.value = false

  if (code === locale.value) {
    return
  }

  setLocale(code).catch(() => {
    // the i18n module falls back to English when the bundle can not be read
  })
}

onMounted(() => {
  document.addEventListener('pointerdown', closeOnOutsidePointer)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', closeOnOutsidePointer)
})
</script>

<template>
  <div ref="root" class="LanguageSelect" @keydown.esc="isOpen = false">
    <button
      class="trigger"
      type="button"
      :disabled="isLocaleLoading"
      :aria-label="`${t('language.label')}: ${LOCALE_LABELS[locale]}`"
      :title="`${t('language.label')}: ${LOCALE_LABELS[locale]}`"
      aria-haspopup="listbox"
      :aria-expanded="isOpen"
      @click="isOpen = !isOpen"
    >
      <img class="flag" :src="FLAGS[locale]" alt="" aria-hidden="true" />
    </button>

    <div v-if="isOpen" class="menu" role="listbox" :aria-label="t('language.label')">
      <button
        v-for="code in LOCALES"
        :key="code"
        class="option"
        type="button"
        role="option"
        :aria-selected="code === locale"
        :disabled="isLocaleLoading"
        @click="choose(code)"
      >
        <img class="flag" :src="FLAGS[code]" alt="" aria-hidden="true" />
        <span class="option-name">{{ LOCALE_LABELS[code] }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use '../palette' as *;

.LanguageSelect {
  position: relative;
  align-self: center;
  flex: none;

  .trigger,
  .option {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: $text;
    font: inherit;
    font-size: 12px;
  }

  .trigger {
    height: 22px;
    padding: 0 3px 0 4px;
    background: $surface-panel;
    border: 1px solid $border;
    border-radius: 4px;
    cursor: pointer;

    &:disabled {
      color: $text-subtle;
      cursor: default;
    }
  }

  .flag {
    width: 18px;
    height: 12px;
    flex: none;
    object-fit: cover;
    border-radius: 1px;
    box-shadow: 0 0 0 1px rgba($ink, 0.18);
  }

  // the list hangs from the trigger and floats over the header and the editor
  .menu {
    position: absolute;
    z-index: 100;
    top: calc(100% + 4px);
    left: 0;
    display: flex;
    flex-direction: column;
    min-width: 100%;
    padding: 3px;
    background: $surface-float;
    border: 1px solid $border-strong;
    border-radius: 4px;
    box-shadow: 0 4px 12px rgba($ink, 0.35);
  }

  .option {
    width: 100%;
    padding: 4px 6px;
    text-align: left;
    background: transparent;
    border: 0;
    border-radius: 3px;
    cursor: pointer;

    &:hover:not(:disabled) {
      background: $surface-raised;
    }

    &[aria-selected='true'] {
      color: $text-strong;
      background: rgba($accent, 0.12);
    }

    &:disabled {
      color: $text-subtle;
      cursor: default;
    }
  }

  .option-name {
    white-space: nowrap;
  }
}
</style>
