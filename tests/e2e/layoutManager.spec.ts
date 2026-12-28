import { expect, test, type Locator, type Page } from '@playwright/test'
import { editorUrl } from './support/editor.ts'

/**
 * Opens the manager of the layouts from the gear in the header.
 *
 * @param page The page to open it on.
 *
 * @returns The dialog.
 */
async function openManager(page: Page): Promise<Locator> {
  await page.locator('header button[aria-label="Manage Layouts"]').click()

  const dialog = page.getByRole('dialog', { name: 'Manage Layouts' })

  await expect(dialog).toBeVisible()

  return dialog
}

test.setTimeout(120_000)

test('the header gear opens the manager, adds a layout and updates the dropdown', async ({ page }) => {
  await page.goto(editorUrl())
  await expect(page.locator('.lm-DockPanel-widget').first()).toBeVisible()

  await expect(page.locator('header button[aria-label="Add a widget"] svg')).toHaveClass(/lucide-layout-grid-plus/u)
  await expect(page.locator('header button[aria-label="Manage Layouts"] svg')).toHaveClass(/lucide-settings/u)
  await page.locator('header button[aria-label="Presets"]').click()
  await expect(page.locator('.preset-menu .preset-row', { hasText: 'Blank' })).toHaveCount(0)
  await expect(page.locator('.preset-menu .manage-row')).toHaveCount(0)
  await expect(page.locator('.preset-menu hr.divider')).toHaveCount(0)
  await page.mouse.click(2, 2)

  const dialog = await openManager(page)

  await expect(dialog.locator('.layout-row .name')).toHaveText([
    'Viewer',
    'Editor',
    'Painter',
    'Rooms',
    'Lighter',
    'Entities',
    '.rooms Editor',
  ])

  // the rows have the zebra of the editor's lists
  const stripes = await dialog.locator('.layout-row').evaluateAll((rows) => {
    return rows.slice(0, 2).map((row) => {
      return getComputedStyle(row).backgroundColor
    })
  })

  expect(stripes[0]).not.toBe(stripes[1])
  const reset = dialog.getByRole('button', { name: 'Reset the layouts' })

  await expect(reset).toBeVisible()
  await expect(reset).toBeDisabled()
  await expect(dialog.getByRole('button', { name: 'Add a layout' })).toBeVisible()
  await expect(dialog.locator('.layout-row').first().locator('.mark svg')).toBeVisible()
  expect(
    await dialog
      .locator('.layout-row')
      .first()
      .locator('.row-actions button')
      .evaluateAll((buttons) => {
        return buttons.map((button) => {
          return button.getAttribute('aria-label')
        })
      }),
  ).toEqual([
    'Undo the Viewer layout',
    'Redo the Viewer layout',
    'Rename the Viewer layout',
    'Delete the Viewer layout',
  ])

  // a double click opens the name without switching the non-active row
  const painterRow = dialog.locator('.layout-row').nth(2)

  await painterRow.locator('.layout-name').dblclick()
  const painterRename = dialog.getByRole('textbox', { name: 'The name of the Painter layout' })

  await expect(painterRename).toBeVisible()
  await expect(painterRow.locator('.hint')).toHaveText('Enter to rename, Esc to cancel')
  await expect(painterRow.getByRole('button', { name: 'Rename', exact: true })).toBeVisible()
  await expect(painterRow.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible()
  await expect(page.locator('header button[aria-label="Presets"] .name')).toHaveText('Viewer')
  await painterRow.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(painterRename).toHaveCount(0)
  await expect(dialog).toBeVisible()

  // a click on the row switches the layout, and the check follows the active one
  await dialog.locator('.layout-row').nth(1).locator('.layout-name').click()
  await expect(page.locator('header button[aria-label="Presets"] .name')).toHaveText('Editor')
  await expect(dialog.locator('.layout-row').nth(1).locator('.mark svg')).toBeVisible()
  await expect(dialog.locator('.layout-row').first().locator('.mark svg')).toHaveCount(0)

  await dialog.getByRole('button', { name: 'Add a layout' }).click()
  await expect(dialog.locator('.layout-row .name')).toHaveText([
    'Viewer',
    'Editor',
    'Painter',
    'Rooms',
    'Lighter',
    'Entities',
    '.rooms Editor',
    'Layout 1',
  ])
  await expect(dialog.getByRole('button', { name: 'Delete the Layout 1 layout' })).toBeVisible()
  await expect(reset).toBeDisabled()

  // a double click on the name opens the rename field, like the name of a group
  await dialog.locator('.layout-row').last().locator('.layout-name').dblclick()
  const rename = dialog.getByRole('textbox', { name: 'The name of the Layout 1 layout' })

  await rename.press('Escape')
  await expect(rename).toHaveCount(0)
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('.layout-row').last().locator('.layout-name')).toHaveText('Layout 1')

  await dialog.locator('.layout-row').last().locator('.layout-name').dblclick()
  await rename.fill('My layout')
  await dialog.locator('.layout-row').last().getByRole('button', { name: 'Rename', exact: true }).click()
  await expect(dialog.locator('.layout-row').last().locator('.layout-name')).toHaveText('My layout')
  await expect(page.locator('header button[aria-label="Presets"] .name')).toHaveText('My layout')
  await expect(reset).toBeDisabled()

  // adding switches to the new blank layout, and the dropdown follows immediately
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(page.locator('header button[aria-label="Presets"] .name')).toHaveText('My layout')
  await page.locator('header button[aria-label="Presets"]').click()
  await expect(page.locator('.preset-menu .preset-row', { hasText: 'My layout' })).toHaveClass(/is-selected/u)
  await page.mouse.click(2, 2)

  // the list survives a reload
  await page.reload()
  await expect(page.locator('header button[aria-label="Presets"] .name')).toHaveText('My layout')
})

