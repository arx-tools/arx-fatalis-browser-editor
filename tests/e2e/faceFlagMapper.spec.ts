import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { accordionValueOf, editorUrl, waitForLayoutSettled } from './support/editor.ts'

/**
 * The two triangles the merge test imports.
 */
const TWO_TRIANGLES = fileURLToPath(new URL('fixtures/import/twoTriangles.obj', import.meta.url))

test('two imported triangles merge into a quad from the Face Flag Mapper', async ({ page }) => {
  test.setTimeout(120_000)

  await page.goto(editorUrl())

  const importButton = page.locator('header button[aria-label="Import a mesh from an OBJ file"]')

  await expect(importButton).toBeEnabled({ timeout: 90_000 })

  await importButton.click()

  const dialog = page.locator('[role="dialog"][aria-label="Import OBJ"]')

  await page.locator('.ImportObj input[type="file"]').setInputFiles(TWO_TRIANGLES)
  await expect(dialog.locator('.file-name')).toHaveText('twoTriangles.obj')
  await dialog.locator('footer button').click()
  await expect(dialog).toBeHidden()

  await page.locator('header button[aria-label="Presets"]').click()
  await page.locator('.preset-menu .preset-row', { hasText: 'Painter' }).click()
  await waitForLayoutSettled(page)

  const mapper = page.locator('[data-widget-kind="face-flag-mapper"]')
  const merge = mapper.getByRole('button', { name: 'Merge triangles to quad' })

  await expect(merge).toBeEnabled()
  await expect(mapper).toContainText('The two triangles share an edge and form a quad.')
  await expect
    .poll(async () => {
      return await accordionValueOf(page, WIDGET_KINDS.selectionInspector, 'Face Indices')
    })
    .toBe('2')

  await merge.click()

  await expect
    .poll(async () => {
      return await accordionValueOf(page, WIDGET_KINDS.selectionInspector, 'Face Indices')
    })
    .toBe('1')
  await expect(merge).toBeDisabled()
})
