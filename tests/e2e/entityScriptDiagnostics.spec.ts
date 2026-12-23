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

test('the ASL editor marks a character ISO 8859-15 has no letter for', async ({ page }) => {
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
  const main = dialog.locator('[data-script="main"] .cm-content')
  const panel = dialog.locator('[data-panel="main"]')
  const footer = panel.locator('.CodeEditorFooter')

  await expect(dialog).toBeVisible()
  await expect(main).toBeEditable()

  await setSourceOf(main, 'SET #x "😀"\n')

  await expect
    .poll(async () => {
      return await sourceOf(main)
    })
    .toBe('SET #x "😀"\n')

  await expect(footer).toContainText('1 error')
  await expect(panel.locator('.segment-error')).toHaveText('😀')
  await expect(panel.locator('.cm-lineNumbers .cm-gutterElement.diagnostic-line')).toHaveCount(1)

  const toggle = footer.locator('.toggle')

  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')

  const problem = footer.locator('.problem-list li')

  await expect(problem).toHaveCount(1)
  await expect(problem.first()).toContainText('1:9')
  await expect(problem.first()).toContainText('not in ISO 8859-15')
})
