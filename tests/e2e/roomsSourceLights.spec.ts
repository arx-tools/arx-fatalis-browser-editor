import { expect, test } from '@playwright/test'
import type { LayoutNode } from '../../src/editor/modules/layout/layoutNode.ts'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { seedLayout, statOf, waitForLevel } from './support/editor.ts'

/**
 * The source and the light of the level on one dock: the `.rooms` editor, the walkable view, and the two widgets of the
 * lights.
 *
 * @remarks
 * The rebuild of the source is the case: the light editor edits a light of the level, the author types in the source, and
 * the values of the light stay (TODO 392). The statistics are on the dock too, so the test knows when the level of the
 * source is on.
 */
const SOURCE_AND_LIGHTS_LAYOUT: LayoutNode = {
  type: 'split',
  orientation: 'horizontal',
  sizes: [
    { kind: 'fixed', px: 520 },
    { kind: 'auto', ratio: 1 },
    { kind: 'fixed', px: 380 },
  ],
  children: [
    { type: 'widget', kind: WIDGET_KINDS.roomsEditor },
    { type: 'widget', kind: WIDGET_KINDS.view3d },
    {
      type: 'split',
      orientation: 'vertical',
      sizes: [
        { kind: 'auto', ratio: 1 },
        { kind: 'fixed', px: 190 },
        { kind: 'auto', ratio: 1.6 },
      ],
      children: [
        { type: 'widget', kind: WIDGET_KINDS.lightInspector },
        { type: 'widget', kind: WIDGET_KINDS.mapStatistics },
        { type: 'widget', kind: WIDGET_KINDS.lightEditor },
      ],
    },
  ],
}

test('the light the author edited keeps its values when the source is built again', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(page, SOURCE_AND_LIGHTS_LAYOUT)
  await page.goto('/?map=blank-flat')

  await waitForLevel(page)

  const field = page.locator('[data-widget-kind="rooms-editor"] textarea')

  await expect(field).toBeEnabled({ timeout: 90_000 })

  await page.locator('[data-widget-kind="light-inspector"] .light').first().click()

  const intensity = page.locator('[data-widget-kind="light-editor"] input[aria-label="Intensity"]')

  await expect(intensity).not.toHaveValue('')

  await intensity.fill('2.5')
  await intensity.press('Tab')

  // the source gets a room at the end: the level is built again, and the light of it is the light the author edited
  await field.click()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('room add 100 100 100 default x++')

  // the plane of the flat level is 121 faces of a hundred units, and the room of the source adds five: the union takes
  // the wall the two brushes share out
  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(126)

  await expect(intensity).toHaveValue('2.5')
})
