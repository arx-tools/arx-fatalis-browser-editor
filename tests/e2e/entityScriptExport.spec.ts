import { readFile } from 'node:fs/promises'
import JSZip from 'jszip'
import { expect, test } from '@playwright/test'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { editorUrlForLevel, seedLayout, setSourceOf, sourceOf } from './support/editor.ts'

const SCRIPT_LAYOUT = {
  type: 'split',
  orientation: 'horizontal',
  sizes: [
    { kind: 'fixed', px: 420 },
    { kind: 'auto', ratio: 1 },
  ],
  children: [
    { type: 'widget', kind: WIDGET_KINDS.entityList },
    { type: 'widget', kind: WIDGET_KINDS.view3d },
  ],
} as const

test('an edited script is written into the export archive', async ({ page }) => {
  test.setTimeout(120_000)

  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, SCRIPT_LAYOUT)
  await page.goto(editorUrlForLevel(8))

  const list = page.locator('[data-widget-kind="entity-list"]')

  await expect(list).toBeVisible()
  await expect(list.locator('.AccordionRow')).toHaveCount(5, { timeout: 90_000 })
  await list.locator('input[aria-label="Search entities"]').fill('human_base')

  const row = list.locator('[data-entity-index]').first()

  await expect(row).toBeVisible()
  await row.locator('.scripts').click()

  const dialog = page.locator('[role="dialog"]')
  const instance = dialog.locator('[data-script="instance"] .cm-content')

  await expect(dialog).toBeVisible()
  await expect(instance).toBeEditable()

  const path = await dialog.locator('[data-script-path="instance"]').innerText()
  const source = 'SET #exported "€"\nSET #invalid "😀"\n'

  await setSourceOf(instance, source)

  await expect
    .poll(async () => {
      return await sourceOf(instance)
    })
    .toBe(source)

  await dialog.locator('button[aria-label="Close"]').click()
  await expect(dialog).toHaveCount(0)

  await page.locator('header button[aria-label="Export the level as a zip"]').click()

  const exportDialog = page.locator('[role="dialog"][aria-label="Export Map"]')

  await expect(exportDialog).toBeVisible()

  const [download] = await Promise.all([page.waitForEvent('download'), exportDialog.locator('.export').click()])
  const archive = await JSZip.loadAsync(await readFile((await download.path()) ?? ''))
  const bytes = await archive.file(path)?.async('uint8array')

  expect(bytes).not.toBeUndefined()
  expect(new TextDecoder('iso-8859-15').decode(bytes)).toBe('SET #exported "€"\r\nSET #invalid ""\r\n')
})
