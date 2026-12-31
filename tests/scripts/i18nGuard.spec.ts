import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  PENDING_I18N_FILES,
  hardcodedUiTextsOf,
  hardcodedUiTextsOfScripts,
  hardcodedUiTextsOfSource,
  hardcodedUiTextsOfTypeScript,
} from '../../scripts/i18nGuard.ts'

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

void describe('hardcodedUiTextsOfTypeScript', () => {
  void it('finds UI shaped string literals and leaves technical strings alone', () => {
    const source = `
      const label = 'A hardcoded label'
      const technical = 'rgba(255, 0, 0, 1)'
      function messageOf(): string {
        return 'A hardcoded message'
      }
      throw new Error('A hardcoded error')
      report('A hardcoded report')
    `

    const hits = hardcodedUiTextsOfTypeScript(source, 'example.ts')
    const texts = hits.map((hit) => {
      return hit.text
    })

    assert.deepStrictEqual(texts.toSorted(), [
      'A hardcoded error',
      'A hardcoded label',
      'A hardcoded message',
      'A hardcoded report',
    ])
  })
})

void describe('the TypeScript i18n guard', () => {
  void it('has no hardcoded UI text outside the reference documentation', async () => {
    assert.deepStrictEqual(await hardcodedUiTextsOfScripts(), [])
  })
})
