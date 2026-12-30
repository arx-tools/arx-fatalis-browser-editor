import type { MessageKey } from './messages/en.ts'

/**
 * The messages of one language: every key is optional, so a missing one falls back to English.
 */
export type MessageCatalog = Partial<Record<MessageKey, string>>

/**
 * The values an interpolation can read.
 */
export type MessageParams = Readonly<Record<string, string | number>>

/**
 * The base key of a plural message: the English catalog has `<base>.one` and `<base>.other`.
 */
export type PluralBaseKey = {
  [Key in MessageKey]: Key extends `${infer Base}.other` ? Base : never
}[MessageKey]

/**
 * Writes the parameters into a message template.
 *
 * @remarks
 * A hole is `{name}`. A hole with no value stays as it is, so a missing parameter shows itself in the text instead of
 * disappearing.
 *
 * @param template The message with the holes.
 * @param params The values of the holes.
 *
 * @returns The message with the holes filled.
 */
export function interpolateMessageOf(template: string, params: MessageParams = {}): string {
  return template.replaceAll(/\{(?<name>\w+)\}/gu, (hole, name: string) => {
    const value = params[name]

    if (value === undefined) {
      return hole
    }

    return `${value}`
  })
}

/**
 * Reads a message from a catalog, with English as the fallback of every missing key.
 *
 * @param active The catalog of the chosen language.
 * @param fallback The English catalog, the fallback of every language.
 * @param key The key of the message.
 * @param params The values of the holes.
 *
 * @returns The translated message, or the key itself when neither catalog has it.
 */
export function translateOf(
  active: MessageCatalog,
  fallback: MessageCatalog,
  key: MessageKey,
  params: MessageParams = {},
): string {
  const template = active[key] ?? fallback[key] ?? key

  return interpolateMessageOf(template, params)
}

/**
 * Reads the template of a plural message, choosing the form of the language.
 *
 * @remarks
 * The plural form comes from `Intl.PluralRules`: English has `one` and `other`, Russian adds `few` and `many`. A
 * language that has no form for the count takes its own `other`, and a language without the message falls back to the
 * English form of the same count.
 *
 * @param active The catalog of the chosen language.
 * @param fallback The English catalog, the fallback of every language.
 * @param options The locale, the key, the count and the other values of the holes.
 * @param options.locale The language whose plural rules choose the form.
 * @param options.base The base key, like `rename.places`.
 * @param options.count The number the sentence counts.
 * @param options.params The other values of the holes.
 *
 * @returns The translated plural message.
 */
export function translatePluralOf(
  active: MessageCatalog,
  fallback: MessageCatalog,
  options: {
    readonly locale: string
    readonly base: PluralBaseKey
    readonly count: number
    readonly params?: MessageParams | undefined
  },
): string {
  const { locale, base, count, params = {} } = options
  const activeMessages = active as Readonly<Record<string, string | undefined>>
  const fallbackMessages = fallback as Readonly<Record<string, string | undefined>>
  const rule = new Intl.PluralRules(locale).select(count)
  const englishRule = new Intl.PluralRules('en').select(count)
  const template =
    activeMessages[`${base}.${rule}`] ??
    activeMessages[`${base}.other`] ??
    fallbackMessages[`${base}.${englishRule}`] ??
    fallbackMessages[`${base}.other`] ??
    base

  return interpolateMessageOf(template, { ...params, count })
}
