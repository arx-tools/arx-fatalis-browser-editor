import { expect, test } from '@playwright/test'
import { editorLayout } from '../../src/editor/modules/layout/layoutPresets.ts'
import { editorUrlForLevel, seedLayout, waitForLayoutSettled } from './support/editor.ts'

test('the anchor mode defaults by the kind of the map, and a choice stays with its map', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, editorLayout)
  await page.goto(editorUrlForLevel(8))
  await waitForLayoutSettled(page)

  const mode = page.locator('[data-widget-kind="anchor-controls"] select')
  const maps = page.getByRole('combobox', { name: /The maps the editor can open/u })

  await expect(mode).toBeVisible()
  await expect(mode).toHaveValue('original', { timeout: 90_000 })

  await maps.selectOption('blank:flat')
  await expect(mode).toHaveValue('keep-all')

  await maps.selectOption('arx:8')
  await expect(mode).toHaveValue('original')

  await maps.selectOption('blank:flat')
  await mode.selectOption('original')
  await maps.selectOption('arx:8')
  await expect(mode).toHaveValue('original')
  await maps.selectOption('blank:flat')
  await expect(mode).toHaveValue('original')
})
