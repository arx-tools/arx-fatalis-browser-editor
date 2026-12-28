import { expect, test, type Locator, type Page } from '@playwright/test'
import { roomsLayout } from '../../src/editor/modules/layout/layoutPresets.ts'
import { editorUrl, seedLayout, waitForLevel } from './support/editor.ts'

/**
 * Opens the manager of the maps from the gear in the header.
 *
 * @param page The page to open it on.
 *
 * @returns The dialog.
 */
async function openManager(page: Page): Promise<Locator> {
  await page.locator('header button[aria-label="Manage Maps"]').click()

  const dialog = page.getByRole('dialog', { name: 'Manage Maps' })

  await expect(dialog).toBeVisible()

  return dialog
}

test('the map manager lists the maps, protects the read-only ones and manages the copies', async ({ page }) => {
  await page.goto(editorUrl())
  await expect(page.locator('header .MapsToOpen select')).toHaveValue('arx:8')

  const dialog = await openManager(page)

  await expect(dialog.locator('.map-group h3')).toHaveText(['Blank maps', 'Original Arx levels'])
  await expect(dialog.locator('.map-row .map-name')).toHaveText([
    'Minimal',
    'Flat Plane',
    'Level 0',
    'Level 1',
    'Level 8',
    'Level 10',
    'Level 12',
  ])
  await expect(dialog.locator('.map-row[data-map="arx:8"] .mark svg')).toBeVisible()
  await expect(dialog.locator('.map-row').first().locator('.mark svg')).toHaveCount(0)

  // the blank and data-dir maps can be copied, but they can not be renamed or deleted
  const minimal = dialog.locator('.map-row[data-map="blank:minimal"]')
  const level8 = dialog.locator('.map-row[data-map="arx:8"]')

  await expect(minimal).toHaveCSS('user-select', 'none')
  await expect(level8).toHaveCSS('user-select', 'none')
  await expect(minimal.getByRole('button', { name: 'Duplicate Minimal' })).toBeVisible()
  await expect(minimal.getByRole('button', { name: /^Rename /u })).toHaveCount(0)
  await expect(minimal.getByRole('button', { name: /^Delete /u })).toHaveCount(0)
  await expect(level8.getByRole('button', { name: 'Duplicate Level 8' })).toBeVisible()
  await expect(level8.getByRole('button', { name: /^Rename /u })).toHaveCount(0)
  await expect(level8.getByRole('button', { name: /^Delete /u })).toHaveCount(0)

  // a copy goes into the custom group at the bottom of the list
  await minimal.getByRole('button', { name: 'Duplicate Minimal' }).click()
  const copy = dialog.locator('.map-row[data-map="custom:0"]')

  await expect(copy.locator('.map-name')).toHaveText('Copy of Minimal')
  await expect(dialog.locator('.map-group h3')).toHaveText(['Blank maps', 'Original Arx levels', 'Custom maps'])
  await expect(copy.getByRole('button', { name: 'Duplicate Copy of Minimal' })).toBeVisible()
  await expect(copy.getByRole('button', { name: 'Rename Copy of Minimal' })).toBeVisible()
  await expect(copy.getByRole('button', { name: 'Delete Copy of Minimal' })).toBeVisible()

  // the copy renames in the row, and the double click does not switch the map
  await copy.locator('.map-name').dblclick()
  const input = dialog.getByRole('textbox', { name: 'The name of Copy of Minimal' })

  await expect(input).toBeVisible()
  await input.fill('My copy')
  await input.press('Enter')
  await expect(copy.locator('.map-name')).toHaveText('My copy')
  await expect(page.locator('header .MapsToOpen select')).toHaveValue('arx:8')
  await expect(dialog).toBeVisible()

  // the custom map can be deleted, and the read-only maps stay
  await copy.getByRole('button', { name: 'Delete My copy' }).click()
  await expect(dialog.locator('.map-row[data-map="custom:0"]')).toHaveCount(0)
  await expect(dialog.locator('.map-group h3')).toHaveText(['Blank maps', 'Original Arx levels'])
})

test('a map row click opens the map, and deleting the active copy falls back to Flat Plane', async ({ page }) => {
  await page.goto(editorUrl())

  const dialog = await openManager(page)
  const minimal = dialog.locator('.map-row[data-map="blank:minimal"]')

  await minimal.getByRole('button', { name: 'Duplicate Minimal' }).click()
  const copy = dialog.locator('.map-row[data-map="custom:0"]')

  await expect(copy).toBeVisible()
  await copy.locator('.map-name').click()

  // the row pick switches the map and closes the manager
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('header .MapsToOpen select')).toHaveValue('custom:0')

  // the copy is a level of its own: it opens, and its zip is the archive the copy made
  const again = await openManager(page)

  await again.getByRole('button', { name: 'Delete Copy of Minimal' }).click()
  await expect(again).toHaveCount(0)
  await expect(page.locator('header .MapsToOpen select')).toHaveValue('blank:flat')
})

