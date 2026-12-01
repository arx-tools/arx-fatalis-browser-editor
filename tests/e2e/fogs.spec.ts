import { expect, test } from '@playwright/test'
import { editorUrlForLevel } from './support/editor.ts'

test('the fogs of the level are drawn, and F turns them off and on', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1631, height: 850 })
  await page.addInitScript(() => {
    localStorage.removeItem('fogsVisible')
    localStorage.removeItem('zonesVisible')
  })

  await page.goto(editorUrlForLevel(1))

  const view = page.locator('[data-widget-kind="3d-view"]')
  const stage = view.locator('[data-fogs]')

  await expect(stage).toBeVisible()
  await expect
    .poll(
      async () => {
        return Number(await stage.getAttribute('data-fogs'))
      },
      { timeout: 90_000 },
    )
    .toBeGreaterThan(0)

  const keys = page.locator('[data-widget-kind="keyboard-shortcuts"]')

  await expect(keys.getByText('Fogs', { exact: true })).toBeVisible()
  // the fogs start on, the zones start off: the two reads of the level have their own defaults
  await expect(keys.getByRole('button', { name: 'Hide the fogs' })).toHaveAttribute('aria-pressed', 'true')
  await expect(keys.getByRole('button', { name: 'Show the zones' })).toHaveAttribute('aria-pressed', 'false')

  await page.keyboard.press('KeyF')

  await expect(keys.getByRole('button', { name: 'Show the fogs' })).toHaveAttribute('aria-pressed', 'false')

  await page.keyboard.press('KeyF')

  await expect(keys.getByRole('button', { name: 'Hide the fogs' })).toHaveAttribute('aria-pressed', 'true')
})
