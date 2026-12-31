import type { MessageKey } from './en.ts'

/**
 * The Hungarian messages of the interface.
 *
 * @remarks
 * This is the sample slice of the first Hungarian round (TODO 564); the rest of the interface gets its Hungarian text
 * there. A key this catalog does not have falls back to the English catalog.
 */
const messages = {
  'app.title': 'Arx Fatalis Szerkesztő',
  'header.sourceTooltip': 'A projekt megnyitása a GitHubon',
  'header.supportLabel': 'A projekt támogatása a GitHub Sponsorson',
  'language.label': 'Nyelv',
} satisfies Partial<Record<MessageKey, string>>

export default messages
