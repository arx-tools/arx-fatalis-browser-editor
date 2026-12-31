/**
 * The languages the editor interface can speak.
 */
export const LOCALES = ['en', 'ru', 'hu'] as const

/**
 * The language of the interface.
 */
export type Locale = (typeof LOCALES)[number]

/**
 * The language the editor falls back to, and the one every message has a translation for.
 */
export const DEFAULT_LOCALE: Locale = 'en'

/**
 * The names of the languages in their own language, the way the selector shows them.
 */
export const LOCALE_LABELS: Readonly<Record<Locale, string>> = {
  en: 'English',
  ru: 'Русский',
  hu: 'Magyar',
}

/**
 * Tells whether a value is a language the editor knows.
 *
 * @param value The value to read.
 *
 * @returns True when the value is a supported locale code.
 */
export function isLocaleOf(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value)
}

/**
 * Reads the language of a browser language tag.
 *
 * @remarks
 * Only the base language matters: `ru-RU` and `ru` are the same language to the editor, and a language without a
 * bundle has no translation to show, so it falls through to the next tag or to English.
 *
 * @param tag The browser language tag, like `ru-RU`.
 *
 * @returns The supported language, or `undefined` when the tag names none.
 */
export function localeOfLanguageTagOf(tag: string): Locale | undefined {
  const [base] = tag.toLowerCase().split(/[-_]/u, 1)

  if (base !== undefined && isLocaleOf(base)) {
    return base
  }

  return undefined
}

/**
 * The languages the browser prefers, in the order it prefers them.
 *
 * @returns The browser language tags, or an empty list when there is no browser.
 */
function browserLanguagesOf(): readonly string[] {
  const { navigator } = globalThis

  if (navigator === undefined) {
    return []
  }

  if (navigator.languages.length > 0) {
    return navigator.languages
  }

  if (navigator.language !== '') {
    return [navigator.language]
  }

  return []
}

/**
 * The language the browser asks for, when the editor knows it.
 *
 * @param languages The browser language tags, in the order of preference.
 *
 * @returns The first supported language, or English when the browser asks for none of them.
 */
export function initialLocaleOf(languages: readonly string[] = browserLanguagesOf()): Locale {
  for (const tag of languages) {
    const locale = localeOfLanguageTagOf(tag)

    if (locale !== undefined) {
      return locale
    }
  }

  return DEFAULT_LOCALE
}
