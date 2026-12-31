import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'

const VERSION = (
  JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string }
).version

/**
 * Opens the language list of the header.
 *
 * @param page The editor page.
 */
async function openLanguages(page: Page): Promise<void> {
  await page.locator('header .LanguageSelect .trigger').click()
}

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

  const trigger = page.locator('header .LanguageSelect .trigger')

  await expect(page.locator('header .title')).toHaveText('Arx Fatalis Editor')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page).toHaveTitle(`Arx Fatalis Editor v${VERSION}`)
  await expect(trigger).toBeVisible()
  await expect(trigger.locator('.flag')).toBeVisible()

  await openLanguages(page)
  await expect(page.locator('header .LanguageSelect .option')).toHaveCount(3)
  await expect(page.locator('header .LanguageSelect .option')).toHaveText(['English', 'Русский', 'Magyar'])
  await expect(page.locator('header .LanguageSelect .option .flag')).toHaveCount(3)
  await page.locator('header .LanguageSelect .option', { hasText: 'Русский' }).click()

  await expect(page.locator('html')).toHaveAttribute('lang', 'ru')
  await expect(page).toHaveTitle(`Редактор Arx Fatalis v${VERSION}`)
  await expect(page.locator('header .title')).toHaveText('Редактор Arx Fatalis')
  await expect(page.locator('header .support-text')).toHaveText("Don't hate, donate!")
  await expect(trigger).toHaveAttribute('aria-label', 'Язык: Русский')

  // a missing key of the Russian sample falls back to English
  await expect(page.locator('header .source')).toHaveAttribute('aria-label', 'The source of the editor on GitHub')

  await page.reload()

  await expect(page.locator('header .LanguageSelect .trigger')).toHaveAttribute('aria-expanded', 'false')
  await expect(page.locator('header .LanguageSelect .trigger')).toHaveAttribute('aria-label', 'Язык: Русский')
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru')
  await expect(page).toHaveTitle(`Редактор Arx Fatalis v${VERSION}`)
  await expect(page.locator('header .title')).toHaveText('Редактор Arx Fatalis')
})

test('the language list carries the flags and the Hungarian sample is available', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 850 })
  await page.goto('/')

  await openLanguages(page)
  const options = page.locator('header .LanguageSelect .option')

  await expect(options).toHaveCount(3)
  await expect(options.nth(0)).toContainText('English')
  await expect(options.nth(1)).toContainText('Русский')
  await expect(options.nth(2)).toContainText('Magyar')

  await options.nth(2).click()

  await expect(page.locator('html')).toHaveAttribute('lang', 'hu')
  await expect(page).toHaveTitle(`Arx Fatalis Szerkesztő v${VERSION}`)
  await expect(page.locator('header .title')).toHaveText('Arx Fatalis Szerkesztő')
  await expect(page.locator('header .support-text')).toHaveText("Don't hate, donate!")
  await expect(page.locator('header .LanguageSelect .trigger')).toHaveAttribute('aria-label', 'Nyelv: Magyar')
})
