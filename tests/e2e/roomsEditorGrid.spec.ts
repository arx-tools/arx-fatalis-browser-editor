import { expect, test } from '@playwright/test'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { testLayout } from '../support/layouts.ts'
import { renameKinds, seedLayout, waitForLevel } from './support/editor.ts'

test('the large face subdivision switch is always available', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')
  await waitForLevel(page)

  const toggle = page.locator('[data-widget-kind="rooms-editor"] button[aria-label="Export grid"]')
  const tooltip = page.locator('.v-popper--theme-tooltip .v-popper__inner:visible')

  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await expect(toggle).toBeEnabled()

  await toggle.hover()
  await expect(tooltip).toContainText('Turn on large face subdivision.')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')

  await page.mouse.move(2, 2)
  await toggle.hover()
  await expect(tooltip).toContainText('Turn off large face subdivision.')

  await expect
    .poll(async () => {
      return await page.evaluate(() => {
        return localStorage.getItem('exportGridVisible')
      })
    })
    .toBe('true')

  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')

  // the switch is a view preference of its own now: the wireframe key does not disable it
  await page.keyboard.press('x')
  await expect(toggle).toBeEnabled()
})
