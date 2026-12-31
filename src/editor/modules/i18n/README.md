# Editor interface i18n

The editor uses its own typed message module. There is no runtime i18n dependency: the English catalog is the source of
the key types, every other language is a partial catalog with an English fallback per missing key; the English source
is always in the bundle and every other locale is loaded as a separate chunk.

## Files

| file                            | role                                                                                                          |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `locale.ts`                     | supported locales, their native labels, browser-language detection and the English default                    |
| `i18n.ts`                       | the reactive locale, lazy catalog loading, persistence, `t(key, params?)`, `<html lang>` and `document.title` |
| `translator.ts`                 | interpolation and the English-key fallback                                                                    |
| `messages/en.ts`                | the English source catalog and the `MessageKey` type                                                          |
| `messages/ru.ts`                | the Russian catalog; currently the TODO 553 sample slice, the full text comes in TODO 555                     |
| `messages/hu.ts`                | the Hungarian sample slice; the full translation is TODO 564                                                  |
| `components/LanguageSelect.vue` | the header language selector                                                                                  |

`src/editor/main.ts` awaits `initializeI18n()` before mounting the app, so the first frame has the selected language,
the document language and the title. The chosen language chunk is loaded then; the other locale chunks are loaded only
when the selector changes language.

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
- The sample slices use the header title, source/support labels and the language selector label. Russian keeps the
  source link label untranslated on purpose as the fallback example; Hungarian is the first slice of TODO 564.
- The language selector is a small custom listbox beside the brand title: the trigger is the flag of the current
  language, and the list shows every option with its flag (`flag-icons`) and its native name. English uses the United
  States flag, because the source catalog is American English.
- **Plural numbers:** use `tp('base', count, params)` for a plural message. The English catalog has the base keys
  `<base>.one` and `<base>.other`; `tp` chooses the form with `Intl.PluralRules` of the language on the screen and
  falls back to English. Russian (TODO 555) adds `one`, `few`, `many` and `other` under the same base. Do not hardcode
  English plural rules in components.
- **What is not translated:** the support call to action (`header.supportText`, "Don't hate, donate!") stays English for
  now: a literal translation does not carry the English wordplay, so it needs its own localized call to action instead.
  ASL commands and operands, file formats and extensions, technical names of the editor, user-authored
  map/room/entity names, console diagnostics, and the long ASL/.rooms reference documentation tables
  (`commandDocs.ts`, `systemVariables.ts`, `completionChoices.ts`). Those reference texts are listed in
  `REFERENCE_I18N_FILES` and can get their own translation round later. The game content itself belongs to TODO 465, not
  this module.
- **Translation process:** the catalog is the hand-off unit for a translator or an AI draft. A new language needs a
  human/community review before it is called complete; TODO 555 tracks the Russian review.

## Persistence and document

The locale is stored in `localStorage` under `locale` as JSON, without the persisted-ref module, so the message layer
has no dependency on the persistence layer. Without a stored value, the first supported browser language wins and
anything else falls back to English. Changing language updates `<html lang>` and `document.title` from `app.title`; the
title is part of the catalog on purpose.

## Tests

- `tests/editor/modules/i18n/locale.spec.ts`: browser tag detection and the English fallback.
- `tests/editor/modules/i18n/translator.spec.ts`: interpolation, per-key fallback and the missing-key result.
- `tests/e2e/i18n.spec.ts`: selector, document language/title, sample strings, English fallback, persistence across
  reload.

## Guard and translation report

- `scripts/i18nGuard.ts` scans every `.vue` file under `src/editor` and finds static text, fixed user-facing attributes
  (`label`, `aria-label`, `placeholder`, `title`, `tooltip`, `alt`, ...) and quoted literal directives. The pending list
  is empty after TODO 554: a new hardcoded UI text in a template fails the guard test.
- The same guard scans the TypeScript modules and the script blocks of the Vue files for UI-shaped labels, messages,
  returns, throws and user-facing call arguments. The long reference documentation files are the only exception
  (`REFERENCE_I18N_FILES`); the guard fails on a new hardcoded UI text outside them.
- `npm run i18n:report` compares every catalog with the English source and lists the missing and obsolete keys for the
  translator, without failing while another language is still partial (TODO 555).

```
npm run i18n:report
```
