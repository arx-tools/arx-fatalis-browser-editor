import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import en from '../../../../src/editor/modules/i18n/messages/en.ts'
import ru from '../../../../src/editor/modules/i18n/messages/ru.ts'
import { interpolateMessageOf, translateOf, translatePluralOf } from '../../../../src/editor/modules/i18n/translator.ts'

void describe('interpolateMessageOf', () => {
  void it('writes strings and numbers into the holes', () => {
    assert.strictEqual(interpolateMessageOf('{count} of {name}', { count: 3, name: 'three' }), '3 of three')
  })

  void it('keeps a hole that has no value', () => {
    assert.strictEqual(interpolateMessageOf('{count} of {name}', { count: 3 }), '3 of {name}')
  })
})

void describe('translateOf', () => {
  void it('reads the active catalog, with English as the fallback of a missing key', () => {
    assert.strictEqual(translateOf(ru, en, 'app.title'), 'Редактор Arx Fatalis')
    assert.strictEqual(translateOf(ru, en, 'header.sourceLabel'), 'The source of the editor on GitHub')
  })

  void it('returns the key when neither catalog has it', () => {
    assert.strictEqual(translateOf({}, {}, 'header.supportText'), 'header.supportText')
  })
})

void describe('translatePluralOf', () => {
  void it('uses the English plural form and the English fallback of another language', () => {
    assert.strictEqual(translatePluralOf(en, en, { locale: 'en', base: 'rename.places', count: 1 }), 'place')
    assert.strictEqual(translatePluralOf(en, en, { locale: 'en', base: 'rename.places', count: 2 }), 'places')
    assert.strictEqual(translatePluralOf({}, en, { locale: 'ru', base: 'rename.places', count: 2 }), 'places')
  })
})