test('the map manager undoes and redoes a step of a map, switching to it when needed', async ({ page }) => {
  test.setTimeout(120_000)

  await seedLayout(page, roomsLayout)
  await page.goto('/?map=blank-flat')
  await waitForLevel(page)

  const room = page.locator('[data-widget-kind="room-inspector"] li.room').first()

  await room.dblclick()
  await room.locator('.rename').fill('Hall')
  await room.locator('.rename').press('Enter')
  await expect(room).toContainText('Hall')

  const dialog = await openManager(page)
  const flat = dialog.locator('.map-row[data-map="blank:flat"]')
  const undo = flat.getByRole('button', { name: 'Undo the Flat Plane map' })
  const redo = flat.getByRole('button', { name: 'Redo the Flat Plane map' })

  await expect(undo).toBeEnabled()
  await expect(redo).toBeDisabled()

  // switching away keeps the step of the map: its row still offers the undo
  await dialog.locator('.map-row[data-map="blank:minimal"] .map-name').click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('header .MapsToOpen select')).toHaveValue('blank:minimal')

  const again = await openManager(page)
  const flatAgain = again.locator('.map-row[data-map="blank:flat"]')

  await expect(flatAgain.getByRole('button', { name: 'Undo the Flat Plane map' })).toBeEnabled()
  await flatAgain.getByRole('button', { name: 'Undo the Flat Plane map' }).click()

  // the undo of another row switches to that map first, and takes its step back
  await expect(flatAgain.locator('.mark svg')).toBeVisible()
  await expect(flatAgain.getByRole('button', { name: 'Redo the Flat Plane map' })).toBeEnabled()
  await expect(flatAgain.getByRole('button', { name: 'Undo the Flat Plane map' })).toBeDisabled()

  await again.getByRole('button', { name: 'Close' }).click()
  await expect(room).not.toContainText('Hall')

  // the redo puts the name back on the map
  const third = await openManager(page)
  const flatThird = third.locator('.map-row[data-map="blank:flat"]')

  await flatThird.getByRole('button', { name: 'Redo the Flat Plane map' }).click()
  await expect(flatThird.getByRole('button', { name: 'Undo the Flat Plane map' })).toBeEnabled()
  await expect(flatThird.getByRole('button', { name: 'Redo the Flat Plane map' })).toBeDisabled()

  await third.getByRole('button', { name: 'Close' }).click()
  await expect(room).toContainText('Hall')
})

test('a custom map and its name survive a reload, and its id is not handed out again', async ({ page }) => {
  await page.goto(editorUrl())

  const dialog = await openManager(page)
  const minimal = dialog.locator('.map-row[data-map="blank:minimal"]')

  await minimal.getByRole('button', { name: 'Duplicate Minimal' }).click()

  const copy = dialog.locator('.map-row[data-map="custom:0"]')

  await expect(copy).toBeVisible()
  await copy.locator('.map-name').dblclick()

  const input = dialog.getByRole('textbox', { name: 'The name of Copy of Minimal' })

  await input.fill('My copy')
  await input.press('Enter')
  await expect(copy.locator('.map-name')).toHaveText('My copy')

  await copy.locator('.map-name').click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('header .MapsToOpen select')).toHaveValue('custom:0')

  // a reload reads the custom map and its name back from the browser
  await page.reload()
  await expect(page.locator('header .MapsToOpen select')).toHaveValue('custom:0')

  const again = await openManager(page)

  await expect(again.locator('.map-row[data-map="custom:0"] .map-name')).toHaveText('My copy')

  // the delete is kept too, and the id of the removed map is not used again after the reload
  await again.locator('.map-row[data-map="custom:0"]').getByRole('button', { name: 'Delete My copy' }).click()
  await expect(again).toHaveCount(0)
  await expect(page.locator('header .MapsToOpen select')).toHaveValue('blank:flat')

  await page.reload()

  const after = await openManager(page)

  await expect(after.locator('.map-row[data-map="custom:0"]')).toHaveCount(0)
  await after.locator('.map-row[data-map="blank:minimal"]').getByRole('button', { name: 'Duplicate Minimal' }).click()
  await expect(after.locator('.map-row[data-map="custom:1"]')).toBeVisible()
})
