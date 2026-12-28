import { expect, test, type Locator, type Page } from '@playwright/test'
import { editorUrl } from './support/editor.ts'

test.setTimeout(120_000)

/**
 * Drags a widget kind out of the open picker onto the bottom of a widget.
 *
 * @param page The editor page.
 * @param kind The widget to add.
 * @param target The widget whose bottom edge takes the drop.
 */
async function dragToWidget(page: Page, kind: string, target: Locator): Promise<void> {
  if ((await page.locator('.WidgetPicker').count()) === 0) {
    await page.locator('button[aria-label="Add a widget"]').click()
  }

  const row = page.locator(`.WidgetPicker [data-picker-kind="${kind}"]`).first()
  const rowBox = await row.boundingBox()
  const targetBox = await target.boundingBox()

  if (rowBox === null || targetBox === null) {
    throw new Error(`the picker or the target has no box for ${kind}`)
  }

  const rowHalfWidth = rowBox.width / 2
  const rowHalfHeight = rowBox.height / 2
  const rowCenterX = rowBox.x + rowHalfWidth
  const rowCenterY = rowBox.y + rowHalfHeight
  const targetHalfWidth = targetBox.width / 2
  const targetX = targetBox.x + targetHalfWidth
  const targetY = targetBox.y + targetBox.height - 20

  await page.mouse.move(rowCenterX, rowCenterY)
  await page.mouse.down()
  await page.mouse.move(targetX, targetY, { steps: 12 })
  await page.waitForTimeout(150)
  await page.mouse.up()
  await page.waitForTimeout(700)
}

/**
 * Opens the picker on the viewer and drags a group inspector in twice.
 *
 * @param page The page to prepare.
 *
 * @returns The row of the picker and the view the widgets are dropped on.
 */
async function openAndDragTwice(page: Page): Promise<{ readonly row: Locator; readonly view: Locator }> {
  await page.setViewportSize({ width: 1631, height: 850 })
  await page.goto(editorUrl())

  const view = page.locator('[data-widget-kind="3d-view"]')

  await expect(view).toBeVisible()
  await page.locator('button[aria-label="Add a widget"]').click()

  const row = page.locator('.WidgetPicker [data-picker-kind="group-inspector"]')

  await dragToWidget(page, 'group-inspector', view)
  await dragToWidget(page, 'group-inspector', view)
  await page.locator('button[aria-label="Add a widget"]').click()

  return { row, view }
}

test('the picker counts the widgets, adds more of a kind, and its trash removes all of them', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 850 })
  await page.goto(editorUrl())

  const view = page.locator('[data-widget-kind="3d-view"]')

  await expect(view).toBeVisible()
  await page.locator('button[aria-label="Add a widget"]').click()

  const picker = page.locator('.WidgetPicker')
  const row = picker.locator('[data-picker-kind="group-inspector"]')

  await expect(picker.locator('[data-picker-kind="fixed-view"] .count')).toHaveText('(1)')
  await expect(row.locator('.name')).toHaveText('Group Inspector')
  await expect(row.locator('.count')).toHaveCount(0)

  await dragToWidget(page, 'group-inspector', view)

  await expect(page.locator('[data-widget-kind="group-inspector"]')).toHaveCount(1)

  // the row is still draggable: a second widget of the kind goes in the same way
  await page.locator('button[aria-label="Add a widget"]').click()
  await expect(row.locator('.count')).toHaveText('(1)')

  await dragToWidget(page, 'group-inspector', view)

  await expect(page.locator('[data-widget-kind="group-inspector"]')).toHaveCount(2)
  await page.locator('button[aria-label="Add a widget"]').click()
  await expect(row.locator('.count')).toHaveText('(2)')
  await expect(row.locator('.trash')).toHaveAttribute('aria-label', 'Remove all Group Inspector widgets')

  await row.locator('.trash').click()

  await expect(page.locator('[data-widget-kind="group-inspector"]')).toHaveCount(0)
  await expect(row.locator('.count')).toHaveCount(0)
  await expect(row.locator('.trash')).toHaveCount(0)
})

