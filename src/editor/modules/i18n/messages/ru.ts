import type { MessageKey } from './en.ts'

/**
 * The Russian messages of the interface.
 *
 * @remarks
 * This is the sample slice of the foundation (TODO 553); the rest of the interface gets its Russian text in TODO 555.
 * A key this catalog does not have falls back to the English catalog.
 */
const messages = {
  'app.title': 'Редактор Arx Fatalis',
  'header.sourceTooltip': 'Открыть проект на GitHub',
  'header.supportLabel': 'Поддержать проект на GitHub Sponsors',
  'header.supportText': 'Не ненавидь, поддержи!',
  'language.label': 'Язык',
} satisfies Partial<Record<MessageKey, string>>

export default messages
