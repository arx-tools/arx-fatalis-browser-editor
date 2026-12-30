import { readdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { DEFAULT_LOCALE, LOCALES } from '../src/editor/modules/i18n/locale.ts'

/**
 * The folder of the message catalogs.
 */
const messagesFolder = resolve(dirname(fileURLToPath(import.meta.url)), '../src/editor/modules/i18n/messages')

/**
 * Reads a message catalog.
 *
 * @param file The name of the catalog file under the messages folder.
 *
 * @returns The messages of the file.
 */
async function catalogOf(file: string): Promise<Record<string, string>> {
  const module = (await import(pathToFileURL(join(messagesFolder, file)).href)) as unknown as {
    readonly default: Record<string, string>
  }

  return module.default
}

const files = await readdir(messagesFolder)
const english = await catalogOf(`${DEFAULT_LOCALE}.ts`)
const englishKeys = Object.keys(english)

for (const locale of LOCALES) {
  if (locale === DEFAULT_LOCALE) {
    continue
  }

  const file = `${locale}.ts`

  if (!files.includes(file)) {
    console.log(`${locale}: no catalog (${file})`)
    continue
  }

  const catalog = await catalogOf(file)
  const missing = englishKeys.filter((key) => {
    return catalog[key] === undefined
  })
  const obsolete = Object.keys(catalog).filter((key) => {
    return english[key] === undefined
  })

  console.log(`${locale}: ${missing.length} missing, ${obsolete.length} obsolete`)

  if (missing.length > 0) {
    console.log(`  missing: ${missing.join(', ')}`)
  }

  if (obsolete.length > 0) {
    console.log(`  obsolete: ${obsolete.join(', ')}`)
  }
}
