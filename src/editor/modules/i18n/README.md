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
- **Plural numbers:** use `tp('base', count, params)` for a plural message. The English catalog has the base keys
  `<base>.one` and `<base>.other`; `tp` chooses the form with `Intl.PluralRules` of the language on the screen and
  falls back to English. Russian (TODO 555) adds `one`, `few`, `many` and `other` under the same base. Do not hardcode
  English plural rules in components.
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

## Guard and translation report

- `scripts/i18nGuard.ts` scans every `.vue` file under `src/editor` and finds static text, fixed user-facing attributes
  (`label`, `aria-label`, `placeholder`, `title`, `tooltip`, `alt`, ...) and quoted literal directives.
  `PENDING_I18N_FILES` lists the files whose text still waits for its slice of TODO 554. A slice removes the files it
  extracted; after that a new hardcoded, user-facing text in those files fails `tests/scripts/i18nGuard.spec.ts`.
- `npm run i18n:report` compares every catalog with the English source and lists the missing and obsolete keys for the
  translator, without failing while another language is still partial (TODO 555).

```
npm run i18n:report
```