test('deleting the active layout switches to the first one left, and the last delete makes a fresh blank', async ({
  page,
}) => {
  await page.goto(editorUrl())
  await expect(page.locator('.lm-DockPanel-widget').first()).toBeVisible()

  const dialog = await openManager(page)

  await dialog.getByRole('button', { name: 'Delete the Viewer layout' }).click()
  await expect(dialog.locator('.layout-row .name').first()).toHaveText('Editor')
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(page.locator('header button[aria-label="Presets"] .name')).toHaveText('Editor')

  const again = await openManager(page)

  // remove every factory layout; each active delete falls to the first remaining row
  for (let index = 0; index < 6; index = index + 1) {
    await again
      .locator('.layout-row')
      .first()
      .getByRole('button', { name: /^Delete the / })
      .click()
  }

  await expect(again.locator('.layout-row .name')).toHaveText(['Blank'])

  // the fallback blank is deletable too: the delete makes another blank in its place
  await again.getByRole('button', { name: 'Delete the Blank layout' }).click()
  await expect(again.locator('.layout-row .name')).toHaveText(['Blank'])
  await expect(again.getByRole('button', { name: 'Delete the Blank layout' })).toBeVisible()

  // adding one next to it leaves two blank layouts
  await again.getByRole('button', { name: 'Add a layout' }).click()
  await expect(again.locator('.layout-row .name')).toHaveText(['Blank', 'Layout 1'])
  await again.getByRole('button', { name: 'Close' }).click()
  await expect(page.locator('header button[aria-label="Presets"] .name')).toHaveText('Layout 1')
})

test('layouts can be reordered by dragging, and reset restores the factory ones while keeping custom layouts', async ({
  page,
}) => {
  await page.goto(editorUrl())
  await expect(page.locator('.lm-DockPanel-widget').first()).toBeVisible()

  const dialog = await openManager(page)

  await dialog.locator('.layout-row').nth(1).dragTo(dialog.locator('.layout-row').nth(0))
  await expect(dialog.locator('.layout-row .name').first()).toHaveText('Editor')

  await dialog.getByRole('button', { name: 'Add a layout' }).click()
  await expect(dialog.locator('.layout-row .name').last()).toHaveText('Layout 1')

  await dialog.getByRole('button', { name: 'Delete the Painter layout' }).click()
  const reset = dialog.getByRole('button', { name: 'Reset the layouts' })

  await expect(reset).toBeEnabled()
  await reset.click()

  await expect(dialog.locator('.layout-row .name')).toHaveText([
    'Viewer',
    'Editor',
    'Painter',
    'Rooms',
    'Lighter',
    'Entities',
    '.rooms Editor',
    'Layout 1',
  ])
  await expect(reset).toBeDisabled()

  // the active custom layout survives the reset
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(page.locator('header button[aria-label="Presets"] .name')).toHaveText('Layout 1')
})

test('while a row is dragged the rows move, so the drop position is visible before the release', async ({ page }) => {
  await page.goto(editorUrl())
  await expect(page.locator('.lm-DockPanel-widget').first()).toBeVisible()

  const dialog = await openManager(page)
  const source = await dialog.locator('.layout-row').nth(1).boundingBox()
  const target = await dialog.locator('.layout-row').nth(0).boundingBox()

  if (source === null || target === null) {
    throw new Error('the manager has no rows to drag')
  }

  const sourceHalfWidth = source.width / 2
  const sourceHalfHeight = source.height / 2
  const targetHalfWidth = target.width / 2
  const targetHalfHeight = target.height / 2
  const sourceX = source.x + sourceHalfWidth
  const sourceY = source.y + sourceHalfHeight
  const targetX = target.x + targetHalfWidth
  const targetY = target.y + targetHalfHeight

  await page.mouse.move(sourceX, sourceY)
  await page.mouse.down()
  await page.mouse.move(targetX, targetY, { steps: 12 })

  // the editor already stands on the first row while the pointer is still down
  await expect(dialog.locator('.layout-row .name').first()).toHaveText('Editor')

  await page.mouse.up()
  await expect(dialog.locator('.layout-row .name').first()).toHaveText('Editor')
})

