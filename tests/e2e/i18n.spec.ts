import { expect, test } from '@playwright/test'

/**
 * The language of the editor: the selector switches the sample slice, the document follows, and the choice stays.
 *
 * @remarks
 * The Russian catalog of the sample slice leaves the label of the source link untranslated on purpose: that key proves
 * the English fallback of a missing translation (TODO 553).
 */
test('the language selector switches the interface and the choice survives a reload', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 850 })
  await page.goto('/')

  const select = page.locator('header .LanguageSelect')

  await expect(page.locator('header .title')).toHaveText('Arx Fatalis Browser Editor')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page).toHaveTitle('Arx Fatalis Browser Editor')
  await expect(select).toBeVisible()

  await select.selectOption('ru')

  await expect(page.locator('html')).toHaveAttribute('lang', 'ru')
  await expect(page).toHaveTitle('Редактор Arx Fatalis')
  await expect(page.locator('header .title')).toHaveText('Редактор Arx Fatalis')
  await expect(page.locator('header .support-text')).toHaveText('Не ненавидь, поддержи!')
  await expect(select).toHaveAttribute('aria-label', 'Язык')

  // a missing key of the Russian sample falls back to English
  await expect(page.locator('header .source')).toHaveAttribute('aria-label', 'The source of the editor on GitHub')

  await page.reload()

  await expect(page.locator('header .LanguageSelect')).toHaveValue('ru')
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru')
  await expect(page).toHaveTitle('Редактор Arx Fatalis')
  await expect(page.locator('header .title')).toHaveText('Редактор Arx Fatalis')
})
