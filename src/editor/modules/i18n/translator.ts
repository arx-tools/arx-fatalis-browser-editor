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
