import { expect, test } from '@playwright/test'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { testLayout } from '../support/layouts.ts'
import { renameKinds, seedLayout, waitForLevel } from './support/editor.ts'

test('the export grid switch is a child of the wireframe', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')
  await waitForLevel(page)

  const toggle = page.locator('[data-widget-kind="rooms-editor"] button[aria-label="Export grid"]')

  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await expect(toggle).toBeDisabled()

  // the grid is the child of the wireframe: X brings the wireframe in, and the grid is only effective with it
  await page.keyboard.press('x')
  await expect(toggle).toBeEnabled()
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await expect
    .poll(async () => {
      return await page.evaluate(() => {
        return localStorage.getItem('exportGridVisible')
      })
    })
    .toBe('true')

  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')

  await page.keyboard.press('x')
  await expect(toggle).toBeDisabled()
})
