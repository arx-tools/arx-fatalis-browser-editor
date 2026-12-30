/**
 * The English messages of the editor interface: the source catalog and the fallback of every other language.
 */
const messages = {
  'app.title': 'Arx Fatalis Browser Editor',
  'header.sourceLabel': 'The source of the editor on GitHub',
  'header.sourceTooltip': 'Visit the project on GitHub',
  'header.supportLabel': 'Support the project on GitHub Sponsors',
  'header.supportText': "Don't hate, donate!",
  'language.label': 'Language',
} as const

/**
 * The keys of the messages of the interface.
 */
export type MessageKey = keyof typeof messages

export default messages
