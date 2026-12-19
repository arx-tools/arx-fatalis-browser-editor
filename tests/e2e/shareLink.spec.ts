import { expect, test, type Page } from '@playwright/test'

/**
 * Opens the share dialog on a link with the content parameters of a session.
 *
 * @param page The page to prepare.
 */
async function openShare(page: Page): Promise<void> {
  await page.goto('/?map=blank-flat&seed=123&position=1,2,3&rotation=0,0,0')
  await page.getByRole('button', { name: 'Share the link' }).click()
}

test('the share dialog builds the link from the chosen parameters, and Escape closes it', async ({ page }) => {
  await openShare(page)

  const dialog = page.locator('[role="dialog"][aria-label="Share the link"]')
  const link = dialog.locator('#share-link')
  const position = dialog.getByRole('checkbox', { name: 'Include Camera position' })

  await expect(dialog).toBeVisible()
  await expect(link).toHaveValue(/map=blank-flat/u)
  await expect(link).toHaveValue(/seed=123/u)
  await expect(position).toBeChecked()

  await position.uncheck()

  await expect(link).not.toHaveValue(/position=/u)
  await expect(link).toHaveValue(/seed=123/u)

  // the Tab key stays in the dialog while it is open
  await expect
    .poll(async () => {
      return await page.evaluate(() => {
        return globalThis.document.activeElement?.closest('[role="dialog"]') !== null
      })
    })
    .toBe(true)

  for (let index = 0; index < 12; index++) {
    await page.keyboard.press('Tab')
  }

  await expect
    .poll(async () => {
      return await page.evaluate(() => {
        return globalThis.document.activeElement?.closest('[role="dialog"]') !== null
      })
    })
    .toBe(true)

  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
})

test('the share dialog copies the built link', async ({ page, browserName, context }) => {
  test.skip(browserName !== 'chromium', 'the clipboard of the browser is read here')

  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await openShare(page)

  const dialog = page.locator('[role="dialog"][aria-label="Share the link"]')
  const link = dialog.locator('#share-link')
  const copy = dialog.getByRole('button', { name: 'Copy' })

  await copy.click()
  await expect(dialog.getByRole('button', { name: 'Copied' })).toBeVisible()

  const clipboard = await page.evaluate(async () => {
    return await navigator.clipboard.readText()
  })

  expect(clipboard).toBe(await link.inputValue())
})
