import { expect, test, type Page } from '@playwright/test'
import { editorUrl } from './support/editor.ts'

/**
 * The heading of a widget is one line, with an action on it or without one.
 *
 * @remarks
 * The owner measured the three widgets of the info work (2026-11-22): the Light Editor had its title on the very edge of
 * the widget, the Light Inspector a step lower, and the Group Inspector (which carries the `+` of a new group) lower
 * still, because the heading had no height of its own and the root of every widget padded the top as it liked. The
 * heading is now a 22px line (the height of the action) with the title centered in it, and the widgets keep their
 * horizontal and bottom padding only, so the title sits in the same place everywhere and the heading's height does not
 * jump when a widget has an action.
 */
type Heading = {
  /**
   * The height of the whole heading, in whole pixels.
   */
  readonly height: number
  /**
   * How far the title sits from the top of the widget, in whole pixels.
   */
  readonly titleTop: number
  /**
   * How far the rule under the title starts from the left edge of the widget, in whole pixels.
   */
  readonly ruleLeft: number
  /**
   * How far the middle of the title sits from the middle of the line, in pixels.
   */
  readonly centeredBy: number
  /**
   * Whether the heading carries an action (a button in its slot).
   */
  readonly hasAction: boolean
  /**
   * How far the middle of the selection sits from the middle of the heading, in pixels.
   */
  readonly selectionCenteredBy: number
  /**
   * The weight of the title, as a number.
   */
  readonly titleWeight: number
  /**
   * The weight of the selection, as a number.
   */
  readonly selectionWeight: number
}

/**
 * Measures the heading of a widget.
 *
 * @param page The page to read.
 * @param kind The kind of the widget.
 *
 * @returns Its heading's height, the title's distance from the top, and whether it has an action.
 */
async function headingOf(page: Page, kind: string): Promise<Heading> {
  return await page.locator(`[data-widget-kind="${kind}"]`).evaluate((node) => {
    const heading = node.querySelector('.WidgetHeading')
    const title = heading?.querySelector('.title')
    const selection = heading?.querySelector('.selection')
    const widgetBox = node.getBoundingClientRect()
    const headingBox = heading?.getBoundingClientRect()
    const titleBox = title?.getBoundingClientRect()
    const selectionBox = selection?.getBoundingClientRect()

    let height = -1
    let titleTop = -1
    let ruleLeft = -1
    let centeredBy = -1
    let selectionCenteredBy = -1
    let titleWeight = 0
    let selectionWeight = 0

    if (headingBox !== undefined) {
      height = Math.round(headingBox.height)
      ruleLeft = Math.round(headingBox.left - widgetBox.left)
    }

    if (title !== null && title !== undefined) {
      titleWeight = Number(getComputedStyle(title).fontWeight)
    }

    if (selection !== null && selection !== undefined) {
      selectionWeight = Number(getComputedStyle(selection).fontWeight)
    }

    if (headingBox !== undefined && titleBox !== undefined) {
      titleTop = Math.round(titleBox.top - widgetBox.top)

      // the line the border draws: the heading without its 5px padding above and below and its 1px rule
      const lineTop = headingBox.top + 5
      const lineBottom = headingBox.bottom - 6
      const lineMiddle = (lineTop + lineBottom) / 2
      const halfTitle = titleBox.height / 2
      const titleMiddle = titleBox.top + halfTitle

      centeredBy = Math.round((titleMiddle - lineMiddle) * 10) / 10
    }

    if (headingBox !== undefined && selectionBox !== undefined) {
      const halfHeading = headingBox.width / 2
      const headingMiddle = headingBox.left + halfHeading
      const halfSelection = selectionBox.width / 2
      const selectionMiddle = selectionBox.left + halfSelection

      selectionCenteredBy = Math.round((selectionMiddle - headingMiddle) * 10) / 10
    }

    return {
      height,
      titleTop,
      ruleLeft,
      centeredBy,
      hasAction: heading?.querySelector('.actions') !== null,
      selectionCenteredBy,
      titleWeight,
      selectionWeight,
    }
  })
}

test('the heading is the same line with and without an action', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 1100 })
  await page.goto(editorUrl())

  await expect(page.locator('.lm-DockPanel-widget').first()).toBeVisible()

  // the light work: the light editor carries no action, the light inspector carries the total of the lights
  await page.locator('header button[aria-label="Presets"]').click()
  await page.locator('.preset-menu .preset-row', { hasText: 'Lighter' }).click()

  await expect(page.locator('[data-widget-kind="light-editor"]')).toBeVisible()

  const editor = await headingOf(page, 'light-editor')
  const inspector = await headingOf(page, 'light-inspector')

  expect(editor.hasAction).toBe(false)
  expect(inspector.hasAction).toBe(true)
  expect(editor.height).toBe(inspector.height)
  expect(editor.titleTop).toBe(inspector.titleTop)

  // the title sits in the middle of the line the rule draws (the owner: the air above it is the air below it), and the
  // rule and the content start at the same inset on every widget
  expect(Math.abs(editor.centeredBy)).toBeLessThanOrEqual(1)
  expect(editor.ruleLeft).toBeGreaterThan(0)
  expect(inspector.ruleLeft).toBe(editor.ruleLeft)
  expect(inspector.titleTop).toBe(editor.titleTop)

  // the group inspector carries the `+` of a new group, and its heading is the same line
  await page.locator('header button[aria-label="Presets"]').click()
  await page.locator('.preset-menu .preset-row', { hasText: /^Editor/ }).click()

  await expect(page.locator('[data-widget-kind="group-inspector"]')).toBeVisible()

  const groups = await headingOf(page, 'group-inspector')

  expect(groups.hasAction).toBe(true)
  expect(groups.height).toBe(editor.height)
  expect(groups.titleTop).toBe(editor.titleTop)
  expect(groups.ruleLeft).toBe(editor.ruleLeft)
  expect(groups.centeredBy).toBe(editor.centeredBy)
})

/**
 * The name of the selection sits in the middle of the heading, in normal weight, like the head of the uv mapper.
 *
 * @remarks
 * The owner's sketch (2026-11-30): the title is bold on the left, the name of the selection is normal in the middle, and
 * the actions of the widget are on the right. The light editor is the one that can be picked without a pointer lock, and
 * the three widgets share the same heading, so its name is the proof of the layout.
 */
test('the selection sits in the middle of the heading, in normal weight', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 850 })
  await page.goto(editorUrl())

  await page.locator('header button[aria-label="Presets"]').click()
  await page.locator('.preset-menu .preset-row', { hasText: 'Lighter' }).click()

  const row = page.locator('[data-widget-kind="light-inspector"] .light').first()

  await row.click()

  const editor = page.locator('[data-widget-kind="light-editor"]')
  const rowLabel = (await row.locator('.index').textContent()) ?? ''

  await expect(editor.locator('.WidgetHeading .selection')).toHaveText(rowLabel)

  const heading = await headingOf(page, 'light-editor')

  // the name is in the middle of the line, and it keeps the normal weight of a fact: the title is the bold one
  expect(Math.abs(heading.selectionCenteredBy)).toBeLessThanOrEqual(1)
  expect(heading.titleWeight).toBe(700)
  expect(heading.selectionWeight).toBe(400)
})
