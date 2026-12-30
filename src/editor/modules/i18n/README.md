# Editor interface i18n

The editor uses its own typed message module. There is no runtime i18n dependency: the English catalog is the source of
the key types, every other language is a partial catalog with an English fallback per missing key, and every locale is
loaded as a separate chunk.

## Files

| file                            | role                                                                                                          |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `locale.ts`                     | supported locales, their native labels, browser-language detection and the English default                    |
| `i18n.ts`                       | the reactive locale, lazy catalog loading, persistence, `t(key, params?)`, `<html lang>` and `document.title` |
| `translator.ts`                 | interpolation and the English-key fallback                                                                    |
| `messages/en.ts`                | the English source catalog and the `MessageKey` type                                                          |
| `messages/ru.ts`                | the Russian catalog; currently the TODO 553 sample slice, the full text comes in TODO 555                     |
| `components/LanguageSelect.vue` | the header language selector                                                                                  |

`src/editor/main.ts` awaits `initializeI18n()` before mounting the app, so the first frame has the selected language,
the document language and the title. The English chunk and the chosen language chunk are loaded then; the other
locale chunks are loaded only when the selector changes language.

## Adding a language

1. Add the locale code to `LOCALES` and its native name to `LOCALE_LABELS` in `locale.ts`. The selector reads both.
2. Add `messages/<code>.ts`:

   ```ts
   import type { MessageKey } from './en.ts'

   const messages = {
     'app.title': '…',
   } satisfies Partial<Record<MessageKey, string>>

   export default messages
   ```

3. Add the dynamic import to `catalogLoaders` in `i18n.ts`.
4. Add the language to the unit/e2e tests where the locale list is asserted, and run `npm run typecheck`, `npm run lint`,
   `npm run test:unit` and the affected e2e specs.

A missing key is intentionally not an error at runtime: it falls back to `messages/en.ts`. Keep the key set complete
for the English source; `MessageKey` is inferred from it, so a new key added there is visible to every other catalog.

## Messages

- Keys are flat strings with dot prefixes (`app.*`, `header.*`, `language.*`). The English catalog is the single source
  of the key list; avoid constructing keys from user input.
- Interpolation uses `{name}` holes: `t('sample.count', { count: 3 })`. A hole with no value stays in the text, which
  makes a missing parameter visible in tests and in review.
- English is the fallback of every missing key, and also of a hole a language does not translate. Do not copy English
  into a catalog just to fill a key; the fallback is the mechanism.
- The sample slice uses the header title, source/support labels and the language selector label. Russian keeps the source
  link label untranslated on purpose as the fallback example.
- **Plural numbers:** the translator currently interpolates values only. The full catalog (TODO 554) and Russian
  (TODO 555) introduce locale-specific plural keys with `Intl.PluralRules` (for Russian `one`, `few`, `many`, `other`);
  the English catalog will be the fallback key set. Do not hardcode English plural rules in components.
- **What is not translated:** ASL commands and operands, file formats and extensions, technical names of the editor,
  user-authored map/room/entity names, and console diagnostics. The game content itself belongs to TODO 465, not this
  module.
- **Translation process:** the catalog is the hand-off unit for a translator or an AI draft. A new language needs a
  human/community review before it is called complete; TODO 555 tracks the Russian review.

## Persistence and document

The locale is stored in `localStorage` under `locale` through `persistedRef`. Without a stored value, the first
supported browser language wins and anything else falls back to English. Changing language updates `<html lang>` and
`document.title` from `app.title`; the title is part of the catalog on purpose.

## Tests

- `tests/editor/modules/i18n/locale.spec.ts`: browser tag detection and the English fallback.
- `tests/editor/modules/i18n/translator.spec.ts`: interpolation, per-key fallback and the missing-key result.
- `tests/e2e/i18n.spec.ts`: selector, document language/title, sample strings, English fallback, persistence across
  reload.
