import { expect, test } from '@playwright/test'
import { editorUrlForLevel } from './support/editor.ts'

test('the zones of the level are drawn, and Z turns them on and off', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1631, height: 850 })
  await page.addInitScript(() => {
    localStorage.setItem('zonesVisible', 'false')
  })

  await page.goto(editorUrlForLevel(1))

  const view = page.locator('[data-widget-kind="3d-view"]')
  const stage = view.locator('[data-zones]')

  await expect(stage).toBeVisible()
  await expect
    .poll(
      async () => {
        return Number(await stage.getAttribute('data-zones'))
      },
      { timeout: 90_000 },
    )
    .toBeGreaterThan(0)

  const keys = page.locator('[data-widget-kind="keyboard-shortcuts"]')

  await expect(keys.getByText('Zones', { exact: true })).toBeVisible()
  await expect(keys.getByRole('button', { name: 'Show the zones' })).toHaveAttribute('aria-pressed', 'false')

  await page.keyboard.press('KeyZ')

  await expect(keys.getByRole('button', { name: 'Hide the zones' })).toHaveAttribute('aria-pressed', 'true')

  await page.keyboard.press('KeyZ')

  await expect(keys.getByRole('button', { name: 'Show the zones' })).toHaveAttribute('aria-pressed', 'false')
})