test('the row history buttons take a layout a step back and again', async ({ page }) => {
  await page.goto(editorUrl())
  await expect(page.locator('.lm-DockPanel-widget').first()).toBeVisible()

  await page.locator('header button[aria-label="Unlock the layout"]').click()
  await page.locator('[data-widget-kind="3d-view"] button[aria-label="Lock the widget"]').click()

  const dialog = await openManager(page)
  const row = dialog.locator('.layout-row').first()
  const undo = row.getByRole('button', { name: 'Undo the Viewer layout' })
  const redo = row.getByRole('button', { name: 'Redo the Viewer layout' })

  await expect(undo).toBeEnabled()
  await expect(redo).toBeDisabled()
  await undo.click()
  await expect(undo).toBeDisabled()
  await expect(redo).toBeEnabled()
  await redo.click()
  await expect(undo).toBeEnabled()
  await expect(redo).toBeDisabled()
})

test('the preset menu keeps its width and truncates a long layout name', async ({ page }) => {
  await page.goto(editorUrl())

  const dialog = await openManager(page)

  await dialog.getByRole('button', { name: 'Add a layout' }).click()
  const row = dialog.locator('.layout-row').last()

  await row.locator('.layout-name').dblclick()
  await dialog.getByRole('textbox').fill('MMMMMMMMMMMMM')
  await row.getByRole('button', { name: 'Rename', exact: true }).click()
  await dialog.getByRole('button', { name: 'Close' }).click()

  await page.locator('header button[aria-label="Presets"]').click()

  const menu = page.locator('.preset-menu')
  const longName = menu.locator('.preset-row', { hasText: 'MMMMMMMMMMMMM' }).locator('.name')

  await expect(longName).toHaveText('MMMMMMMMMMMMM')

  const roomForThirteen = await longName.evaluate((node) => {
    return { clientWidth: node.clientWidth, scrollWidth: node.scrollWidth }
  })

  expect(roomForThirteen.scrollWidth).toBeLessThanOrEqual(roomForThirteen.clientWidth)

  const roomsEditor = menu.locator('.preset-row', { hasText: '.rooms Editor' }).locator('.name')
  const roomsEditorWidth = await roomsEditor.evaluate((node) => {
    return { clientWidth: node.clientWidth, scrollWidth: node.scrollWidth }
  })

  expect(roomsEditorWidth.scrollWidth).toBeLessThanOrEqual(roomsEditorWidth.clientWidth)

  const menuBox = await menu.boundingBox()

  expect(menuBox).not.toBeNull()

  if (menuBox !== null) {
    expect(Math.abs(menuBox.width - 242)).toBeLessThanOrEqual(1)
  }

  // a name longer than the row ellipses instead of growing the menu
  await page.locator('header button[aria-label="Manage Layouts"]').click()

  const again = page.getByRole('dialog', { name: 'Manage Layouts' })
  const againRow = again.locator('.layout-row').last()

  await againRow.locator('.layout-name').dblclick()
  await again.getByRole('textbox').fill('MMMMMMMMMMMMMMMMMMMM')
  await againRow.getByRole('button', { name: 'Rename', exact: true }).click()
  await again.getByRole('button', { name: 'Close' }).click()

  await page.locator('header button[aria-label="Presets"]').click()

  const clippedName = page.locator('.preset-menu .preset-row', { hasText: 'MMMMMMMMMMMMMMMMMMMM' }).locator('.name')

  await expect(clippedName).toHaveText('MMMMMMMMMMMMMMMMMMMM')
  await expect(clippedName).toHaveCSS('text-overflow', 'ellipsis')

  const clippedWidth = await clippedName.evaluate((node) => {
    return { clientWidth: node.clientWidth, scrollWidth: node.scrollWidth }
  })

  expect(clippedWidth.scrollWidth).toBeGreaterThan(clippedWidth.clientWidth)

  const clippedMenu = page.locator('.preset-menu')
  const clippedMenuBox = await clippedMenu.boundingBox()

  expect(clippedMenuBox).not.toBeNull()

  if (clippedMenuBox !== null) {
    expect(Math.abs(clippedMenuBox.width - 242)).toBeLessThanOrEqual(1)
  }
})
