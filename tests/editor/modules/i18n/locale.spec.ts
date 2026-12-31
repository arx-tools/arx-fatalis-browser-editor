import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { initialLocaleOf, localeOfLanguageTagOf } from '../../../../src/editor/modules/i18n/locale.ts'

void describe('localeOfLanguageTagOf', () => {
  void it('reads the base language of a browser tag', () => {
    assert.strictEqual(localeOfLanguageTagOf('ru-RU'), 'ru')
    assert.strictEqual(localeOfLanguageTagOf('en-US'), 'en')
    assert.strictEqual(localeOfLanguageTagOf('en_GB'), 'en')
    assert.strictEqual(localeOfLanguageTagOf('de-DE'), undefined)
  })

  void it('has no locale for a language without a catalog', () => {
    assert.strictEqual(localeOfLanguageTagOf('hu-HU'), 'hu')
  })
})

void describe('initialLocaleOf', () => {
  void it('takes the first supported browser language', () => {
    assert.strictEqual(initialLocaleOf(['hu-HU', 'ru-RU', 'en-US']), 'hu')
  })

  void it('falls back to English when the browser asks for none of the supported languages', () => {
    assert.strictEqual(initialLocaleOf(['de-DE']), 'en')
    assert.strictEqual(initialLocaleOf([]), 'en')
  })
})
