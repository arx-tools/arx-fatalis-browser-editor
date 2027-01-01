import { expect, test, type Locator, type Page } from '@playwright/test'
import { openImportDialog } from './support/editor.ts'

/**
 * The header of the editor: the import dialog behind one button, and a bar that fits the window.
 *
 * @remarks
 * The import dialog gathers the three former header entries (the level archive, the OBJ mesh and the data directory),
 * and the header keeps one row from the wide window down to the narrow ones by turning the rare labels into icons
 * (TODO 340 and the rest of TODO 140, 2026-12-24, the owner).
 */

/**
 * Reads the box of an element of the header.
 *
 * @param locator The element to measure.
 *
 * @returns The box, when the element is on the page.
 */
async function boxOf(locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await locator.boundingBox()

  if (box === null) {
    throw new TypeError('the element of the header is not on the page')
  }

  return box
}

/**
 * Reads the right edges of the visible children of the brand.
 *
 * @param page The page to read.
 *
 * @returns The right edge of every visible part of the brand.
 */
async function brandPartsOf(page: Page): Promise<ReadonlyArray<{ readonly right: number }>> {
  return await page.locator('header .brand > *').evaluateAll((nodes) => {
    return nodes
      .filter((node) => {
        return node.ownerDocument.defaultView?.getComputedStyle(node).display !== 'none'
      })
      .map((node) => {
        return { right: node.getBoundingClientRect().right }
      })
  })
}

test('the import dialog keeps the level archive and the OBJ mesh together', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 850 })
  await page.goto('/')

  const dialog = await openImportDialog(page)

  await expect(dialog.locator('section')).toHaveCount(2)
  await expect(dialog.locator('.ImportArchive .choose')).toBeVisible()
  await expect(dialog.locator('.ImportObj .choose')).toBeVisible()

  // the separator between the sections is a dashed line with room above and below, the way the modal header is not
  const objSection = dialog.locator('section').nth(1)

  await expect(objSection).toHaveCSS('border-top-style', 'dashed')
  await expect(objSection).toHaveCSS('margin-top', '26px')
  await expect(objSection).toHaveCSS('padding-top', '24px')

  // the scale field is one column of the rotation fields with a minimum of one, the rotation says its unit, and the
  // notes that describe the result are under the actions
  const scaleBox = await dialog.locator('#import-obj-scale').boundingBox()
  const rotationBox = await dialog.locator('#import-obj-rotation-x').boundingBox()

  if (scaleBox === null || rotationBox === null) {
    throw new TypeError('the import dialog has no scale or rotation field')
  }

  expect(scaleBox.width).toBeCloseTo(rotationBox.width, 1)
  await expect(dialog.locator('#import-obj-scale')).toHaveAttribute('min', '1')
  await expect(dialog.locator('.ImportObj')).toContainText('Rotation (in degrees)')
  await expect(dialog.locator('.ImportObj')).not.toContainText('How much a unit of the file grows')
  await expect(dialog.locator('.ImportObj')).not.toContainText('In degrees, applied in the order of the axes')
  await expect(dialog.locator('.ImportArchive .field .helper')).toHaveText('Supported formats: zip, rar, 7z, tar')
  await expect(dialog.locator('.ImportArchive > .helper')).toHaveText(
    'The level the archive holds replaces the one on the screen.',
  )

  const objNotes = dialog.locator('.ImportObj > .helper')

  await expect(objNotes).toHaveCount(1)
  await expect(objNotes).toContainText('The mesh goes to the origin of the level, in a room of its own')
  await expect(objNotes).toContainText('The new faces are selected after the import.')

  // the one button of the header opens the dialog, and its two sections carry their own action
  await expect(dialog.getByRole('button', { name: 'Open level' })).toBeDisabled()
  await expect(dialog.getByRole('button', { name: 'Import mesh' })).toBeDisabled()

  // the data directory keeps its own button in the header, beside the imports
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(page.locator('header .DataDirPicker > button')).toBeVisible()
  await page.locator('header .DataDirPicker > button').click()
  await expect(page.locator('[role="dialog"][aria-label="Setting up Arx data dir"]')).toBeVisible()
})

test('the version carries the commit and the release date in its tooltip', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 850 })
  await page.goto('/')

  const version = page.locator('header .brand .version')

  await expect(version).toHaveText(/^v\d+\.\d+\.\d+/u)
  await expect(page.locator('header .brand .build')).toHaveCount(0)
  // the language selector leads the brand, followed by the title and the version
  await expect(page.locator('header .brand > .LanguageSelect + .title + .version')).toBeVisible()

  await version.hover()

  await expect(page.locator('.v-popper--theme-tooltip .v-popper__inner:visible')).toHaveText(
    /^Commit hash: (?:local|[0-9a-f]{7}); Last released on: \d{4}-\d{2}-\d{2}$/u,
  )
})

test('the header stays on one row without overlap at 1631, 1000 and 900 px', async ({ page }) => {
  await page.goto('/')

  for (const width of [1631, 1000, 900]) {
    await page.setViewportSize({ width, height: 850 })
    await expect(page.getByText('Arx Fatalis Editor')).toBeVisible()

    const header = await boxOf(page.locator('header.EditorHeader'))
    const levels = await boxOf(page.locator('header .levels'))
    const widgetManager = await boxOf(page.locator('header .WidgetManager'))
    const scrollWidth = await page.locator('html').evaluate((element) => {
      return element.scrollWidth
    })
    const brandParts = await brandPartsOf(page)
    const brandRight = Math.max(
      ...brandParts.map((part) => {
        return part.right
      }),
    )

    expect(scrollWidth, `no sideways scroll at ${String(width)} px`).toBeLessThanOrEqual(width)
    expect(header.height, `one row at ${String(width)} px`).toBeLessThanOrEqual(32)
    expect(brandRight, `the brand stays clear at ${String(width)} px`).toBeLessThanOrEqual(levels.x)
    expect(levels.x + levels.width, `the bars stay clear at ${String(width)} px`).toBeLessThanOrEqual(widgetManager.x)
    expect(widgetManager.x + widgetManager.width).toBeLessThanOrEqual(width)

    // every group sits in the one row of the header
    for (const group of [levels, widgetManager]) {
      expect(group.y).toBeGreaterThanOrEqual(header.y)
      expect(group.y + group.height).toBeLessThanOrEqual(header.y + header.height)
    }

    if (width === 1631) {
      // the wide header keeps the source and the tip jar; the build info is in the version tooltip
      await expect(page.locator('header .brand .support')).toBeVisible()
      await expect(page.locator('header .ImportMap .label')).toBeVisible()
      await expect(page.locator('header .DataDirPicker .name')).toBeVisible()
    } else {
      // the narrow header turns the rare labels into their icons
      await expect(page.locator('header .ImportMap .label')).toBeHidden()
      await expect(page.locator('header .DataDirPicker .name')).toBeHidden()
      await expect(page.locator('header .MapsToOpen > .label')).toBeHidden()
      await expect(page.locator('header .ExportMap .label')).toBeHidden()
      await expect(page.locator('header .WidgetManager > .label')).toBeHidden()
      await expect(page.locator('header .WidgetManager .presets > .label')).toBeHidden()
    }
  }
})