test('the layout edit mode removes one of two widgets of a kind', async ({ page }) => {
  const { row } = await openAndDragTwice(page)

  await expect(row.locator('.count')).toHaveText('(2)')
  await page.keyboard.press('Escape')
  await page.locator('header button[aria-label="Unlock the layout"]').click()

  const removals = page.locator(
    '[data-widget-kind="group-inspector"] .WidgetOverlay button[aria-label="Remove the Group Inspector widget"]',
  )

  await expect(removals).toHaveCount(2)

  await removals.first().click()

  // the overlay of one widget removes that instance only; the picker still counts the other one
  await expect(page.locator('[data-widget-kind="group-inspector"]')).toHaveCount(1)
  await page.locator('button[aria-label="Add a widget"]').click()
  await expect(page.locator('.WidgetPicker [data-picker-kind="group-inspector"] .count')).toHaveText('(1)')
})

test('the widget picker hangs from its button, and the preset menu opens over it', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 850 })
  await page.goto(editorUrl())

  await page.locator('button[aria-label="Add a widget"]').click()
  await page.locator('header button[aria-label="Presets"]').click()

  const plus = page.locator('header button[aria-label="Add a widget"]')
  const picker = page.locator('.WidgetPicker')
  const menu = page.locator('.preset-menu')

  await expect(picker).toBeVisible()
  await expect(menu).toBeVisible()

  const plusBox = await plus.boundingBox()
  const pickerBox = await picker.boundingBox()
  const menuBox = await menu.boundingBox()

  expect(plusBox).not.toBeNull()
  expect(pickerBox).not.toBeNull()
  expect(menuBox).not.toBeNull()

  if (plusBox === null || pickerBox === null || menuBox === null) {
    return
  }

  // the right edge of the picker hangs under the right edge of its button
  expect(Math.abs(pickerBox.x + pickerBox.width - (plusBox.x + plusBox.width))).toBeLessThanOrEqual(1)

  // the preset menu ends at the right edge of the window, overlaps the picker, and is the layer on top
  expect(Math.abs(menuBox.x + menuBox.width - 1631)).toBeLessThanOrEqual(1)
  expect(Math.abs(menuBox.width - 242)).toBeLessThanOrEqual(1)
  expect(menuBox.x).toBeLessThan(pickerBox.x + pickerBox.width)
  expect(menuBox.x).toBeGreaterThan(pickerBox.x)

  const layers = await page.evaluate(() => {
    return {
      menu: globalThis.getComputedStyle(globalThis.document.querySelector('.preset-menu') ?? globalThis.document.body)
        .zIndex,
      picker: globalThis.getComputedStyle(
        globalThis.document.querySelector('.WidgetPicker') ?? globalThis.document.body,
      ).zIndex,
    }
  })

  expect(Number(layers.menu)).toBeGreaterThan(Number(layers.picker))
})

test('the widget picker follows its button when the layout preset changes', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 850 })
  await page.goto(editorUrl())

  await page.locator('header button[aria-label="Presets"]').click()
  await page.locator('.preset-menu .preset-row', { hasText: 'Entities' }).click()
  await page.locator('header button[aria-label="Add a widget"]').click()

  const picker = page.locator('.WidgetPicker')
  const plus = page.locator('header button[aria-label="Add a widget"]')

  await expect(picker).toBeVisible()

  await page.locator('header button[aria-label="Presets"]').click()
  await page.locator('.preset-menu .preset-row', { hasText: /^Editor/u }).click()
  await expect(picker).toBeVisible()

  await expect
    .poll(async () => {
      const pickerBox = await picker.boundingBox()
      const plusBox = await plus.boundingBox()

      if (pickerBox === null || plusBox === null) {
        return Number.POSITIVE_INFINITY
      }

      return Math.abs(pickerBox.x + pickerBox.width - (plusBox.x + plusBox.width))
    })
    .toBeLessThanOrEqual(1)
})
