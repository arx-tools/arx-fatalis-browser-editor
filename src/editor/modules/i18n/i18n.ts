import { shallowRef } from 'vue'
import { DEFAULT_LOCALE, initialLocaleOf, isLocaleOf, type Locale } from './locale.ts'
import englishMessages, { type MessageKey } from './messages/en.ts'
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
const catalogLoaders: Record<Exclude<Locale, 'en'>, CatalogLoader> = {
  ru: async () => {
    return await import('./messages/ru.ts')
  },
  hu: async () => {
    return await import('./messages/hu.ts')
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
const fallbackMessages = shallowRef<MessageCatalog>(englishMessages)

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
 * The key of the chosen language in the browser storage.
 */
const LOCALE_STORAGE_KEY = 'locale'

/**
 * Reads the language stored in the browser, when the browser has one the editor knows.
 *
 * @returns The stored locale, or `undefined` when there is none.
 */
function storedLocaleInBrowserOf(): Locale | undefined {
  try {
    const raw = localStorage.getItem(LOCALE_STORAGE_KEY)

    if (raw !== null) {
      return storedLocaleOf(raw)
    }
  } catch {
    // a browser without a usable storage starts from its own language
  }

  return undefined
}

/**
 * Writes the chosen language into the browser storage.
 *
 * @param next The language to keep.
 */
function storeLocaleInBrowserOf(next: Locale): void {
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, JSON.stringify(next))
  } catch {
    // a browser without a usable storage keeps the language of the session
  }
}

/**
 * Reads the catalog of a language, from the cache or from its own chunk.
 *
 * @param next The language of the catalog.
 *
 * @returns The messages of the language.
 */
async function catalogOf(next: Locale): Promise<MessageCatalog> {
  if (next === 'en') {
    return englishMessages
  }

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

  // the tab carries the version too; the header keeps the brand title alone
  if (typeof EDITOR_INFO !== 'undefined') {
    document.title = `${document.title} v${EDITOR_INFO.version}`
  }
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
  const wanted = storedLocaleInBrowserOf() ?? initialLocaleOf()

  try {
    await activateOf(wanted)
  } catch {
    await activateOf(DEFAULT_LOCALE)
    storeLocaleInBrowserOf(DEFAULT_LOCALE)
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
    storeLocaleInBrowserOf(next)
  } catch {
    await activateOf(DEFAULT_LOCALE)
    storeLocaleInBrowserOf(DEFAULT_LOCALE)
  } finally {
    isLocaleLoading.value = false
  }
}
