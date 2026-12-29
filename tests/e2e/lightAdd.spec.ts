import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { LLF } from 'arx-convert'
import JSZip from 'jszip'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { unpackArxFile } from '../../src/generator/files.ts'
import { testLayout } from '../support/layouts.ts'
import { renameKinds, seedLayout, waitForLevel } from './support/editor.ts'

test('a new light and a copied light are added through the history, and the copy is selected', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.lightInspector }))
  await page.goto('/?map=blank-flat')
  await waitForLevel(page)

  const inspector = page.locator('[data-widget-kind="light-inspector"]')
  const rows = inspector.locator('.light')
  const undo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Undo"]')
  const redo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Redo"]')

  await expect(rows).toHaveCount(1)

  // the new light is at the end of the list, and it is the selection
  await inspector.getByRole('button', { name: 'Add a light', exact: true }).click()
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(1)).toHaveClass(/is-selected/)
  await expect(inspector.locator('.selection')).toContainText('1 selected')

  await undo.click()
  await expect(rows).toHaveCount(1)
  await redo.click()
  await expect(rows).toHaveCount(2)

  // the copy of a row is the next light, and it takes the selection
  await rows.nth(1).getByRole('button', { name: 'Duplicate light 1', exact: true }).click()
  await expect(rows).toHaveCount(3)
  await expect(rows.nth(2)).toHaveClass(/is-selected/)
  await expect(inspector.locator('.selection')).toContainText('1 selected')

  await undo.click()
  await expect(rows).toHaveCount(2)
  await redo.click()
  await expect(rows).toHaveCount(3)

  // the trash of a light row deletes that light, and the undo puts it back
  await rows.nth(2).getByRole('button', { name: 'Delete light 2', exact: true }).click()
  await expect(rows).toHaveCount(2)
  await undo.click()
  await expect(rows).toHaveCount(3)

  // the inserted lights are steps of the stored history, so the reload puts them back
  await page.reload()
  await waitForLevel(page)
  await expect(rows).toHaveCount(3)

  await undo.click()
  await expect(rows).toHaveCount(2)
})

test('the new and the copied light travel in the exported LLF', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.lightInspector }))
  await page.goto('/?map=blank-flat')
  await waitForLevel(page)

  const inspector = page.locator('[data-widget-kind="light-inspector"]')
  const rows = inspector.locator('.light')

  await expect(rows).toHaveCount(1)

  await inspector.getByRole('button', { name: 'Add a light', exact: true }).click()
  await expect(rows).toHaveCount(2)
  await rows.nth(1).getByRole('button', { name: 'Duplicate light 1', exact: true }).click()
  await expect(rows).toHaveCount(3)

  await page.locator('header button[aria-label="Export the level as a zip"]').click()

  const dialog = page.locator('[role="dialog"][aria-label="Export Map"]')
  const [download] = await Promise.all([page.waitForEvent('download'), dialog.locator('.export').click()])
  const archive = await JSZip.loadAsync(await readFile((await download.path()) ?? ''))
  const path = Object.keys(archive.files).find((entry) => {
    return entry.endsWith('.llf')
  })

  if (path === undefined) {
    throw new TypeError('the archive has no .llf file')
  }

  const bytes = await archive.file(path)?.async('uint8array')

  if (bytes === undefined) {
    throw new TypeError(`the archive has no ${path}`)
  }

  const packed = new Uint8Array(bytes.length)

  packed.set(bytes)

  const llf = LLF.load(unpackArxFile(packed.buffer, 'llf'))

  expect(llf.lights).toHaveLength(3)
  expect(llf.lights[1]?.color).toMatchObject({ r: 255, g: 230, b: 190 })
  expect(llf.lights[1]?.intensity).toBe(1)
  expect(llf.lights[2]?.color).toEqual(llf.lights[1]?.color)
})
