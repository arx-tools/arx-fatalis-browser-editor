import { shallowRef } from 'vue'
import { persistedRef } from '../persistedRef/persistedRef.ts'
import { DEFAULT_LOCALE, initialLocaleOf, isLocaleOf, type Locale } from './locale.ts'
import type { MessageKey } from './messages/en.ts'
import {
  translateOf,
  translatePluralOf,
  type MessageCatalog,
  type MessageParams,
  type PluralBaseKey,
} from './translator.ts'

/**
 * Loads the messages of a language, when the editor does not have them yet.
 */
type CatalogLoader = () => Promise<{ readonly default: MessageCatalog }>

/**
 * The messages of every language, as a chunk of their own.
 */
const catalogLoaders: Record<Locale, CatalogLoader> = {
  en: async () => {
    return await import('./messages/en.ts')
  },
  ru: async () => {
    return await import('./messages/ru.ts')
  },
}

/**
 * The catalogs already read, by language.
 */
const catalogs = new Map<Locale, MessageCatalog>()

/**
 * The language on the screen.
 */
export const locale = shallowRef<Locale>(DEFAULT_LOCALE)

/**
 * Whether a language bundle is on its way in.
 */
export const isLocaleLoading = shallowRef(false)

/**
 * The catalog of the language on the screen.
 */
const activeMessages = shallowRef<MessageCatalog>({})

/**
 * The English catalog: the fallback of every key the chosen language does not have.
 */
const fallbackMessages = shallowRef<MessageCatalog>({})

/**
 * Reads the stored language, when it is one the editor knows.
 *
 * @param raw The value of the storage.
 *
 * @returns The locale, or `undefined` when the storage has none the editor knows.
 */
function storedLocaleOf(raw: string): Locale | undefined {
  try {
    const value: unknown = JSON.parse(raw)

    if (isLocaleOf(value)) {
      return value
    }
  } catch {
    // a broken value of the storage falls back to the browser language
  }

  return undefined
}

/**
 * The chosen language, kept in the browser storage like the other settings of the editor.
 *
 * @remarks
 * Without a stored choice the browser language picks the starting language: Russian when the browser asks for it,
 * English when it asks for anything the editor has no bundle of. The user's choice wins after the first change.
 */
const preference = persistedRef<Locale>({
  key: 'locale',
  defaultValue: initialLocaleOf(),
  persistInLocalStorage: true,
  deserialize: storedLocaleOf,
})

/**
 * Reads the catalog of a language, from the cache or from its own chunk.
 *
 * @param next The language of the catalog.
 *
 * @returns The messages of the language.
 */
async function catalogOf(next: Locale): Promise<MessageCatalog> {
  const cached = catalogs.get(next)

  if (cached !== undefined) {
    return cached
  }

  const module = await catalogLoaders[next]()
  const catalog = module.default

  catalogs.set(next, catalog)

  return catalog
}

/**
 * Reads a message of the interface in the language on the screen.
 *
 * @param key The key of the message.
 * @param params The values of its holes, when it has any.
 *
 * @returns The translated message, with English as the fallback of a missing key.
 */
export function t(key: MessageKey, params: MessageParams = {}): string {
  return translateOf(activeMessages.value, fallbackMessages.value, key, params)
}

/**
 * Reads a plural message of the interface in the language on the screen.
 *
 * @param base The base key of the plural message, like `rename.places`.
 * @param count The number the sentence counts.
 * @param params The other values of its holes.
 *
 * @returns The plural form of the language, with English as the fallback.
 */
export function tp(base: PluralBaseKey, count: number, params: MessageParams = {}): string {
  return translatePluralOf(activeMessages.value, fallbackMessages.value, { locale: locale.value, base, count, params })
}

/**
 * Writes the language onto the document: its `lang` and its title follow the interface.
 *
 * @param next The language on the screen.
 */
function applyDocumentOf(next: Locale): void {
  if (typeof document === 'undefined') {
    return
  }

  document.documentElement.lang = next
  document.title = t('app.title')
}

/**
 * Reads the catalogs of a language and puts the language on the screen.
 *
 * @param next The language to show.
 */
async function activateOf(next: Locale): Promise<void> {
  const english = await catalogOf(DEFAULT_LOCALE)
  let active = english

  if (next !== DEFAULT_LOCALE) {
    active = await catalogOf(next)
  }

  fallbackMessages.value = english
  activeMessages.value = active
  locale.value = next
  applyDocumentOf(next)
}

/**
 * Loads the language of the first visit before the editor is mounted.
 *
 * @remarks
 * The bundles are chunks of their own: the editor only downloads the chosen language and the English fallback. This
 * is why the call happens before `createApp`, so the first frame does not show message keys while the catalog loads.
 */
export async function initializeI18n(): Promise<void> {
  const wanted = preference.value

  try {
    await activateOf(wanted)
  } catch {
    await activateOf(DEFAULT_LOCALE)
    preference.value = DEFAULT_LOCALE
  }
}

/**
 * Changes the language of the interface.
 *
 * @remarks
 * The language is stored only after its bundle arrived: a failed load leaves the previous language on the screen, and
 * the fallback of an English catalog is still there for the keys the new language does not have.
 *
 * @param next The language to show.
 */
export async function setLocale(next: Locale): Promise<void> {
  if (next === locale.value) {
    return
  }

  isLocaleLoading.value = true

  try {
    await activateOf(next)
    preference.value = next
  } catch {
    await activateOf(DEFAULT_LOCALE)
    preference.value = DEFAULT_LOCALE
  } finally {
    isLocaleLoading.value = false
  }
}
