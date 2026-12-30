import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { PENDING_I18N_FILES, hardcodedUiTextsOf, hardcodedUiTextsOfSource } from '../../scripts/i18nGuard.ts'

void describe('hardcodedUiTextsOfSource', () => {
  void it('finds static text, fixed UI attributes and literal directives, but not dynamic text', () => {
    const source = `<template>
  <div aria-label="Read this" :title="t('dynamic.title')" title="And this">
    Hello {{ t('dynamic.text') }}
    <button :label="t('dynamic.label')" v-tooltip="'Literal tooltip'" />
  </div>
</template>`

    const hits = hardcodedUiTextsOfSource(source, 'example.vue')
    const texts = hits.map((hit) => {
      return `${hit.where}: ${hit.text}`
    })

    assert.deepStrictEqual(texts.toSorted(), [
      'attribute aria-label: Read this',
      'attribute title: And this',
      'directive tooltip: Literal tooltip',
      'text: Hello',
    ])
  })
})

void describe('the Vue i18n guard', () => {
  void it('passes while every hardcoded file is still in the pending list, and has no stale entry', async () => {
    const hits = await hardcodedUiTextsOf()
    const hitFiles = new Set(
      hits.map((hit) => {
        return hit.file
      }),
    )

    const unexpected = hits
      .filter((hit) => {
        return !PENDING_I18N_FILES.has(hit.file)
      })
      .map((hit) => {
        return `${hit.file}: ${hit.where}: ${hit.text}`
      })

    assert.deepStrictEqual(unexpected, [])
    assert.deepStrictEqual(
      [...PENDING_I18N_FILES].filter((file) => {
        return !hitFiles.has(file)
      }),
      [],
    )
  })
})
